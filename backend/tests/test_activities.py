import json

import pytest

from backend.app.activities import Question
from backend.app.notebook import learning_graph, snapshot
from backend.app.store import Store


def test_private_exam_data_and_generated_activities(tmp_path):
    with pytest.raises(ValueError):
        Question(prompt="Explain the effect of a smaller queue. Reference Answer: overflow",
                 hint="Think about capacity", source_id="source")
    with pytest.raises(ValueError):
        Question(prompt="source_id: k8s-scheduler-docs", hint="Think about capacity", source_id="source")
    store = Store(tmp_path / "study.db")
    lesson = store.start_run("Teach queueing")
    store.record(lesson, 1, "run.started", None, {})
    store.record(lesson, 2, "run.completed", None, {
        "lesson": {"title": "Queues"}, "decision": {"concept": "open-queueing"},
    })
    store.finish(lesson, "completed")
    run = store.start_run("simulation")
    store.record(run, 1, "formula.validated", "Mathematician", {"formula": "x + y"})
    store.save_activity(lesson, run, "open-queueing", "simulation", {"title": "Busy queue"})
    question = {"prompt": "Explain the effect of a smaller queue.", "reference_answer": "private criteria"}
    attempt = store.save_activity(lesson, store.start_run("exam"), "open-queueing", "exam", question)
    traces = store.lesson_activities(lesson, with_events=True)["events"]
    assert traces[0]["payload"] == {"formula": "x + y"}
    assert "private criteria" not in json.dumps(traces)
    data = snapshot(store)
    assert "private criteria" not in json.dumps([attempt, data, store.lesson_activities(lesson)])
    assert data["exams"][0]["question"] == question["prompt"]
    assert store.lesson_activities(lesson)["attempt"]["attempt_id"] == attempt["attempt_id"]
    assert {"illustrates", "assesses"} <= {link["relation"] for link in learning_graph(data)["links"]}


def test_live_formula_validates_ranges_and_rejects_non_math():
    from backend.app.simulation import Simulation, calculate, compile_formula
    control = {"name": "Value", "unit": "", "low": 0, "high": 10, "initial": 2}
    fields = dict(first=control, second=control, title="Weighted sum", challenge="Explore",
                  assumption="Fixed weights", source_id="test", metric="Score", unit="")
    model = Simulation(**fields, formula="0.6 * x + 0.4 * y")
    assert calculate(compile_formula(model.formula), 3.25, 8.75) == pytest.approx(5.45)
    for invalid in ["x / y", "x + 1", "x.__class__", "open('x')", "x ** 10000 + y", "x + z"]:
        with pytest.raises(ValueError):
            Simulation(**fields, formula=invalid)
