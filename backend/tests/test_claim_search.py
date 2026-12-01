import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

os.environ.setdefault("OPENAI_API_KEY", "test-key")
os.environ.setdefault("QDRANT_URL", "http://localhost:6333")
os.environ.setdefault("QDRANT_API_KEY", "test-key")

import httpx
from fastapi.testclient import TestClient
from langchain_core.documents import Document
from langchain_core.messages import AIMessage

from app import db, rag_graph, web_search
from app.main import app


class ClaimSearchTests(unittest.TestCase):
    def setUp(self):
        self.docs = [Document(page_content="The paper claims X.", metadata={"title": "Paper"})]
        self.web = [{"title": "Evidence", "snippet": "Recent evidence", "url": "https://example.org/study", "published_date": "2026-01-01"}]

    def test_normal_question_does_not_search(self):
        model = Mock()
        model.bind_tools.return_value.invoke.return_value = AIMessage(content="No search required.")
        tool = Mock()
        with patch.object(rag_graph, "_llm", model), patch.object(rag_graph, "search_current_evidence", tool):
            self.assertEqual(rag_graph.find_web_evidence(self.docs, "Summarize the paper", []), [])
            tool.invoke.assert_not_called()

    def test_prompts_require_paper_grounding_and_distinguish_web_search(self):
        question = "Where did you get that idea? It is not in the paper."
        history = [{"role": "assistant", "content": "The paper discusses an unsupported concept."}]
        model = Mock()
        model.bind_tools.return_value.invoke.return_value = AIMessage(content="No search required.")
        tool = Mock()
        with patch.object(rag_graph, "_llm", model), patch.object(rag_graph, "search_current_evidence", tool):
            self.assertEqual(rag_graph.find_web_evidence(self.docs, question, history), [])
            tool.invoke.assert_not_called()
            instruction, submitted_question = model.bind_tools.return_value.invoke.call_args.args[0]
            self.assertIn("whether the paper mentions or supports something", instruction[1])
            self.assertIn("current research", instruction[1])
            self.assertEqual(submitted_question, ("human", question))
        prompt = rag_graph._prompt.format_messages(**rag_graph._prompt_inputs(self.docs, question, history, []))
        self.assertIn("Previous assistant answers may be wrong", prompt[0].content)
        self.assertIn("Do not fill gaps with general knowledge", prompt[0].content)
        self.assertIn("Do not assert that something is absent from the entire paper", prompt[0].content)

    def test_verification_search_uses_tool_query_and_history(self):
        model = Mock()
        model.bind_tools.return_value.invoke.return_value = AIMessage(
            content="", tool_calls=[{"name": "search_current_evidence", "args": {"query": "evidence X"}, "id": "1"}]
        )
        history = [{"role": "assistant", "content": "The paper claims X."}]
        tool = Mock(name="search_current_evidence")
        tool.name = "search_current_evidence"
        tool.invoke.return_value = self.web
        with patch.object(rag_graph, "_llm", model), patch.object(rag_graph, "search_current_evidence", tool):
            self.assertEqual(rag_graph.find_web_evidence(self.docs, "Is that still true?", history), self.web)
            tool.invoke.assert_called_once_with({"query": "evidence X"})
            messages = model.bind_tools.return_value.invoke.call_args.args[0]
            self.assertIn("The paper claims X.", messages[0][1])

    def test_tavily_results_and_errors(self):
        settings = Mock(tavily_api_key="test-key")
        response = Mock()
        response.json.return_value = {"results": [
            {"title": "Evidence", "content": "Recent evidence", "url": "https://example.org/study", "published_date": "2026-01-01"},
            {"title": "Unsafe", "content": "Bad", "url": "javascript:alert(1)"},
        ]}
        with patch.object(web_search, "get_settings", return_value=settings), patch.object(
            web_search.httpx, "post", return_value=response
        ) as post:
            self.assertEqual(web_search.search_current_evidence.invoke({"query": "X"}), self.web)
            self.assertEqual(post.call_args.kwargs["json"]["query"], "X")
        with patch.object(web_search, "get_settings", return_value=Mock(tavily_api_key="")):
            with self.assertRaisesRegex(RuntimeError, "TAVILY_API_KEY"):
                web_search.search_current_evidence.invoke({"query": "X"})
        with patch.object(web_search, "get_settings", return_value=settings), patch.object(
            web_search.httpx, "post", side_effect=httpx.ConnectError("offline")
        ):
            with self.assertRaisesRegex(RuntimeError, "Tavily search failed"):
                web_search.search_current_evidence.invoke({"query": "X"})

    def test_stream_and_saved_history_keep_web_sources(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(db, "DB_PATH", Path(directory) / "test.db"):
            db.init_db()
            db.ensure_session("session")
            with patch("app.routes.chat.list_titles", return_value=["Paper"]), patch(
                "app.routes.chat.retrieve_documents", return_value=self.docs
            ), patch("app.routes.chat.find_web_evidence", return_value=self.web), patch(
                "app.routes.chat.stream_answer", return_value=iter(["Current ", "evidence"])
            ):
                response = TestClient(app).post("/chat/stream", json={"session_id": "session", "message": "Check X"})
            self.assertEqual(response.status_code, 200)
            events = [json.loads(part.removeprefix("data: ")) for part in response.text.strip().split("\n\n")]
            self.assertEqual([event["type"] for event in events], ["token", "token", "done"])
            self.assertEqual(events[-1]["sources"][1]["url"], self.web[0]["url"])
            saved = db.get_messages("session")
            self.assertEqual(saved[-1]["content"], "Current evidence")
            self.assertEqual(saved[-1]["sources"][1]["url"], self.web[0]["url"])

    def test_stream_reports_search_failure(self):
        with patch("app.routes.chat.list_titles", return_value=["Paper"]), patch(
            "app.routes.chat.retrieve_documents", return_value=self.docs
        ), patch("app.routes.chat.get_messages", return_value=[]), patch("app.routes.chat.record_message"), patch(
            "app.routes.chat.find_web_evidence", side_effect=RuntimeError("TAVILY_API_KEY missing")
        ):
            response = TestClient(app).post("/chat/stream", json={"session_id": "session", "message": "Check X"})
        self.assertIn('"type": "error"', response.text)
        self.assertIn("TAVILY_API_KEY", response.text)
        self.assertNotIn('"type": "done"', response.text)

    def test_non_streaming_chat_keeps_web_sources(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(db, "DB_PATH", Path(directory) / "test.db"):
            db.init_db()
            db.ensure_session("session")
            with patch("app.routes.chat.list_titles", return_value=["Paper"]), patch(
                "app.routes.chat.answer_question", return_value=("Evidence", self.docs, self.web)
            ) as answer:
                response = TestClient(app).post("/chat", json={"session_id": "session", "message": "Check X"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["sources"][1]["url"], self.web[0]["url"])
            self.assertEqual(db.get_messages("session")[-1]["sources"][1]["url"], self.web[0]["url"])
            self.assertEqual(answer.call_args.args[2], [])


if __name__ == "__main__":
    unittest.main()
