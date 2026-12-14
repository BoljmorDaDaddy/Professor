import argparse
import asyncio
import json
import subprocess
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi.encoders import jsonable_encoder

from backend.app.config import Settings, load_settings
from backend.app.provider import chat_model, structured
from backend.app.sources import sources_for_concept
from backend.app.tutor import Lesson, build_tutor_graph, validate_mermaid


async def evaluate(
    settings: Settings,
    questions: list[dict[str, Any]],
    structured_fn=structured,
    graph_builder=build_tutor_graph,
) -> list[dict[str, Any]]:
    results = []
    for question in questions:
        sources = sources_for_concept(question["concept"])
        source_json = [source.model_dump(mode="json") for source in sources]
        started = time.monotonic()
        try:
            baseline, usage = await structured_fn(
                chat_model(settings),
                Lesson,
                [
                    (
                        "system",
                        "You are a general-purpose engineering tutor. Answer using "
                        "only the supplied sources. Use only their citation IDs. "
                        "Give summary, intuition, mechanism and formal fields, each "
                        "under 700 characters, plus one unanswered check question.",
                    ),
                    ("user", f"Question: {question['question']}\nSources: {source_json}"),
                ],
            )
            baseline_result = {
                "status": "completed",
                "output": baseline.model_dump(mode="json"),
                "latency_ms": round((time.monotonic() - started) * 1000),
                "usage": usage,
                "required_sources_cited": set(question["required_source_ids"]) <= set(baseline.citation_ids),
            }
        except Exception as error:
            baseline_result = {"status": "failed", "error": type(error).__name__, "latency_ms": round((time.monotonic() - started) * 1000)}

        events = []

        async def emit(event_type, agent, payload):
            if event_type == "agent.completed":
                events.append({"agent": agent, **payload})

        started = time.monotonic()
        try:
            graph = graph_builder(settings, emit)
            output = await graph.ainvoke({"question": question["question"], "preferences": {}})
            visual_valid = None
            if visual := output.get("visual"):
                validate_mermaid(visual.mermaid)
                visual_valid = True
            lesson = output.get("lesson")
            multi_result = {
                "status": "completed",
                "output": jsonable_encoder(output),
                "latency_ms": round((time.monotonic() - started) * 1000),
                "usage": {
                    "total_tokens": sum(event["usage"].get("total_tokens", 0) for event in events),
                    "prompt_tokens": sum(event["usage"].get("prompt_tokens", 0) for event in events),
                    "completion_tokens": sum(event["usage"].get("completion_tokens", 0) for event in events),
                },
                "agent_usage": events,
                "required_sources_cited": bool(lesson) and set(question["required_source_ids"]) <= set(lesson.citation_ids),
                "visual_valid": visual_valid,
            }
        except Exception as error:
            multi_result = {"status": "failed", "error": type(error).__name__, "detail": str(error), "latency_ms": round((time.monotonic() - started) * 1000), "agent_usage": events}
        results.append({"question": question, "baseline": baseline_result, "multi_agent": multi_result})
    return results


def write_results(settings: Settings, results: list[dict[str, Any]]) -> Path:
    run_id = datetime.now(UTC).strftime("%Y%m%dT%H%M%S") + "-" + str(uuid4())[:8]
    directory = Path("evals/results") / run_id
    directory.mkdir(parents=True)
    config = {
        "run_id": run_id,
        "timestamp": datetime.now(UTC).isoformat(),
        "provider": settings.provider_name,
        "model": settings.provider_model,
        "temperature": 0,
        "reasoning_effort": "low",
        "git_commit": subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip() or None,
    }
    (directory / "config.json").write_text(json.dumps(config, indent=2))
    (directory / "questions.json").write_text(json.dumps([item["question"] for item in results], indent=2))
    for name, system in [("baseline_outputs.jsonl", "baseline"), ("multi_agent_outputs.jsonl", "multi_agent")]:
        (directory / name).write_text("".join(json.dumps({"question_id": item["question"]["id"], **item[system]}) + "\n" for item in results))
    metrics = [{
        "question_id": item["question"]["id"],
        "baseline": {key: value for key, value in item["baseline"].items() if key not in {"output"}},
        "multi_agent": {key: value for key, value in item["multi_agent"].items() if key not in {"output"}},
        "qualitative_judgment": "pending_human_review",
    } for item in results]
    (directory / "metrics.json").write_text(json.dumps(metrics, indent=2))
    (directory / "judgments.jsonl").write_text("".join(json.dumps({"question_id": item["question"]["id"], "status": "pending_human_review", "reference_points": item["question"]["reference_points"]}) + "\n" for item in results))
    rows = [
        "# ProfessorAI evaluation\n",
        f"Model: `{settings.provider_model}` · Run: `{run_id}`\n",
        "Qualitative accuracy, depth and adaptability scores are **pending human review**. No such scores are inferred from execution success.\n",
        "| Question | Baseline status | Baseline ms | Baseline tokens | Multi status | Multi ms | Multi tokens | Required sources | Visual valid |",
        "|---|---:|---:|---:|---:|---:|---:|---|---|",
    ]
    for item in results:
        baseline, multi = item["baseline"], item["multi_agent"]
        rows.append(
            f"| {item['question']['id']} | {baseline['status']} | {baseline['latency_ms']} | {baseline.get('usage', {}).get('total_tokens', 'n/a')} | {multi['status']} | {multi['latency_ms']} | {multi.get('usage', {}).get('total_tokens', 'n/a')} | {baseline.get('required_sources_cited')} / {multi.get('required_sources_cited')} | {multi.get('visual_valid', 'n/a')} |"
        )
    (directory / "report.md").write_text("\n".join(rows) + "\n", encoding="utf-8")
    return directory


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--questions", type=Path, default=Path("evals/questions.json"))
    args = parser.parse_args()
    settings = load_settings()
    if not settings.provider_api_key:
        raise SystemExit("Provider key is not configured")
    results = await evaluate(settings, json.loads(args.questions.read_text()))
    print(write_results(settings, results))


if __name__ == "__main__":
    asyncio.run(main())
