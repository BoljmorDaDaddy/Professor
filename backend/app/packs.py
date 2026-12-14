import json
from functools import lru_cache
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2] / "content" / "subjects"


@lru_cache
def load_pack(subject_id: str) -> dict[str, Any]:
    if not subject_id.replace("-", "").isalnum():
        raise ValueError("Invalid subject ID")
    directory = ROOT / subject_id
    metadata = json.loads((directory / "subject.json").read_text(encoding="utf-8"))
    pack = dict(metadata)
    for name in ("concepts", "exams", "labs", "sources"):
        path = directory / f"{name}.json"
        pack[name] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    concept_ids = {concept["id"] for concept in pack["concepts"]}
    for name in ("exams", "labs", "sources"):
        for item in pack[name]:
            concepts = item.get("concepts", [item.get("concept_id")])
            if missing := set(concepts) - concept_ids:
                raise ValueError(f"{subject_id}: unknown concept references {sorted(missing)}")
    return pack


def subject_ids() -> list[str]:
    return sorted(path.name for path in ROOT.iterdir() if path.is_dir())


def concepts_for(subject_id: str) -> list[dict[str, Any]]:
    return load_pack(subject_id)["concepts"]


def exams_for(subject_id: str) -> list[dict[str, Any]]:
    return load_pack(subject_id)["exams"]


def labs_for(subject_id: str) -> list[dict[str, Any]]:
    return load_pack(subject_id)["labs"]


def subject_for_concept(concept_id: str | None) -> str | None:
    return next(
        (
            item["subject_id"]
            for item in routing_catalog()
            if item["concept_id"] == concept_id
        ),
        None,
    )


def routing_catalog() -> list[dict[str, Any]]:
    return [
        {
            "subject_id": subject_id,
            "concept_id": concept["id"],
            "title": concept["title"],
            "keywords": concept.get("keywords", []),
        }
        for subject_id in subject_ids()
        for concept in concepts_for(subject_id)
    ]
