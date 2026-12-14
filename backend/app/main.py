import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from functools import lru_cache
from pathlib import Path
from uuid import UUID
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.app.activities import ActivityRequest, generate_activity
from backend.app.config import Settings, load_settings
from openai import AsyncOpenAI, OpenAIError
from backend.app.curriculum import concept_graph, exam_item, progress
from backend.app.exams import next_exam, submit_exam
from backend.app.lectures import LectureQuery, LectureSearch, find_lectures
from backend.app.labs import execute_lab, plan_lab
from backend.app.notebook import learning_graph, snapshot
from backend.app.memory import graph_record, recall, sync_memory
from backend.app.sources import Source
from backend.app.packs import subject_for_concept
from backend.app.packs import exams_for, load_pack, labs_for, subject_ids
from backend.app.trace import TraceStore
from backend.app.tutor import build_tutor_graph

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Initialize SQLite before parallel first-page requests can race to enable WAL.
    trace_store()
    yield


app = FastAPI(title="ProfessorAI", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def refresh_study_records(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path in ("/", "/index.html"):
        response.headers["Cache-Control"] = "no-store"
    if request.method == "POST" and response.status_code < 300 and path.startswith((
        "/api/v1/research/lectures", "/api/v1/lessons/", "/api/v1/workshops/", "/api/v1/exam-attempts", "/api/v1/labs/", "/api/v1/lab-runs/"
    )):
        try:
            store = trace_store()
            student = getattr(request.state, "student", "local-student")
            await asyncio.to_thread(sync_memory, store, student)
        except Exception:
            logger.exception("Pending notebook refresh")
    return response


class TutorRequest(BaseModel):
    lesson_id: UUID | None = None
    question: str = Field(min_length=3, max_length=4000)
    student_id: str = "local-student"


class PreferencesRequest(BaseModel):
    detail_level: Literal["concise", "deep"] = "deep"
    visual: bool = True
    socratic: bool = True


class ExamStartRequest(BaseModel):
    student_id: str = "local-student"
    subject_id: str = "containers"
    concept_id: str
    mode: Literal["diagnostic", "exam"] = "exam"


class ExamSubmitRequest(BaseModel):
    trace_id: UUID | None = None
    answer: str = Field(min_length=1, max_length=10000)


class LabPlanRequest(BaseModel):
    trace_id: UUID | None = None
    student_id: str = "local-student"
    subject_id: str = "containers"


class LabApprovalRequest(BaseModel):
    approved: bool
    plan_hash: str


@lru_cache
def trace_store() -> TraceStore:
    return TraceStore(Path("var/professorai.db"))


ModelScope = Literal["Team", "Dean", "Professor", "Examiner", "Lab Engineer", "Visual Tutor"]


class ModelChoice(BaseModel):
    scope: ModelScope
    model: str | None = Field(max_length=160, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/-]*$")


class ModelConfiguration(BaseModel):
    provider: str
    default_model: str
    choices: dict[str, str]


def effective_settings() -> Settings:
    base = load_settings()
    choices = trace_store().model_choices()
    return replace(base, provider_model=choices.pop("Team", base.provider_model), role_models=choices)


class LectureResponse(LectureSearch):
    events: list[dict[str, Any]]


@app.post("/api/v1/research/lectures")
def research_lectures(request: LectureQuery) -> LectureResponse:
    store = trace_store()
    run_id = store.start_run(request.question)
    try:
        results = find_lectures(request)
        events = [store.record(run_id, 1, "run.started", None, {"question": request.question})]
        events.append(store.record(run_id, 2, "lecture.search", "Researcher", results.model_dump()))
        store.finish(run_id, "completed")
        return LectureResponse(**results.model_dump(), events=events)
    except Exception:
        store.finish(run_id, "failed")
        raise


@app.get("/api/v1/team/models")
def team_models() -> ModelConfiguration:
    settings = load_settings()
    return ModelConfiguration(provider=settings.provider_name, default_model=settings.provider_model,
                              choices=trace_store().model_choices())


@app.post("/api/v1/team/models")
def change_model(request: ModelChoice) -> ModelConfiguration:
    trace_store().set_model_choice(request.scope, request.model)
    return team_models()


@app.get("/api/v1/team/catalog")
async def model_catalog() -> list[str]:
    settings = load_settings()
    if not settings.provider_api_key:
        raise HTTPException(503, "Configure a provider key to load available models.")
    try:
        async with AsyncOpenAI(base_url=settings.provider_base_url, api_key=settings.provider_api_key,
                               timeout=10, max_retries=0) as client:
            page = await client.models.list()
            return sorted({entry.id for entry in page.data})
    except OpenAIError:
        raise HTTPException(502, "Could not load the provider catalog. You can enter a model ID.") from None


async def tutor_events(question: str, student_id: str = "local-student", lesson_id: str | None = None) -> AsyncIterator[dict[str, Any]]:
    settings = effective_settings()
    if not settings.provider_api_key:
        raise RuntimeError("Provider API key is not configured")
    store = trace_store()
    context = ""
    concept = None
    if lesson_id:
        if lesson_id not in {row["id"] for row in store.lessons(student_id)}:
            raise RuntimeError("The selected lesson is unavailable")
        events = store.get(lesson_id)["events"]
        previous = next(event["payload"] for event in events if event["type"] == "run.completed")
        concept = (previous.get("decision") or {}).get("concept")
        subject = previous.get("subject_id") or "containers"
        context = json.dumps({
            "lesson": {key: previous["lesson"].get(key) for key in ("title", "summary", "check_question")},
            "assessed_progress": progress(store.evidence(student_id), subject)["mastery"].get(concept),
            "learner_notes_unverified": [
                note["body"][:800] for note in store.study_notes(lesson_id)[-3:]
            ],
        })
    run_id = store.start_run(question)
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    sequence = 0

    async def emit(event_type: str, agent: str | None, payload: Any) -> None:
        nonlocal sequence
        sequence += 1
        event = store.record(
            run_id, sequence, event_type, agent, jsonable_encoder(payload)
        )
        await queue.put(event)

    async def execute() -> None:
        try:
            indexed = await asyncio.to_thread(sync_memory, store, student_id, question)

            async def retrieve(role: str, topic: str | None):
                records = recall(store, student_id, question, topic, indexed=indexed)
                await emit("memory.retrieved", role, {
                    "records": [r["id"] for r in records],
                    "semantic": [r["id"] for r in records if r["similarity"] is not None],
                    "qdrant": indexed[2] is not None,
                })
                return records

            previous_records = await retrieve("Dean", concept)
            graph = build_tutor_graph(settings, emit, retrieve=retrieve)
            recalled_ids = {r["id"] for r in previous_records if r["id"].startswith("source:") and r["similarity"]}
            passages = [Source.model_validate(graph_record(indexed[0], node)) for node in indexed[1]["nodes"]
                        if node["id"] in recalled_ids and node["id"].startswith("source:paper-")]
            result = await graph.ainvoke({
                "question": question,
                "recalled_sources": passages[:3],
                "lesson_context": json.dumps({"open_lesson": context, "study_records": previous_records}),
                "preferences": store.preferences(student_id),
            })
            result.pop("recalled_sources", None)
            result.pop("lesson_context", None)
            store.finish(run_id, "completed")
            await emit("run.completed", None, result)
            if result.get("lesson"):
                try:
                    _, graph_data, scores = await asyncio.to_thread(sync_memory, store, student_id)
                    await emit("memory.saved", "Researcher", {"qdrant": scores is not None, "records": len(graph_data["nodes"])})
                except Exception:
                    logger.exception("Notebook refresh failed")
                    await emit("memory.failed", "Researcher", {"message": "Lesson saved locally. Memory refresh pending."})
        except Exception as error:
            logger.exception("Tutor run %s failed", run_id)
            store.finish(run_id, "failed")
            await emit(
                "run.failed",
                None,
                {
                    "error_type": type(error).__name__,
                    "message": "The tutor run failed. No result was generated.",
                },
            )
        finally:
            await queue.put(None)

    await emit("run.started", None, {"question": question, "student_id": student_id, "lesson_id": lesson_id})
    task = asyncio.create_task(execute())
    try:
        while event := await queue.get():
            yield event
    finally:
        if not task.done():
            task.cancel()


@app.get("/api/v1/health")
def health() -> dict[str, object]:
    settings = effective_settings()
    return {
        "status": "ok",
        "instance": os.getenv("PROFESSORAI_INSTANCE"),
        "provider": {
            "name": settings.provider_name,
            "model": settings.provider_model,
            "configured": bool(settings.provider_api_key),
        },
    }


@app.post("/api/v1/tutor/stream")
async def tutor_stream(request: TutorRequest) -> StreamingResponse:
    async def body() -> AsyncIterator[str]:
        try:
            async for event in tutor_events(request.question, request.student_id, str(request.lesson_id) if request.lesson_id else None):
                yield f"data: {json.dumps(event)}\n\n"
        except RuntimeError as error:
            yield f"data: {json.dumps({'type': 'run.failed', 'payload': {'message': str(error)}})}\n\n"

    return StreamingResponse(
        body(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/v1/runs/{run_id}")
def get_run(run_id: str) -> dict[str, Any]:
    try:
        return trace_store().get(run_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Run not found") from None


@app.get("/api/v1/subjects")
def subjects() -> dict[str, Any]:
    return {"subjects": [{**{key: value for key, value in load_pack(subject_id).items() if key in {"id", "title"}}, "concept_count": len(load_pack(subject_id)["concepts"])} for subject_id in subject_ids()]}


@app.get("/api/v1/subjects/{subject_id}/graph")
def subject_graph(subject_id: str, student_id: str = "local-student") -> dict[str, Any]:
    student_progress = progress(trace_store().evidence(student_id), subject_id)
    graph = concept_graph(subject_id)
    return {
        "nodes": [
            {
                "id": node,
                "title": graph.nodes[node]["title"],
                "prerequisites": list(graph.predecessors(node)),
                **student_progress["mastery"][node],
            }
            for node in graph.nodes
        ],
        "edges": [{"source": source, "target": target} for source, target in graph.edges],
        "recommended_topics": student_progress["recommended_topics"],
    }


@app.get("/api/v1/subjects/{subject_id}/exam-concepts")
def exam_concepts(subject_id: str) -> dict[str, Any]:
    graph = concept_graph(subject_id)
    concept_ids = dict.fromkeys(item["concept_id"] for item in exams_for(subject_id))
    return {"concepts": [{"id": concept_id, "title": graph.nodes[concept_id]["title"]} for concept_id in concept_ids]}


@app.get("/api/v1/students/{student_id}/progress")
def student_progress(student_id: str, subject_id: str = "containers") -> dict[str, Any]:
    return {
        **progress(trace_store().evidence(student_id), subject_id),
        "exam_history": trace_store().exam_history(student_id),
        "lab_history": trace_store().lab_history(student_id),
    }


@app.get("/api/v1/students/{student_id}")
def student(student_id: str) -> dict[str, Any]:
    return {"id": student_id, "preferences": trace_store().preferences(student_id)}


@app.put("/api/v1/students/{student_id}/preferences")
def update_preferences(student_id: str, request: PreferencesRequest) -> dict[str, Any]:
    preferences = request.model_dump()
    trace_store().set_preferences(student_id, preferences)
    return {"id": student_id, "preferences": preferences}


@app.get("/api/v1/lessons/{lesson_id}/activities")
def lesson_activities(lesson_id: UUID):
    store = trace_store()
    if not any(row["id"] == str(lesson_id) for row in store.lessons()):
        raise HTTPException(404, "Lesson not found")
    return store.lesson_activities(str(lesson_id), with_events=True)


@app.post("/api/v1/lessons/{lesson_id}/activities/{kind}")
async def new_activity(lesson_id: UUID, kind: Literal["simulation", "exam"], request: ActivityRequest):
    settings = effective_settings()
    if not settings.provider_api_key:
        raise HTTPException(503, "Configure NVIDIA before generating an activity.")
    try:
        return await generate_activity(trace_store(), settings, str(lesson_id), kind, request.trace_id)
    except KeyError:
        raise HTTPException(404, "Lesson not found") from None
    except Exception as error:
        logger.warning("Generation failed: %s", type(error).__name__)
        raise HTTPException(502, "Could not generate a verified activity. Please retry.") from None


@app.post("/api/v1/exam-attempts", status_code=201)
def start_exam(request: ExamStartRequest, http_request: Request) -> dict[str, Any]:
    http_request.state.student = request.student_id
    try:
        return next_exam(trace_store(), request.student_id, request.concept_id, request.mode, request.subject_id)
    except StopIteration:
        raise HTTPException(status_code=404, detail="No unused exam item for this concept") from None


@app.post("/api/v1/exam-attempts/{attempt_id}/hints")
def exam_hint(attempt_id: str, http_request: Request) -> dict[str, Any]:
    try:
        attempt = trace_store().get_exam(attempt_id)
        http_request.state.student = attempt["student_id"]
        hints = trace_store().add_hint(attempt_id)
        item = trace_store().generated_question(attempt["item_id"]) or exam_item(attempt["item_id"])
        return {"hints": hints, "hint": item["hint"]}
    except KeyError:
        raise HTTPException(status_code=404, detail="Exam not found") from None
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from None


@app.post("/api/v1/exam-attempts/{attempt_id}/submit")
async def grade_exam(attempt_id: str, request: ExamSubmitRequest, http_request: Request) -> dict[str, Any]:
    settings = effective_settings()
    if not settings.provider_api_key:
        raise HTTPException(status_code=503, detail="Provider API key is not configured")
    try:
        http_request.state.student = trace_store().get_exam(attempt_id)["student_id"]
        return await submit_exam(trace_store(), settings, attempt_id, request.answer, str(request.trace_id) if request.trace_id else None)
    except KeyError:
        raise HTTPException(status_code=404, detail="Exam not found") from None
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from None


@app.get("/api/v1/labs")
def labs(subject_id: str = "containers") -> dict[str, Any]:
    return {
        "labs": [
            {key: value for key, value in lab.items() if key not in {"command", "expected_stdout"}}
            for lab in labs_for(subject_id)
        ]
    }


@app.post("/api/v1/labs/{lab_id}/plans", status_code=201)
async def create_lab_plan(lab_id: str, request: LabPlanRequest, http_request: Request) -> dict[str, Any]:
    http_request.state.student = request.student_id
    settings = effective_settings()
    if not settings.provider_api_key:
        raise HTTPException(status_code=503, detail="Provider API key is not configured")
    try:
        return await plan_lab(trace_store(), settings, request.student_id, lab_id, request.subject_id, str(request.trace_id) if request.trace_id else None)
    except StopIteration:
        raise HTTPException(status_code=404, detail="Lab not found") from None


@app.post("/api/v1/lab-runs/{run_id}/approval")
async def approve_lab_run(run_id: str, request: LabApprovalRequest, http_request: Request) -> dict[str, Any]:
    try:
        http_request.state.student = trace_store().get_lab(run_id)["student_id"]
        if not request.approved:
            trace_store().set_lab_status(run_id, "rejected")
            return trace_store().get_lab(run_id)
        trace_store().approve_lab(run_id, request.plan_hash)
        return await execute_lab(trace_store(), run_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Lab run not found") from None
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from None


@app.get("/api/v1/lab-runs/{run_id}")
def lab_run(run_id: str) -> dict[str, Any]:
    try:
        return trace_store().get_lab(run_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Lab run not found") from None


@app.get("/api/v1/lessons")
def saved_lessons() -> list[dict[str, Any]]:
    return trace_store().lessons()


@app.get("/api/v1/learning-map")
def learning_map() -> dict[str, Any]:
    data = snapshot(trace_store())
    return {"graph": learning_graph(data), "notebook": data}


@app.post("/api/v1/workshops/{concept}/visit")
def workshop_visit(concept: str) -> dict[str, str]:
    if not subject_for_concept(concept):
        raise HTTPException(404, "Unknown concept")
    trace_store().visit_workshop(concept)
    return {"concept": concept, "status": "opened"}


@app.get("/api/v1/notebook")
def current_notebook() -> dict[str, Any]:
    return snapshot(trace_store())


class NoteRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=20000)


@app.get("/api/v1/lessons/{lesson_id}/notes")
def lesson_notes(lesson_id: UUID) -> list[dict[str, Any]]:
    return trace_store().study_notes(str(lesson_id))


@app.post("/api/v1/lessons/{lesson_id}/notes", status_code=201)
def save_lesson_note(lesson_id: UUID, request: NoteRequest) -> dict[str, Any]:
    store = trace_store()
    if str(lesson_id) not in {row["id"] for row in store.lessons()}:
        raise HTTPException(status_code=404, detail="Lesson not found")
    return store.save_note(request.title, request.body, str(lesson_id))


# Register after the API routes so the same local process serves the desktop UI.

dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="desktop")
