"""Search public scholarly indexes using a short topic supplied by the Dean."""
import asyncio
import hashlib
import re
from html import unescape

import httpx

from backend.app.sources import Source
from backend.app.store import now


def abstracts(index: str, data: dict):
    if index == "OpenAlex":
        for work in data["results"]:
            if work.get("is_retracted") or not work.get("abstract_inverted_index"):
                continue
            tokens = sorted((i, word) for word, positions in work["abstract_inverted_index"].items() for i in positions)
            yield work["title"], work.get("doi") or work["id"], " ".join(word for _, word in tokens)
    else:
        for work in data["message"]["items"]:
            if work.get("abstract") and work.get("title"):
                yield work["title"][0], work["URL"], unescape(re.sub("<[^>]+>", "", work["abstract"]))


async def search_papers(query: str, concept: str, emit) -> list[Source]:
    indexes = {
        "OpenAlex": ("https://api.openalex.org/works", {"search": query, "per_page": 8, "filter": "has_abstract:true"}),
        "Crossref": ("https://api.crossref.org/works", {"query.title": query, "rows": 8, "filter": "has-abstract:true"}),
    }

    async def lookup(client, index, url, params):
        try:
            response = await client.get(url, params=params)
            response.raise_for_status()
            results = []
            for title, link, passage in abstracts(index, response.json()):
                if not link.startswith("https://") or len(passage) < 90:
                    continue
                digest = hashlib.sha256((link + passage).encode()).hexdigest()[:16]
                results.append(Source(id="paper-" + digest, type="paper", title=title, publisher=index,
                                      url=link, locator="Abstract", excerpt=passage[:2000],
                                      retrieved_at=now(), concepts=[concept]))
                if len(results) == 3:
                    break
            return results
        except (httpx.HTTPError, KeyError, ValueError, AttributeError, TypeError):
            await emit("research.unavailable", "Researcher", {"index": index})
            return []

    await emit("research.started", "Researcher", {"query": query, "indexes": list(indexes)})
    async with httpx.AsyncClient(timeout=7, headers={"User-Agent": "ProfessorAI/1.0 (educational research)"}) as client:
        batches = await asyncio.gather(*(lookup(client, name, *args) for name, args in indexes.items()))
    unique = {}
    for batch in batches:
        for source in batch:
            unique.setdefault(source.url.lower(), source)
    return list(unique.values())[:5]
