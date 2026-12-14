import asyncio

from backend.app import main


def test_stream_persists_real_run_events(tmp_path, monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "test-key")
    store = main.TraceStore(tmp_path / "trace.db")
    monkeypatch.setattr(main, "trace_store", lambda: store)

    class FakeGraph:
        async def ainvoke(self, state):
            main_events.append(state["question"])
            return {"decision": {"concept": "open-transformers"}, "lesson": {"title": "Verified lesson", "summary": "Self attention in transformers"}}

    main_events = []
    monkeypatch.setattr(main, "build_tutor_graph", lambda settings, emit, **kwargs: FakeGraph())

    async def collect():
        return [event async for event in main.tutor_events("How do containers work?")]

    events = asyncio.run(collect())
    run_id = events[0]["run_id"]
    saved = store.get(run_id)

    assert [event["type"] for event in events] == ["run.started", "memory.retrieved", "run.completed", "memory.saved"]
    assert saved["run"]["status"] == "completed"
    assert saved["events"][-2]["payload"]["lesson"]["title"] == "Verified lesson"
    assert main_events == ["How do containers work?"]

    from backend.app.memory import sync_memory
    data, graph, matches = sync_memory(store, "local-student", "Self attention in transformers")
    assert data["topics"]["open-transformers"] == "transformers"
    assert any(edge["target"] == "concept:open-transformers" for edge in graph["links"])
    assert "lesson:" + run_id in matches
    assert (tmp_path / "notebook/graph.json").exists()
    assert sync_memory(store, "another", "Self attention in transformers")[0]["lessons"] == []
