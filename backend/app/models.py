from pydantic import BaseModel, Field


class UploadResponse(BaseModel):
    session_id: str
    title: str
    chunks_indexed: int


class ChatRequest(BaseModel):
    session_id: str
    message: str = Field(min_length=1)


class SourceChunk(BaseModel):
    title: str
    snippet: str


class ChatResponse(BaseModel):
    answer: str
    sources: list[SourceChunk]


class PapersListResponse(BaseModel):
    session_id: str
    titles: list[str]
