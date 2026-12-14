"""Local semantic memory, rebuilt incrementally from each student's notebook."""
import hashlib
import json
import logging
import re
from contextlib import closing
from functools import lru_cache
from threading import Lock
from uuid import NAMESPACE_URL, uuid5

from backend.app.notebook import learning_graph, snapshot, write_json
from backend.app.store import Store

lock = Lock()
logger = logging.getLogger(__name__)
collection = "study_bge_small_v1"


@lru_cache(maxsize=1)
def encoder():
    from fastembed import TextEmbedding
    from pathlib import Path
    cached = any(Path("var/models").glob("models--Qdrant--bge-small-en-v1.5-onnx-Q/snapshots/*/model_optimized.onnx"))
    return TextEmbedding("BAAI/bge-small-en-v1.5", cache_dir="var/models", threads=2, local_files_only=cached)


def graph_record(data: dict, node: dict):
    value = data
    for segment in node["source_location"].split("/"):
        value = value[int(segment)] if isinstance(value, list) else value[segment]
    return value


def index_records(directory, data, graph, question):
    from qdrant_client import QdrantClient, models

    records = {}
    for node in graph["nodes"]:
        record = graph_record(data, node)
        payload = {"record_id": node["id"], "label": node["label"], "record": record}
        payload["digest"] = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        records[str(uuid5(NAMESPACE_URL, node["id"]))] = payload

    with closing(QdrantClient(path=str(directory / "qdrant"))) as client:
        if not client.collection_exists(collection):
            client.create_collection(collection, vectors_config=models.VectorParams(size=384, distance=models.Distance.COSINE))
        existing = {}
        offset = None
        while True:
            batch, offset = client.scroll(collection, limit=256, offset=offset, with_payload=["digest"])
            existing.update({item.id: item.payload["digest"] for item in batch})
            if offset is None:
                break
        changed = [key for key, item in records.items() if existing.get(key) != item["digest"]]
        if changed:
            texts = []
            for key in changed:
                item = records[key]
                record = item["record"]
                if isinstance(record, dict) and "lesson" in record:
                    record = [record["question"], record["lesson"]]
                texts.append(item["label"] + " " + json.dumps(record, ensure_ascii=False))
            vectors = encoder().passage_embed(texts, batch_size=16)
            points = [models.PointStruct(id=key, vector=vector.tolist(), payload=records[key])
                      for key, vector in zip(changed, vectors, strict=True)]
            client.upsert(collection, points)
        stale = existing.keys() - records.keys()
        if stale:
            client.delete(collection, points_selector=models.PointIdsList(points=list(stale)))
        if not question or not records:
            return {}
        vector = next(encoder().query_embed(question))
        hits = client.query_points(collection, query=vector.tolist(), limit=12, score_threshold=0.55,
                                   with_payload=["record_id"]).points
        return {hit.payload["record_id"]: hit.score for hit in hits}


def sync_memory(store: Store, student: str, question: str = ""):
    with lock:
        data = snapshot(store, student)
        graph = learning_graph(data)
        directory = store.path.parent / "notebook"
        if student != "local-student":
            directory = directory / hashlib.sha256(student.encode()).hexdigest()
        directory.mkdir(parents=True, exist_ok=True)
        write_json(directory / "handoff.json", data)
        write_json(directory / "graph.json", graph)
        try:
            scores = index_records(directory, data, graph, question)
        except Exception:
            logger.exception("Qdrant sync failed. Retrying on next study request.")
            scores = None
        return data, graph, scores


def recall(store: Store, student: str, question: str, concept: str | None, *, indexed=None) -> list[dict]:
    data, graph, scores = indexed or sync_memory(store, student, question)
    scores = scores or {}
    focus = f"concept:{concept}"
    related = {e["source"] for e in graph["links"] if e["target"] == focus}
    related.update(e["source"] for e in graph["links"] if e["relation"] == "annotates" and e["target"] in related)
    terms = set(re.findall(r"[\w-]{3,}", question.lower())) - {
        "what", "how", "the", "can", "does", "have", "about", "teach", "and", "with", "for", "did", "this", "from"
    }
    history = bool(re.search(r"\b(previous|last|recent|history|progress|studied|notes?|exams?|labs?)\b", question.lower()))
    candidates = []
    for node in graph["nodes"]:
        kind = node["id"].partition(":")[0]
        if kind not in {"exam", "lesson", "note", "workshop", "lab", "evidence", "source", "video", "simulation"}:
            continue
        record = graph_record(data, node)
        brief = {k: record[k] for k in ("concept_id", "title", "status", "score", "weight", "feedback", "body", "exit_code", "excerpt", "url", "assumption", "challenge", "question") if record.get(k) is not None}
        if kind == "lesson":
            brief["summary"] = record["lesson"].get("summary", "")
        brief = {k: v[:450] if isinstance(v, str) else v for k, v in brief.items()}
        words = set(re.findall(r"\w+", f"{kind} {node['label']} {brief}".lower()))
        similarity = scores.get(node["id"])
        score = len(terms & words) + (8 if node["id"] in related else 0) + 6 * (similarity or 0)
        if score or (history and not concept):
            stamp = record.get("last_opened") or record.get("created_at", "")
            candidates.append((score, stamp, {"id": node["id"], "label": node["label"], "details": brief, "similarity": similarity}))
    candidates.sort(key=lambda row: (row[0], row[1]), reverse=True)
    return [row[2] for row in candidates[:8]]
