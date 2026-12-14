from pydantic import BaseModel

from backend.app.packs import load_pack, subject_ids


class Source(BaseModel):
    id: str
    type: str
    title: str
    publisher: str
    url: str
    locator: str
    excerpt: str
    retrieved_at: str
    concepts: list[str]
    authors: list[str] = []
    edition: str | None = None
    isbn: str | None = None


SOURCES = [Source(**source) for source in load_pack("containers")["sources"]]


def sources_for_concept(concept: str | None, subject_id: str | None = None) -> list[Source]:
    subjects = [subject_id] if subject_id else subject_ids()
    return [
        Source(**source)
        for subject in subjects
        for source in load_pack(subject)["sources"]
        if concept in source["concepts"]
    ]
