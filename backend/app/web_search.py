from urllib.parse import urlparse

import httpx
from langchain_core.tools import tool

from app.config import get_settings
from app.models import SourceChunk


@tool
def search_current_evidence(query: str) -> list[dict]:
    """Search the web for current evidence to verify a claim from an uploaded paper."""
    api_key = get_settings().tavily_api_key
    if not api_key:
        raise RuntimeError("Claim verification requires TAVILY_API_KEY in backend/.env.")
    if not query.strip():
        raise ValueError("A non-empty search query is required for claim verification.")

    try:
        response = httpx.post(
            "https://api.tavily.com/search",
            headers={"Authorization": f"Bearer {api_key}"},
            json={"query": query, "search_depth": "basic", "max_results": 5},
            timeout=30,
        )
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise RuntimeError("Tavily search failed. Check the API key and network connection.") from exc

    payload = response.json()
    if not isinstance(payload, dict) or not isinstance(payload.get("results"), list):
        raise RuntimeError("Tavily returned an invalid search response.")
    sources = []
    for result in payload["results"]:
        if not isinstance(result, dict):
            continue
        url = result.get("url")
        title = result.get("title")
        content = result.get("content")
        if not all(isinstance(value, str) and value for value in (url, title, content)):
            continue
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            continue
        published_date = result.get("published_date")
        sources.append(SourceChunk(
            title=title,
            snippet=content,
            url=url,
            published_date=published_date if isinstance(published_date, str) else None,
        ).model_dump())
    return sources
