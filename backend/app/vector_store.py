from langchain_core.documents import Document
from langchain_openai import OpenAIEmbeddings
from langchain_qdrant import QdrantVectorStore
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, FieldCondition, Filter, MatchValue, PayloadSchemaType, VectorParams

from app.config import get_settings

settings = get_settings()

_embeddings = OpenAIEmbeddings(model=settings.embedding_model, api_key=settings.openai_api_key)

_qdrant_client = QdrantClient(
    url=settings.qdrant_url,
    api_key=settings.qdrant_api_key,
    timeout=120,
)

_TITLE_FIELD = "metadata.title"


def _collection_name(session_id: str) -> str:
    return f"paperlens_{session_id.replace('-', '_')}"


def _ensure_title_index(collection_name: str) -> None:
    """Qdrant requires a payload index to filter by a field; create it if missing (idempotent)."""
    try:
        _qdrant_client.create_payload_index(
            collection_name=collection_name,
            field_name=_TITLE_FIELD,
            field_schema=PayloadSchemaType.KEYWORD,
        )
    except Exception:
        pass  # index already exists


def _get_vectorstore(session_id: str) -> QdrantVectorStore:
    collection_name = _collection_name(session_id)
    if not _qdrant_client.collection_exists(collection_name):
        _qdrant_client.create_collection(
            collection_name=collection_name,
            vectors_config=VectorParams(size=settings.embedding_dim, distance=Distance.COSINE),
        )
        _ensure_title_index(collection_name)
    return QdrantVectorStore(
        client=_qdrant_client,
        collection_name=collection_name,
        embedding=_embeddings,
    )


def add_paper(docs: list[Document], session_id: str) -> None:
    """Embed and index a paper's chunks under the given session's collection."""
    _get_vectorstore(session_id).add_documents(docs)


def search(query: str, session_id: str, k: int) -> list[Document]:
    """Return the top-k most relevant chunks for a query within a session."""
    if not _qdrant_client.collection_exists(_collection_name(session_id)):
        return []
    return _get_vectorstore(session_id).similarity_search(query, k=k)


def list_titles(session_id: str) -> list[str]:
    """Return the distinct paper titles indexed in a session."""
    collection_name = _collection_name(session_id)
    if not _qdrant_client.collection_exists(collection_name):
        return []
    seen: set[str] = set()
    titles: list[str] = []
    offset = None
    while True:
        points, offset = _qdrant_client.scroll(
            collection_name=collection_name,
            with_payload=True,
            limit=100,
            offset=offset,
        )
        for point in points:
            title = (point.payload or {}).get("metadata", {}).get("title")
            if title and title not in seen:
                seen.add(title)
                titles.append(title)
        if offset is None:
            break
    return titles


def delete_paper(session_id: str, title: str) -> bool:
    """Delete all chunks belonging to a paper (by title) from a session's collection.

    Returns True if the paper existed and was deleted, False if no matching chunks were found.
    """
    collection_name = _collection_name(session_id)
    if not _qdrant_client.collection_exists(collection_name):
        return False
    _ensure_title_index(collection_name)  # collections created before this feature may lack it
    paper_filter = Filter(must=[FieldCondition(key=_TITLE_FIELD, match=MatchValue(value=title))])
    existing, _ = _qdrant_client.scroll(collection_name=collection_name, scroll_filter=paper_filter, limit=1)
    if not existing:
        return False
    _qdrant_client.delete(collection_name=collection_name, points_selector=paper_filter)
    return True


def delete_session(session_id: str) -> None:
    """Delete the entire Qdrant collection backing a session, if it exists."""
    collection_name = _collection_name(session_id)
    if _qdrant_client.collection_exists(collection_name):
        _qdrant_client.delete_collection(collection_name)
