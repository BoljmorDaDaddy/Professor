import json

from backend.app.config import load_settings
from backend.app.notebook import learning_graph, snapshot
from backend.app.provider import chat_model
from backend.app.store import Store


def test_reported_model_is_taken_from_provider():
    model = chat_model(load_settings({"NVIDIA_API_KEY": "test", "PROVIDER_MODEL": "requested"}))
    response = {"choices": [{"message": {"role": "assistant", "content": "ready"}}]}
    missing = model._create_chat_result(response)
    assert missing.generations[0].generation_info["reported_model"] is None
    actual = model._create_chat_result({**response, "model": "resolved"})
    assert actual.generations[0].generation_info["reported_model"] == "resolved"


def test_local_handoff_links_legacy_lessons_materials_and_separate_evidence(tmp_path):
    store = Store(tmp_path / "study.db")
    for owner in (None, "another-student"):
        run = store.start_run("What does a namespace isolate?")
        store.record(run, 1, "run.started", None, {"student_id": owner} if owner else {})
        store.record(run, 2, "run.completed", None, {
            "lesson": {"title": "Namespaces", "citation_ids": ["manual"]},
            "decision": {"concept": "namespaces"}, "sources": [{"id": "manual", "title": "Kernel manual"}],
        })
        store.finish(run, "completed")
        if owner is None:
            local_run = run
    store.save_note("My study note", "Revisit process IDs", local_run)
    data = snapshot(Store(store.path))
    assert [lesson["id"] for lesson in data["lessons"]] == [local_run]
    assert data["notes"][0]["body"] == "Revisit process IDs"
    assert data["evidence"] == []
    graph = learning_graph(data)
    assert {edge["relation"] for edge in graph["links"]} >= {"annotates", "cites", "teaches"}
    assert "reference_answer" not in json.dumps(data)

def test_graph_memory_keeps_attempts_notes_and_visits_separate(tmp_path):
    from backend.app.memory import recall
    store = Store(tmp_path / "study.db")
    store.visit_workshop("namespaces")
    exam = store.create_exam("local-student", "pid-item", "namespaces", "exam")
    store.submit_exam(exam, "Two different PID views", {"score":0.8, "feedback":"Explain the observer"})
    store.save_note("Review namespaces", "My example uses PID 2", None)
    other = store.create_exam("another", "secret-item", "namespaces", "exam")
    store.create_lab("local-student","pid-lab","namespaces",{},"digest")
    data = snapshot(store)
    graph = learning_graph(data)
    ids = {n["id"] for n in graph["nodes"]}
    assert {"exam:"+exam, "workshop:namespaces"} <= ids
    assert "exam:"+other not in ids
    assert any(e["source"]=="exam:"+exam and e["target"]=="concept:namespaces" for e in graph["links"])
    assert data["exams"][0]["answer"] == "Two different PID views"
    assert data["evidence"] == []
    selected = recall(store,"local-student","Review my namespaces notes and exams","namespaces")
    assert {r["id"].partition(":")[0] for r in selected} >= {"exam","lab","note","workshop"}
    assert "secret-item" not in json.dumps(selected)
    assert snapshot(store,"another")["notes"] == []
