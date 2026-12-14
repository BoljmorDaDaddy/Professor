# ProfessorAI Architecture

## Decision

Use a **durable modular monolith**: one FastAPI process, one explicit LangGraph workflow, independently invoked specialist agents, deterministic side-effect services, SQLite domain storage and durable LangGraph checkpoints. The React frontend uses REST for commands and Server-Sent Events (SSE) for live activity.

A distributed event-driven agent platform is viable when many students or independent agent deployment require it, but queues, PostgreSQL, distributed transactions and service operations are unjustified for a local MVP. A single role-playing prompt is rejected because it cannot provide genuine delegation or independent assessment.

## Runtime topology

```mermaid
flowchart LR
    UI[React workspace] --> API[FastAPI REST + SSE]
    API --> G[Durable LangGraph workflow]
    G --> D[Dean runtime agent]
    D --> P[Professor runtime agent]
    D --> L[Lab Engineer runtime agent]
    D --> E[Examiner runtime agent]
    P --> M[Mathematician module]
    P --> R[Researcher module]
    P --> V[Visual Tutor module]
    L --> S[Deterministic safety gate]
    S --> A[Persisted approval interrupt]
    A --> X[Restricted lab executor]
    X --> VR[Objective result verifier]
    G --> DB[(Domain SQLite)]
    G --> CP[(LangGraph checkpoints)]
    D & P & L & E --> MP[NVIDIA / Ollama provider]
```

Specialists run conditionally. The Dean routes and does not regenerate the Professor's answer, avoiding an unnecessary model call.

## Agent contract

Each runtime agent has a separate system prompt, typed Pydantic input/output, its own model invocation, an `agent_run_id`, lifecycle events and restricted context. A shared invocation helper owns structured-output validation, timeout handling and usage logging.

LangGraph nodes accept `LearningState` and return only fields they own. Persistent state includes student/session/subject IDs, messages, intent, selected concepts, current artifacts, pending approval, citations and errors. It does not duplicate the complete student database.

- **Dean:** returns intent, concept IDs, prerequisites and a short routing rationale.
- **Professor:** returns intuition, formal and internal explanations, optional mathematics, visual specifications, check-for-understanding prompts and citations.
- **Lab Engineer:** returns a typed plan and helps interpret actual observations; it cannot execute commands or declare unverified success.
- **Examiner:** conducts diagnostics and Socratic assessment and scores submissions against private rubrics. Active-exam questions route here rather than to the Professor.
- **Mathematician:** reusable derivations and algorithmic explanations.
- **Researcher:** source retrieval, passage selection and provenance records.
- **Visual Tutor:** validated Mermaid output and interactive visual specifications.

## Workflow

```text
START → load context → Dean route
  diagnostic → Examiner → record evidence
  teach      → Professor → present lesson
  lab        → Lab Engineer → safety gate
  exam       → Examiner → await response/submission
  remediate  → Professor → targeted exercise
  progress   → deterministic profile response
→ update recommendations when evidence changed → checkpoint → END
```

Lab states are `drafted → awaiting_approval → approved/rejected → provisioning → running → verifying → passed/failed/timed_out/execution_error → cleaning_up → completed`.

Executor operations use `lab_run_id` and deterministic resource names for idempotency. LangGraph restarts interrupted nodes from their beginning on resume, so mutating side effects occur after approval and must tolerate retry.

## Content packs

A subject directory contains metadata, concepts and prerequisite edges, lessons, source catalog, labs with deterministic verification rules, examination items, rubrics and misconception codes. The loader validates schemas and references and uses NetworkX to reject cycles and compute the learning frontier.

Ordinary subjects require content rather than core code changes. A new execution modality requires a separately reviewed executor.

## Explainable mastery

For concept `c`, `M_c = 100 * sum(w_i * s_i) / sum(w_i)`, where `s_i` is assessed performance in `[0,1]` and `w_i` reflects evidence type, item difficulty and hint usage.

- Lesson reads have weight zero.
- Objective lab results contribute but cannot establish mastery alone.
- Examination evidence is mandatory.
- `unknown` means no evidence; `developing` means criteria are unmet.
- `mastered` initially requires score >= 80, two independent assessed attempts and examination evidence.
- Repeated identical items are not independent attempts.

Recommendations are unmastered concepts whose prerequisites are mastered; misconception codes can direct remediation to earlier prerequisites. This is an explainable heuristic, not validated psychometrics.

## Persistence

The current implementation uses `var/professorai.db` for domain data and event traces. Active exams, pending lab approvals and histories survive restart. A separate LangGraph checkpoint database remains an upgrade for resuming interrupted in-flight graph execution; the MVP does not resume an interrupted provider call.

| Table | Purpose |
|---|---|
| `students` | Profile and persistent preferences |
| `runs`, `events` | Genuine delegation, source activity, timing and usage |
| `mastery_evidence` | Append-only assessed evidence and misconception codes |
| `exam_attempts`, `exam_responses` | Examination history and rubric results |
| `lab_runs` | Exact plans, hashes, approvals, real output and verifiers |

Curriculum and exam/lab definitions are versioned JSON content. Source records and exact excerpts are copied into persisted run events. Normalized `subjects`, `sessions`, `agent_runs` and `sources` tables are deferred until their query requirements exist.

Known concepts, mastery, recurring misconceptions and recommendations are derived from evidence rather than duplicated mutable fields. Large logs and content snapshots live in private local artifact storage with hashes and metadata in SQLite. SQLite uses foreign keys and WAL mode.

## API contracts

All routes use `/api/v1`, typed JSON, UUIDs and UTC timestamps.

| Endpoint | Purpose |
|---|---|
| `POST /students`; `GET /students/{id}/progress` | Profiles and evidence-backed progress |
| `GET /subjects`; `GET /subjects/{id}/graph` | Content packs and personalized DAG |
| `POST /sessions`; `GET /sessions/{id}` | Start and restore learning |
| `POST /sessions/{id}/turns`; `GET /runs/{id}/events` | Submit work and stream activity |
| `GET /runs/{id}/trace`; `GET /agent-runs/{id}` | Delegation and agent work inspection |
| `GET /messages/{id}/citations`; `GET /sources/{id}` | Claim and source provenance |
| `POST /labs/{id}/plans`; `POST /lab-runs/{id}/approval` | Exact-plan proposal and decision |
| `GET /lab-runs/{id}` | Genuine status, logs and verifier results |
| `POST /exam-attempts` and `/hints`, `/responses`, `/submit` | Independent assessment |
| `GET /health` | Local application/provider configuration status |

SSE events cover agent lifecycle, explicit decision summaries, tools, source states, visual generation, approvals, lab output, evidence and failures. Token deltas need not be persisted. Traces never contain credentials, hidden examination rubrics or raw hidden reasoning.

## Research and source provenance

The Researcher searches the curated registry and SQLite FTS5 passages, fetches allowlisted official web pages and reads registered local books/PDFs. It snapshots content, records hashes and returns exact passages and locators.

Source states are `requested`, `retrieved`, `consulted`, `cited`, `rejected` and `failed`. A citation verifies the existence of a stored passage; it does not automatically prove that the passage supports the claim. Evaluation measures that separately.

Web retrieval uses HTTPS allowlists, local-address blocking, content-type/size/time limits and prompt-injection isolation. Book records retain author, title, edition, ISBN and page/chapter. ProfessorAI does not acquire pirated texts or republish large copyrighted excerpts.

## Laboratory safety

MVP execution supports predefined Docker labs only. Commands are fixed argument arrays without `shell=True`; model or student text cannot become an arbitrary host command. Resources have run-scoped names and labels, CPU/memory/PID/time/output limits and no privileged mode, host namespaces or Docker socket mounts. Networks are disabled by default. Cleanup touches only recorded or ProfessorAI-owned resources.

Approval binds a canonical plan hash and expires. A changed plan requires new approval. Exit codes, stdout, stderr and verifier outcomes are retained honestly.

Host Docker access remains highly privileged. This is a trusted local boundary, not hostile multi-tenant isolation. Later kind labs use a dedicated cluster and namespace-scoped student credentials.

## Frontend

Use Vite, React and TypeScript. The workspace contains curriculum left, lesson/lab/exam center and tutor right, with global agent/source inspectors and a progress view. Narrow layouts collapse panels into accessible tabs.

- Mermaid renders technical diagrams in restricted/sandboxed mode.
- React Flow renders interactive prerequisite and mechanism graphs.
- D3 is added only for a custom simulation; Manim only for isolated rendered animation.
- CSS variables and ordinary CSS provide the visual system; no global state library is required initially.

The activity view shows task, status, rationale summary, timing, model, usage, tool/source activity, output and errors. Inline citations open exact evidence. No generated text is labelled literal model thought.

## Provider configuration

The backend reads `PROVIDER_BASE_URL`, `PROVIDER_API_KEY`, `PROVIDER_MODEL`, `PROVIDER_TIMEOUT_SECONDS` and `PROVIDER_MAX_TOKENS`; the first nonblank API key wins in this order — environment `PROVIDER_API_KEY`, environment `NVIDIA_API_KEY`, then those two names in root `.env`. Defaults target `https://integrate.api.nvidia.com/v1`. Only non-secret display metadata reaches the frontend. Provider conformance tests cover structured output, streaming and usage reporting because OpenAI-compatible behavior varies.

## Security and limitations

Bind to loopback with exact local CORS origins. Student content and selected excerpts may leave the machine when hosted inference is used. Local SQLite and logs are not encrypted. Retrieved documents are untrusted data. Multi-user deployment requires authentication, authorization, encryption and stronger isolation. SQLite is not intended for high write concurrency. Local models and LLM grading remain fallible.
