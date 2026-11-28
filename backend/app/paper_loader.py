from pathlib import Path

from langchain_community.document_loaders import PyMuPDFLoader, TextLoader
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.config import get_settings

settings = get_settings()

_splitter = RecursiveCharacterTextSplitter(
    chunk_size=settings.chunk_size,
    chunk_overlap=settings.chunk_overlap,
    add_start_index=True,
)


def _stamp_title(docs: list[Document], title: str) -> list[Document]:
    for doc in docs:
        doc.metadata["title"] = title
    return docs


def load_document(file_path: str, display_name: str) -> tuple[list[Document], str]:
    """Load + chunk a PDF or TXT file on disk. Returns (chunks, title). Raises ValueError for unsupported types."""
    ext = Path(file_path).suffix.lower()
    title = Path(display_name).stem

    if ext == ".pdf":
        docs = PyMuPDFLoader(file_path).load()
    elif ext == ".txt":
        docs = TextLoader(file_path, encoding="utf-8").load()
    else:
        raise ValueError(f"Unsupported file type: {ext}. Only .pdf and .txt are supported for now.")

    if not docs:
        raise ValueError(f"No content could be extracted from: {display_name}")

    return _stamp_title(_splitter.split_documents(docs), title), title
