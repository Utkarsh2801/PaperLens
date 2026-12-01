from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """App-wide configuration, loaded from environment variables / .env file."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    openai_api_key: str
    qdrant_url: str
    qdrant_api_key: str
    tavily_api_key: str = ""
    database_backend: str = "sqlite"
    supabase_db_url: str = ""
    allowed_origins: str = "http://localhost:3000"

    chat_model: str = "gpt-4o-mini"
    embedding_model: str = "text-embedding-3-small"
    embedding_dim: int = 1536

    chunk_size: int = 1000
    chunk_overlap: int = 200
    retrieval_k: int = 4


@lru_cache
def get_settings() -> Settings:
    """Cached settings instance so the .env file is only parsed once."""
    return Settings()
