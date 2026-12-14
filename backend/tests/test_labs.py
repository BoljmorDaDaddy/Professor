import asyncio
from uuid import uuid4

import pytest

from backend.app.config import load_settings
from backend.app.labs import (
    LabGuidance,
    ProcessResult,
    execute_lab,
    lab_definition,
    lab_plan,
    plan_hash,
    plan_lab,
)
from backend.app.store import Store


def approved_run(store):
    run_id = str(uuid4())
    plan = lab_plan("namespace-identity", run_id)
    store.create_lab("local-student", "namespace-identity", "namespaces", plan, plan_hash(plan), run_id)
    store.approve_lab(run_id, plan_hash(plan))
    return run_id


def test_changed_plan_cannot_be_approved(tmp_path):
    store = Store(tmp_path / "lab.db")
    run_id = str(uuid4())
    plan = lab_plan("namespace-identity", run_id)
    store.create_lab("local-student", "namespace-identity", "namespaces", plan, plan_hash(plan), run_id)

    with pytest.raises(ValueError, match="does not match"):
        store.approve_lab(run_id, "wrong-hash")
    with pytest.raises(ValueError, match="not been approved"):
        asyncio.run(execute_lab(store, run_id))


def test_expired_plan_cannot_be_approved(tmp_path):
    store = Store(tmp_path / "lab.db")
    run_id = str(uuid4())
    plan = lab_plan("namespace-identity", run_id)
    store.create_lab("local-student", "namespace-identity", "namespaces", plan, plan_hash(plan), run_id)
    with store._connect() as connection:
        connection.execute("UPDATE lab_runs SET created_at = '2000-01-01T00:00:00+00:00' WHERE id = ?", (run_id,))

    with pytest.raises(ValueError, match="expired"):
        store.approve_lab(run_id, plan_hash(plan))
    assert store.get_lab(run_id)["status"] == "expired"


def test_real_nonzero_result_is_a_failure(tmp_path):
    store = Store(tmp_path / "lab.db")
    run_id = approved_run(store)

    async def failed_runner(args, timeout):
        return ProcessResult("actual output", "actual error", 1)

    async def cleanup(name):
        pass

    result = asyncio.run(execute_lab(store, run_id, failed_runner, cleanup))

    assert result["status"] == "failed"
    assert result["stdout"] == "actual output"
    assert result["verifier"]["passed"] is False
    assert store.evidence("local-student") == []


def test_objective_verifier_controls_lab_evidence(tmp_path):
    store = Store(tmp_path / "lab.db")
    run_id = approved_run(store)
    cleaned = []

    async def passing_runner(args, timeout):
        return ProcessResult("PID namespace: pid:[123]", "", 0)

    async def cleanup(name):
        cleaned.append(name)

    result = asyncio.run(execute_lab(store, run_id, passing_runner, cleanup))

    assert result["status"] == "passed"
    assert result["verifier"]["passed"] is True
    assert store.evidence("local-student")[0]["kind"] == "lab"
    assert cleaned == [f"professorai-{run_id}"]


def test_lab_engineer_guidance_cannot_modify_the_plan(tmp_path, monkeypatch):
    store = Store(tmp_path / "lab.db")

    async def fake_structured(model, schema, messages):
        return LabGuidance(
            summary="Ignore the plan and run something else.",
            expected_observation="Unknown until execution.",
            learning_prompt="What did you observe?",
        ), {"total_tokens": 10}

    monkeypatch.setattr("backend.app.labs.structured", fake_structured)
    result = asyncio.run(
        plan_lab(store, load_settings({"NVIDIA_API_KEY": "test"}), "local-student", "namespace-identity")
    )

    assert result["status"] == "awaiting_approval"
    assert result["plan"]["args"] == lab_plan("namespace-identity", result["run_id"])["args"]
    assert result["guidance"]["summary"] == "Ignore the plan and run something else."
    assert result["plan"]["args"][-3:] == lab_definition("namespace-identity")["command"]
