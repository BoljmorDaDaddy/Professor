import json
from pathlib import Path
from typing import Any

import networkx as nx

from backend.app.packs import concepts_for, exams_for, subject_ids

CONTENT = Path("content/subjects/containers")
CONCEPTS = json.loads((CONTENT / "concepts.json").read_text())
EXAMS = json.loads((CONTENT / "exams.json").read_text())


def concept_graph(subject_id: str = "containers") -> nx.DiGraph:
    graph = nx.DiGraph()
    concepts = CONCEPTS if subject_id == "containers" else concepts_for(subject_id)
    concept_ids = {concept["id"] for concept in concepts}
    for concept in concepts:
        missing = set(concept["prerequisites"]) - concept_ids
        if missing:
            raise ValueError(f"Unknown prerequisites: {sorted(missing)}")
        graph.add_node(concept["id"], title=concept["title"], keywords=concept.get("keywords", []))
        for prerequisite in concept["prerequisites"]:
            graph.add_edge(prerequisite, concept["id"])
    if not nx.is_directed_acyclic_graph(graph):
        raise ValueError("Concept graph must be acyclic")
    return graph


def exam_item(item_id: str) -> dict[str, Any]:
    return next(
        item
        for subject_id in subject_ids()
        for item in exams_for(subject_id)
        if item["id"] == item_id
    )


def available_exam(concept_id: str, exclude: set[str] | None = None, subject_id: str = "containers") -> dict[str, Any]:
    excluded = exclude or set()
    return next(
        item
        for item in exams_for(subject_id)
        if item["concept_id"] == concept_id and item["id"] not in excluded
    )


def mastery(concept_id: str, evidence: list[dict[str, Any]]) -> dict[str, Any]:
    relevant = [item for item in evidence if item["concept_id"] == concept_id]
    if not relevant:
        return {"state": "unknown", "score": None, "evidence_count": 0}
    total_weight = sum(item["weight"] for item in relevant)
    score = round(
        100 * sum(item["weight"] * item["score"] for item in relevant) / total_weight,
        1,
    )
    exam_items = {
        item["artifact_id"] for item in relevant if item["kind"] == "exam"
    }
    mastered = score >= 80 and len(exam_items) >= 2
    return {
        "state": "mastered" if mastered else "developing",
        "score": score,
        "evidence_count": len(relevant),
        "independent_exam_items": len(exam_items),
        "explanation": "Mastery requires score >= 80 and two distinct exam items; lesson reads have zero weight.",
    }


def progress(evidence: list[dict[str, Any]], subject_id: str = "containers") -> dict[str, Any]:
    graph = concept_graph(subject_id)
    states = {
        concept["id"]: mastery(concept["id"], evidence) for concept in concepts_for(subject_id)
    }
    mastered = {key for key, value in states.items() if value["state"] == "mastered"}
    recommended = [
        node
        for node in nx.topological_sort(graph)
        if node not in mastered and set(graph.predecessors(node)) <= mastered
    ]
    return {
        "mastery": states,
        "recommended_topics": recommended[:3],
        "recurring_misconceptions": sorted(
            {
                code
                for item in evidence
                for code in json.loads(item["misconceptions_json"])
            }
        ),
    }
