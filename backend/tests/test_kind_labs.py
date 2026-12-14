import asyncio
from uuid import uuid4

from backend.app.labs import ProcessResult, execute_kind_lab, lab_plan, plan_hash
from backend.app.store import Store


def approved_kind_run(store):
    run_id = str(uuid4())
    plan = lab_plan("k8s-scheduling-lab", run_id, "kubernetes")
    store.create_lab("local-student", "k8s-scheduling-lab", "k8s-scheduling", plan, plan_hash(plan), run_id)
    store.approve_lab(run_id, plan_hash(plan))
    return run_id


def test_kind_lab_captures_real_steps_and_assigned_node(tmp_path, monkeypatch):
    store = Store(tmp_path / "kind.db")
    run_id = approved_kind_run(store)
    monkeypatch.setattr("backend.app.labs.shutil.which", lambda name: f"/bin/{name}")
    calls = []
    cleaned = []

    async def runner(args, timeout):
        calls.append(args)
        output = f"professorai-{run_id}-worker" if "jsonpath={.spec.nodeName}" in args else "step completed"
        return ProcessResult(output, "", 0)

    async def cleanup(name):
        cleaned.append(name)

    result = asyncio.run(execute_kind_lab(store, run_id, runner, cleanup))

    assert result["status"] == "passed"
    assert result["verifier"]["passed"] is True
    assert f"professorai-{run_id}-worker" in result["stdout"]
    assert len(calls) == 4
    assert cleaned == [f"professorai-{run_id}"]
    assert store.evidence("local-student")[0]["kind"] == "lab"


def test_missing_kind_fails_before_executing_steps(tmp_path, monkeypatch):
    store = Store(tmp_path / "kind.db")
    run_id = approved_kind_run(store)
    monkeypatch.setattr("backend.app.labs.shutil.which", lambda name: None)
    called = False

    async def runner(args, timeout):
        nonlocal called
        called = True
        return ProcessResult("should not happen", "", 0)

    async def cleanup(name):
        pass

    result = asyncio.run(execute_kind_lab(store, run_id, runner, cleanup))

    assert result["status"] == "execution_error"
    assert "kind is not installed" in result["stderr"]
    assert called is False
    assert store.evidence("local-student") == []


def test_kind_manifest_is_part_of_exact_plan_hash():
    run_id = str(uuid4())
    plan = lab_plan("k8s-scheduling-lab", run_id, "kubernetes")
    changed = dict(plan)
    changed["manifest"] = {**plan["manifest"], "metadata": {"name": "different"}}

    assert plan_hash(plan) != plan_hash(changed)
