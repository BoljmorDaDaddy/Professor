"""Portable local learning handoff. Run from the project root with -m backend.app.notebook."""
import argparse
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from backend.app.curriculum import progress
from backend.app.packs import exams_for, subject_ids
from backend.app.store import Store, now


def snapshot(store: Store, student: str = "local-student") -> dict:
    evidence = store.evidence(student)
    videos = json.loads((Path(__file__).resolve().parents[2] / "content/study-videos.json").read_text(encoding="utf-8"))
    lessons = []
    topics = {}
    for item in store.lessons(student):
        events = store.get(item["id"])["events"]
        result = next(e["payload"] for e in events if e["type"] == "run.completed")
        concept = (result.get("decision") or {}).get("concept")
        if concept and concept.startswith("open-"):
            topics[concept] = concept.removeprefix("open-").replace("-", " ")
        start = next(e["payload"] for e in events if e["type"] == "run.started")
        lessons.append({
            "simulation": store.lesson_activities(item["id"]).get("simulation"),
            "parent_lesson": start.get("lesson_id"),
            "research_topic": (result.get("decision") or {}).get("research_topic"),
            "activity": [{"agent": e["agent"], "type": e["type"], "created_at": e["created_at"], "payload": e["payload"]}
                         for e in events if e["type"] not in {"run.completed", "source.retrieved", "visual.generated", "lecture.search", "memory.saved", "memory.failed"}],
            **item, "lesson": result["lesson"], "visual": result.get("visual"),
            "concept": concept, "videos": result.get("lectures", [v for v in videos if concept in v["concepts"]]),
            "sources": result.get("sources", []),
        })
    prompts = {item["id"]: item["prompt"] for subject in subject_ids() for item in exams_for(subject)}
    exams = [{**attempt, "question": attempt.get("prompt") or prompts.get(attempt["item_id"])} for attempt in store.exam_archive(student)]
    own_ids = {lesson["id"] for lesson in lessons}
    notes = [n for n in store.study_notes() if n["lesson_id"] in own_ids or
             (n["lesson_id"] is None and student == "local-student")]
    return {
        "searches": store.lecture_searches() if student == "local-student" else [],
        "topics": topics, "schema_version": 2, "exported_at": now(), "lessons": lessons,
        "notes": notes, "preferences": store.preferences(student), "workshops": store.workshop_history(student),
        "evidence": evidence, "subjects": {s: progress(evidence, s) for s in subject_ids()},
        "exams": exams, "labs": [store.get_lab(lab["id"]) for lab in store.lab_history(student, limit=-1)],
    }


def learning_graph(data: dict) -> dict:
    nodes, links = {}, []

    def node(kind, key, label, location):
        identity = f"{kind}:{key}"
        nodes[identity] = {"id": identity, "label": label, "file_type": "document",
                           "source_file": "var/notebook/handoff.json", "source_location": location}
        return identity

    def link(src, dst, relation):
        links.append({"source": src, "target": dst, "relation": relation,
                      "confidence": "EXTRACTED", "weight": 1})

    for subject, state in data["subjects"].items():
        course = node("course", subject, subject, f"subjects/{subject}")
        for concept in state["mastery"]:
            link(course, node("concept", concept, concept, f"subjects/{subject}/mastery/{concept}"), "covers")
    if data.get("topics"):
        course = node("course", "independent", "Independent study", "topics")
        for key, label in data["topics"].items():
            link(course, node("concept", key, label, f"topics/{key}"), "covers")
    saved_ids = {item["id"] for item in data["lessons"]}
    for i, lesson in enumerate(data["lessons"]):
        location = f"lessons/{i}"
        saved = node("lesson", lesson["id"], lesson["title"], location)
        if lesson.get("simulation"):
            model = node("simulation", lesson["id"], lesson["simulation"]["title"], f"{location}/simulation")
            link(model, saved, "illustrates")
        if lesson.get("parent_lesson") in saved_ids:
            link(saved, "lesson:" + lesson["parent_lesson"], "follows_up")
        concept = f"concept:{lesson['concept']}"
        if concept in nodes:
            link(saved, concept, "teaches")
        for j, video in enumerate(lesson.get("videos", [])):
            resource = node("video", video["url"], video["title"], f"{location}/videos/{j}")
            link(saved, resource, "supplemented_by")
        for j, source in enumerate(lesson["sources"]):
            src = node("source", source["id"], source["title"], f"{location}/sources/{j}")
            link(saved, src, "cites" if source["id"] in lesson["lesson"].get("citation_ids", []) else "retrieved")
    for i, search in enumerate(data.get("searches", [])):
        location = f"searches/{i}"
        query = node("search", search["id"], search["question"], location)
        for j, video in enumerate(search["lectures"]):
            resource = node("video", video["url"], video["title"], f"{location}/lectures/{j}")
            link(query, resource, "found")
    for kind, collection in [("exam", "exams"), ("lab", "labs"), ("workshop", "workshops")]:
        for i, item in enumerate(data.get(collection, [])):
            key = item.get("id", item["concept_id"])
            title = item.get("item_id") or item.get("lab_id") or item["concept_id"]
            label = f"{title} · {item.get('status', 'opened')}"
            entry = node(kind, key, label, f"{collection}/{i}")
            if item.get("lesson_id") in saved_ids:
                link(entry, "lesson:" + item["lesson_id"], "assesses")
            concept = f"concept:{item['concept_id']}"
            if concept in nodes:
                link(entry, concept, "studied" if kind == "workshop" else "covers")
    for i, evidence in enumerate(data["evidence"]):
        entry = node("evidence", evidence["id"], evidence["artifact_id"], f"evidence/{i}")
        concept = f"concept:{evidence['concept_id']}"
        if concept in nodes:
            link(entry, concept, "assesses")
    for i, note in enumerate(data["notes"]):
        entry = node("note", note["id"], note["title"], f"notes/{i}")
        if note["lesson_id"]:
            link(entry, f"lesson:{note['lesson_id']}", "annotates")
    return {"directed": True, "multigraph": False, "graph": {}, "nodes": list(nodes.values()), "links": links}


def write_json(path: Path, value: dict):
    with NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as output:
        json.dump(value, output, ensure_ascii=False, indent=2)
    os.replace(output.name, path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command")
    save = commands.add_parser("save", help="Save a UTF-8 study note or material")
    save.add_argument("--title", required=True)
    save.add_argument("--file", required=True, type=Path)
    save.add_argument("--lesson", help="Optional saved lesson ID")
    args = parser.parse_args()
    store = Store(Path("var/professorai.db"))
    if args.command == "save":
        if args.lesson and args.lesson not in {row["id"] for row in store.lessons()}:
            parser.error("Unknown saved lesson")
        store.save_note(args.title, args.file.read_text(encoding="utf-8-sig"), args.lesson)
    from backend.app.memory import sync_memory
    data = sync_memory(store, "local-student")[0]
    directory = Path("var/notebook")
    print(f"{len(data['lessons'])} lessons, {len(data['notes'])} notes. See {directory}.")


if __name__ == "__main__":
    main()
