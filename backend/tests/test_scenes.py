import asyncio
import json
from types import SimpleNamespace
from uuid import uuid4

import pytest

from backend.app import activities
from backend.app.config import load_settings
from backend.app.notebook import learning_graph, snapshot
from backend.app.scenes import parse_scene
from backend.app.simulation import calculate
from backend.app.store import Store

COMMON = dict(title="Travel", challenge="Move a package", assumption="Constant speed", source_id="manual")
STEPS = dict(COMMON, mode="process", places=["Depot", "Home"], items=["Package"],
             routes=[dict(name="Deliver", steps=[dict(action="Load", positions=[1]),
                                                 dict(action="Unload", positions=[2])])])
CANVAS = dict(COMMON, mode="canvas", metric="Distance", unit="m", formula="x * y",
              first=dict(name="Speed", unit="m/s", low=0, high=5, initial=1),
              second=dict(name="Duration", unit="s", low=1, high=10, initial=2, step=1),
              layers=[dict(label="Path", shape="polyline", x="5+i", y="20", repeat=20),
                      dict(label="Truck", shape="box", x="5+v", y=20, size=4)])


def test_dynamic_drawings_are_bounded_and_not_browser_code():
    data = parse_scene(json.dumps(CANVAS), {"manual": "example"})
    assert calculate(data["layers"][1]["programs"]["x"], 3, 4, v=12) == 17
    assert calculate(data["layers"][0]["programs"]["x"], 3, 4, i=7) == 12
    for changes in [dict(x="window.open()"), dict(x="i+200"), dict(x="x"),
                    dict(repeat=400), dict(shape="script"), dict(size=-1), dict(onclick="x")]:
        broken = dict(CANVAS, layers=[CANVAS["layers"][0], {**CANVAS["layers"][1], **changes}])
        with pytest.raises(ValueError):
            parse_scene(json.dumps(broken), {"manual": "example"})
    for steps in [[1], [3], [], [1, 2]]:
        broken = dict(STEPS, routes=[dict(name="Bad", steps=[dict(action="Load", positions=[1]),
                                                             dict(action="Unload", positions=steps)])])
        with pytest.raises(ValueError):
            parse_scene(json.dumps(broken), {"manual": "example"})


@pytest.mark.parametrize("scene", [STEPS, CANVAS])
def test_repair_persistence_and_trace(tmp_path, monkeypatch, scene):
    db = Store(tmp_path / "lesson.db")
    lesson = db.start_run("Follow a package")
    db.record(lesson, 1, "run.started", None, {})
    db.record(lesson, 2, "run.completed", None, {
        "decision": {"concept": "open-delivery"}, "lesson": {"citation_ids": ["manual"], "title": "Delivery"},
        "sources": [{"id": "manual", "title": "Manual", "excerpt": "Packages are loaded at a depot."}],
    })
    db.finish(lesson, "completed")
    replies = iter([dict(scene, source_id="invented"), scene])

    async def invoke(messages):
        assert "Follow a package" in messages[1][1]
        return SimpleNamespace(content=json.dumps(next(replies)), response_metadata={"reported_model":"test-model"})

    monkeypatch.setattr(activities, "chat_model", lambda _: SimpleNamespace(ainvoke=invoke))
    generated = asyncio.run(activities.generate_activity(db, load_settings({}), lesson, "simulation", uuid4()))
    events = generated["events"]
    assert [e["sequence"] for e in events] == list(range(1, len(events)+1))
    assert [e["payload"]["reported_model"] for e in events if e["type"] == "agent.completed"] == ["test-model"] * 2
    assert "scene.rejected" in [e["type"] for e in events]
    saved = db.lesson_activities(lesson, with_events=True)
    assert saved["simulation"] == generated["simulation"]
    assert saved["events"][-1]["type"] == "activity.saved"
    data = snapshot(db)
    assert data["lessons"][0]["simulation"] == saved["simulation"]
    assert any(n["id"] == "simulation:" + lesson for n in learning_graph(data)["nodes"])
