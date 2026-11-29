from typing import Iterator, TypedDict

from langchain_core.documents import Document
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI
from langgraph.graph import END, StateGraph

from app.config import get_settings
from app.vector_store import search

settings = get_settings()

_llm = ChatOpenAI(model=settings.chat_model, api_key=settings.openai_api_key, temperature=0)

_SYSTEM_PROMPT = (
    "You are PaperLens, a research-paper assistant. Answer the user's question "
    "using ONLY the provided context from the uploaded paper(s). If the context "
    "doesn't contain the answer, say so clearly instead of guessing. Format your "
    "answer in Markdown (headings, **bold**, bullet/numbered lists, code blocks) "
    "where it improves readability.\n\n"
    "Context:\n{context}"
)

_prompt = ChatPromptTemplate.from_messages(
    [
        ("system", _SYSTEM_PROMPT),
        ("human", "{question}"),
    ]
)


class RagState(TypedDict):
    session_id: str
    question: str
    documents: list[Document]
    answer: str


def _retrieve(state: RagState) -> dict:
    docs = search(state["question"], state["session_id"], k=settings.retrieval_k)
    return {"documents": docs}


def _generate(state: RagState) -> dict:
    context = "\n\n---\n\n".join(doc.page_content for doc in state["documents"]) or "(no matching context found)"
    chain = _prompt | _llm
    response = chain.invoke({"context": context, "question": state["question"]})
    return {"answer": response.content}


_graph_builder = StateGraph(RagState)
_graph_builder.add_node("retrieve", _retrieve)
_graph_builder.add_node("generate", _generate)
_graph_builder.set_entry_point("retrieve")
_graph_builder.add_edge("retrieve", "generate")
_graph_builder.add_edge("generate", END)
rag_graph = _graph_builder.compile()


def answer_question(session_id: str, question: str) -> tuple[str, list[Document]]:
    """Run the RAG graph for a question and return (answer, source documents)."""
    result = rag_graph.invoke({"session_id": session_id, "question": question, "documents": [], "answer": ""})
    return result["answer"], result["documents"]


def retrieve_documents(session_id: str, question: str) -> list[Document]:
    """Retrieve the relevant chunks for a question, without generating an answer."""
    return search(question, session_id, k=settings.retrieval_k)


def _build_context(documents: list[Document]) -> str:
    return "\n\n---\n\n".join(doc.page_content for doc in documents) or "(no matching context found)"


def stream_answer(documents: list[Document], question: str) -> Iterator[str]:
    """Stream the answer token-by-token for already-retrieved documents."""
    chain = _prompt | _llm
    context = _build_context(documents)
    for chunk in chain.stream({"context": context, "question": question}):
        if chunk.content:
            yield chunk.content
