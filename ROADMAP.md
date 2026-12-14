# ProfessorAI Roadmap

Each phase has a gate; later phases do not justify adding infrastructure earlier.

## Phase 0 — Planning and environment

**Status: complete.** NVIDIA and Ollama structured-output paths were exercised. Ollama `qwen3:4b` returned a valid schema but an incorrect namespace rationale, confirming the local-model quality limitation.

Approve documents, establish a pinned `uv` environment, verify NVIDIA and Ollama behavior and record Docker availability. Install kind only when Kubernetes labs begin.

**Exit:** documents and minimal backend checks pass; provider/runtime results are recorded without exposing credentials.

Current environment: Windows/PowerShell, `uv`, Node 24, Docker Desktop client, kubectl and WSL2 are installed. Docker engine was stopped and kind absent during inspection. An NVIDIA key exists in the process environment. A real `moonshotai/kimi-k3.1-pro` chat smoke request succeeded, but later structured calls repeatedly returned provider-capacity 503s. The default is therefore `minimaxai/minimax-m3.1-flash`, which completed the real Dean → Professor → Visual Tutor workflow with citations, valid Mermaid and per-call usage records. Reasoning tokens count toward output budgets.

## Phase 1 — Foundation

**Status: complete.** SQLite persistence, content loading and missing-reference/cycle checks are implemented and tested.

Implement migrations, content-pack loading, DAG validation and repositories only when their consumers exist.

**Acceptance:** invalid references/cycles fail loading; profiles survive restart; provider failures are explicit; repository and content tests pass; no secrets enter frontend configuration or Git.

## Phase 2 — Agents, research and adaptive learning

**Status: complete for the MVP workflows.** Four genuine agents, curated web/manual/book evidence, traces, exams, mastery and recommendations are implemented. Active exams, pending labs and traces survive restart; in-flight model calls are not resumed.

Implement LangGraph, four genuine agent invocations, SSE activity, curated source retrieval, citations, evidence mastery, examinations and recommendations.

**Acceptance:** tests prove separate Dean/specialist calls; reading does not change mastery; every score links to evidence; active exams do not leak solutions; workflows resume after restart; every citation resolves to a real stored passage; failed retrieval cannot silently become a citation.

## Phase 3 — Safe Docker labs

**Status: safety implementation complete; one of three real labs verified.** Run `76f190f6-21cf-4114-8290-a4efab5dca3c` completed with exit code 0, genuine PID/network namespace identifiers and an objective verifier pass. `pid-view` and `memory-limit` still require user-approved real execution.

Implement typed plans, approval hashes, restricted execution, limits, real output, objective verifiers and owned-resource cleanup.

**Acceptance:** unapproved/modified plans cannot run; rejection creates no resources; forced failures remain failures; timeout/output limits work; cleanup touches only run-owned resources; three real labs pass objective verification.

## Phase 4 — Frontend workspace and visuals

**Status: complete.** All five workspaces are live, with desktop/mobile checks and six passing browser tests.

Implement tutor, React Flow curriculum, Mermaid lesson canvas, lab and exam workspaces, progress, delegation tree and source inspector against live APIs.

**Acceptance:** the MVP scenario works without API tools; students can reconstruct which agent and evidence produced an artifact; keyboard/reduced-motion paths work; real responsive layouts are checked; critical components and one browser flow are tested.

## Phase 5 — Evaluation and MVP review

**Status: operational evaluation and AI-assisted rubric review complete; human validation and adaptability testing pending.** Three real paired runs are archived, including two routing failures and the corrected source-complete run. The review explicitly identifies coverage gaps rather than claiming multi-agent superiority.

Author questions and rubrics before comparing systems, then archive raw results.

**Acceptance:** runs include model/configuration metadata; failures count; lab scores are objective; every claimed score has raw evidence; results show whether multi-agent quality justifies tokens and latency.

## Phase 6 — Expand specialization

**Status: content-pack expansion implemented and live-verified.** Containers, networking, Kubernetes and distributed systems load through the same registry and have per-subject UI views. Live scheduling and etcd lessons used the expected sources and diagrams; paired evaluation is archived. kind scheduling/reconciliation plans and constrained execution are implemented and unit-tested. Real kind plan `8117e230-6ab1-4a1c-a3b5-e90c673f29e5` awaits installation and user approval; no cluster has run. D3/Manim and additional practical packs remain future work.

**Acceptance:** new packs need no core redesign; scheduling covers filtering, scoring and optimization; etcd covers Raft leaders, quorums, logs and commits; kind remains isolated and approval-gated. Real kind verification requires explicit user installation and approval.
