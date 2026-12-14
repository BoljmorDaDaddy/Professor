import asyncio

import pytest

from backend.app.config import load_settings
from backend.app.curriculum import concept_graph, mastery
from backend.app.exams import ExamResult, next_exam, submit_exam
from backend.app.store import Store


def test_content_graph_rejects_missing_prerequisites(monkeypatch):
    monkeypatch.setattr("backend.app.curriculum.CONCEPTS", [{"id": "a", "title": "A", "prerequisites": ["missing"]}])
    with pytest.raises(ValueError, match="Unknown prerequisites"):
        concept_graph()


def test_content_graph_rejects_cycles(monkeypatch):
    monkeypatch.setattr("backend.app.curriculum.CONCEPTS", [
        {"id": "a", "title": "A", "prerequisites": ["b"]},
        {"id": "b", "title": "B", "prerequisites": ["a"]},
    ])
    with pytest.raises(ValueError, match="acyclic"):
        concept_graph()


def test_mastery_requires_two_distinct_exam_items():
    one_exam = [{"concept_id": "namespaces", "kind": "exam", "artifact_id": "one", "score": 1, "weight": 1}]
    repeated = one_exam + [{"concept_id": "namespaces", "kind": "lab", "artifact_id": "lab", "score": 1, "weight": 1}]
    independent = one_exam + [{"concept_id": "namespaces", "kind": "exam", "artifact_id": "two", "score": 1, "weight": 1}]

    assert mastery("namespaces", one_exam)["state"] == "developing"
    assert mastery("namespaces", repeated)["state"] == "developing"
    assert mastery("namespaces", independent)["state"] == "mastered"
    assert mastery("namespaces", [])["state"] == "unknown"


def test_examiner_result_is_persistent_assessed_evidence(tmp_path, monkeypatch):
    store = Store(tmp_path / "learning.db")
    attempt = next_exam(store, "local-student", "namespaces", "exam")
    assert "reference_answer" not in attempt

    async def fake_structured(model, schema, messages):
        return ExamResult(
            score=0.75,
            feedback="Distinguish namespace-local and host PIDs.",
            misconception_codes=[],
            rationale="The main idea is present but the host mapping is unclear.",
        ), {"total_tokens": 100}

    monkeypatch.setattr("backend.app.exams.structured", fake_structured)
    result = asyncio.run(
        submit_exam(store, load_settings({"NVIDIA_API_KEY": "test-key"}), attempt["attempt_id"], "The process has another PID on the host.")
    )
    evidence = store.evidence("local-student")

    assert result["score_percent"] == 75
    assert result["events"][0]["agent"] == "Examiner"
    assert evidence[0]["artifact_id"] == "namespaces-model-1"
    assert evidence[0]["weight"] == 1
    assert store.get(result["run_id"])["run"]["status"] == "completed"
    with pytest.raises(ValueError, match="not active"):
        asyncio.run(submit_exam(store, load_settings({"NVIDIA_API_KEY": "test-key"}), attempt["attempt_id"], "again"))


def test_repeated_item_updates_score_without_becoming_independent_evidence(tmp_path):
    store = Store(tmp_path / "mastery.db")
    store.add_evidence("local-student", "namespaces", "exam", "namespaces-model-1", 1, 1, [])
    store.add_evidence("local-student", "namespaces", "exam", "namespaces-model-1", 0.4, 1, [])
    store.add_evidence("local-student", "namespaces", "exam", "namespaces-model-2", 0.8, 1, [])

    evidence = store.evidence("local-student")
    assert len(evidence) == 2
    assert mastery("namespaces", evidence)["score"] == 60
    assert mastery("namespaces", evidence)["state"] == "developing"


def test_preferences_and_history_are_persistent(tmp_path):
    store = Store(tmp_path / "profile.db")
    attempt = next_exam(store, "local-student", "containers", "exam")
    store.set_preferences("local-student", {"detail_level": "concise", "visual": False})

    assert store.preferences("local-student") == {"detail_level": "concise", "visual": False}
    assert store.exam_history("local-student")[0]["id"] == attempt["attempt_id"]
    assert store.lab_history("local-student") == []
