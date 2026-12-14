import asyncio
import json
from pathlib import Path

from backend.app.config import load_settings
from backend.app.tutor import DeanDecision, Lesson, VisualOutput
from evals.run_eval import evaluate, write_results


def test_evaluation_uses_same_questions_and_records_real_metrics(tmp_path, monkeypatch):
    questions = [{"id": "q1", "question": "Why containers?", "concept": "containers", "required_source_ids": ["docker-what-is-a-container"], "reference_points": []}]
    lesson = Lesson(title="Containers", summary="Isolated processes", intuition="Packages", mechanism="Shared kernel", formal="Process isolation", check_question="Why?", citation_ids=["docker-what-is-a-container"])

    async def fake_structured(model, schema, messages):
        return lesson, {"total_tokens": 10, "prompt_tokens": 6, "completion_tokens": 4}

    class FakeGraph:
        async def ainvoke(self, state):
            return {"decision": DeanDecision(intent="teach", concept="containers", rationale="Container question", visual_required=True), "lesson": lesson, "visual": VisualOutput(mermaid="flowchart LR\n  Image --> Container", rationale="Mechanism")}

    def fake_builder(settings, emit):
        return FakeGraph()

    settings = load_settings({"NVIDIA_API_KEY": "test"})
    results = asyncio.run(evaluate(settings, questions, fake_structured, fake_builder))

    assert results[0]["baseline"]["required_sources_cited"] is True
    assert results[0]["multi_agent"]["visual_valid"] is True
    assert results[0]["multi_agent"]["usage"]["total_tokens"] == 0
    monkeypatch.chdir(tmp_path)
    directory = write_results(settings, results)
    report = (directory / "report.md").read_text()
    assert "pending human review" in report
    assert json.loads((directory / "config.json").read_text())["model"] == settings.provider_model
