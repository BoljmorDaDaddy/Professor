import asyncio

import pytest

from backend.app.config import load_settings
from backend.app.tutor import (
    DeanDecision,
    Lesson,
    VisualOutput,
    build_tutor_graph,
    mermaid_from_content,
    validate_mermaid,
)


def test_tutor_makes_separate_dean_professor_and_visual_calls():
    events = []
    calls = []

    async def emit(event_type, agent, payload):
        events.append((event_type, agent, payload))

    async def invoke(schema, messages):
        calls.append(schema)
        outputs = {
            DeanDecision: DeanDecision(
                intent="teach",
                concept="namespaces",
                rationale="The question asks about kernel isolation.",
                visual_required=True,
            ),
            Lesson: Lesson(
                title="Linux namespaces",
                summary="Namespaces isolate views of kernel resources.",
                intuition="Each process gets a limited view.",
                mechanism="clone accepts CLONE_NEW flags.",
                formal="A namespace wraps a global system resource.",
                check_question="Which namespace would isolate process IDs?",
                citation_ids=["linux-namespaces-7"],
            ),
            VisualOutput: VisualOutput(
                mermaid="flowchart LR\n  A[Process] --> B[Namespace]",
                rationale="A flow shows process membership.",
            ),
        }
        return outputs[schema], {"total_tokens": 10}

    graph = build_tutor_graph(load_settings({}), emit, invoke)
    result = asyncio.run(graph.ainvoke({"question": "How do namespaces work?"}))

    assert calls == [DeanDecision, Lesson, VisualOutput]
    assert result["requested_activity"] == "simulation"
    text_only = asyncio.run(graph.ainvoke({"question": "How do namespaces work?", "preferences": {"visual": False}}))
    assert text_only["requested_activity"] == ""
    explicit = asyncio.run(graph.ainvoke({"question": "Make an interactive visual of namespaces", "preferences": {"visual": False}}))
    assert explicit["requested_activity"] == "simulation"
    assert result["lesson"].citation_ids == ["linux-namespaces-7"]
    assert result["visual"].mermaid.startswith("flowchart")
    assert ("source.cited", "Researcher", {"source_id": "linux-namespaces-7"}) in events


def test_curriculum_guard_prevents_wrong_namespace_sources():
    async def emit(event_type, agent, payload):
        pass

    async def invoke(schema, messages):
        if schema is DeanDecision:
            return DeanDecision(intent="unsupported", concept="linux-processes", rationale="Linux mechanism.", visual_required=False), {}
        if schema is VisualOutput:
            return VisualOutput(mermaid="flowchart LR\n  Process --> Namespace", rationale="Mechanism"), {}
        return Lesson(title="Namespaces", summary="s", intuition="i", mechanism="m", formal="f", check_question="q", citation_ids=["linux-namespaces-7"]), {}

    graph = build_tutor_graph(load_settings({}), emit, invoke)
    result = asyncio.run(graph.ainvoke({"question": "How does namespace isolation work?"}))

    assert result["decision"].concept == "namespaces"
    assert "Curriculum guard" in result["decision"].rationale
    assert {source.id for source in result["sources"]} == {"linux-namespaces-7", "docker-what-is-a-container"}


def test_ordinary_question_is_not_misclassified_as_an_exam():
    async def emit(event_type, agent, payload):
        pass

    async def invoke(schema, messages):
        if schema is DeanDecision:
            return DeanDecision(intent="exam", concept="linux-processes", rationale="Question format.", visual_required=True), {}
        if schema is VisualOutput:
            return VisualOutput(mermaid="flowchart LR\n  CPU --> Virtualization", rationale="Mechanism"), {}
        return Lesson(title="CPU virtualization", summary="s", intuition="i", mechanism="m", formal="f", check_question="q", citation_ids=["ostep-limited-direct-execution"]), {}

    graph = build_tutor_graph(load_settings({}), emit, invoke)
    result = asyncio.run(graph.ainvoke({"question": "How does the operating system virtualize the CPU?"}))

    assert result["decision"].intent == "teach"
    assert result["sources"][0].type == "book"


def test_dean_can_delegate_to_lab_without_forcing_a_lesson():
    calls = []

    async def emit(event_type, agent, payload):
        pass

    async def invoke(schema, messages):
        calls.append(schema)
        return DeanDecision(intent="lab", concept="namespaces", rationale="Practical request.", visual_required=False), {}

    graph = build_tutor_graph(load_settings({}), emit, invoke)
    result = asyncio.run(graph.ainvoke({"question": "Give me a namespace lab"}))

    assert result["decision"].intent == "lab"
    assert calls == [DeanDecision]


def test_professor_cannot_cite_an_unknown_source():
    async def emit(event_type, agent, payload):
        pass

    async def invoke(schema, messages):
        if schema is DeanDecision:
            return DeanDecision(
                intent="teach",
                concept="containers",
                rationale="Container question.",
                visual_required=False,
            ), {}
        return Lesson(
            title="Containers",
            summary="summary",
            intuition="intuition",
            mechanism="mechanism",
            formal="formal",
            check_question="question",
            citation_ids=["invented-source"],
        ), {}

    graph = build_tutor_graph(load_settings({}), emit, invoke)

    with pytest.raises(ValueError, match="Unknown citations"):
        asyncio.run(graph.ainvoke({"question": "Why do containers exist?"}))


def test_mermaid_rejects_active_content():
    with pytest.raises(ValueError, match="not allowed"):
        validate_mermaid("flowchart LR\n  click A \"javascript:alert(1)\"")


def test_mermaid_rejects_a_declaration_without_a_diagram():
    with pytest.raises(ValueError, match="no body"):
        validate_mermaid("sequenceDiagram")


def test_plain_visual_response_strips_code_fences():
    source = mermaid_from_content(
        "```mermaid\nflowchart LR\n  Process --> Namespace\n```"
    )

    assert source == "flowchart LR\n  Process --> Namespace"
