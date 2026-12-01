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
    url: str | None = None
    published_date: str | None = None


class ChatResponse(BaseModel):
    answer: str
    sources: list[SourceChunk]


class PapersListResponse(BaseModel):
    session_id: str
    titles: list[str]


class SessionSummary(BaseModel):
    session_id: str
    created_at: str
    titles: list[str]
    last_message_preview: str | None
    message_count: int


class MessageRecord(BaseModel):
    role: str
    content: str
    sources: list[SourceChunk]
    created_at: str


class SessionMessagesResponse(BaseModel):
    session_id: str
    messages: list[MessageRecord]
