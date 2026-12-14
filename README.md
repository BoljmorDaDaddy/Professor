# ProfessorAI

Local-first adaptive engineering education with observable multi-agent tutoring, verified sources, Mermaid diagrams, independent assessment and approval-gated Docker labs.

## Install on Windows 10 or 11 (x64)

1. Sign in to GitHub with access to this repository. [Download ProfessorAI-Setup-x64.exe](https://github.com/BoljmorDaDaddy/Professor/releases/latest/download/ProfessorAI-Setup-x64.exe) or open the [latest release](https://github.com/BoljmorDaDaddy/Professor/releases/latest).
2. Run setup and leave **Create a desktop shortcut** checked. Python and the compiled interface are bundled. Setup downloads Microsoft WebView2 if missing. This build is unsigned, so Windows may show an unknown publisher warning. You can compare `Get-FileHash .\ProfessorAI-Setup-x64.exe` with the release SHA-256.
3. Double-click **ProfessorAI Desktop** or open **ProfessorAI** from Start. The local server starts and stops with the window.
4. For live tutoring, choose **Add NVIDIA key**. Windows encrypts the saved key for your account. Existing `PROVIDER_API_KEY` or `NVIDIA_API_KEY` environment variables take priority, followed by the saved key and then `%LOCALAPPDATA%\ProfessorAI\.env`. The built-in simulations work without a key.

The app starts with a separate profile in `%LOCALAPPDATA%\ProfessorAI`. It does not import the source checkout's lessons or credentials. Close the app and run the next installer to update. Uninstalling through Windows Settings keeps your profile, including any saved key. Choose **NVIDIA key** → **Remove saved key** before uninstalling to forget it.

No development tools are required for studying. Real container labs require Docker Desktop. Real cluster labs also need the Kubernetes tools listed below.

### Build the installer from source

On Windows x64 with PowerShell 7.4+, uv, Python 3.12 via uv, and Node.js, run these commands at the repository root.

```powershell
uv sync --locked --python 3.12
npm.cmd --prefix frontend ci
./scripts/windows/build.ps1
```

The script downloads and verifies the build tools, tests the embedded runtime in a temporary profile and writes the installer and SHA-256 file to `var/windows/`.

## Implemented

- Dean → Researcher → Professor → Visual Tutor workflow using LangGraph and NVIDIA.
- Separate Examiner and Lab Engineer invocations with persisted activity traces.
- Official web/manual sources and a verified OSTEP book passage with exact citations.
- Four content packs: containers, networking, Kubernetes and distributed systems, loaded without agent changes.
- React workspace with subject selection, tutor, live activity, React Flow prerequisites, exams, labs and progress.
- Reviewed kind cluster plans with exact lifecycle approval, preflight checks and owned-resource cleanup.
- SQLite student preferences, exam/lab history, misconceptions and explainable mastery.
- Exact-plan SHA-256 approval, expiry, constrained Docker execution and real verifier results.
- Paired baseline/multi-agent evaluation artifacts with raw outputs and operational metrics.

## Development setup

Requirements: Windows PowerShell, `uv`, Node.js and an NVIDIA API key. Docker Desktop is needed only for real lab execution.

```powershell
uv sync
cd frontend
npm ci
npm run build
cd ..
```

Set `NVIDIA_API_KEY` globally or copy `.env.example` to `.env` in the project root and enter your key there. The app first checks the environment for `PROVIDER_API_KEY`, then `NVIDIA_API_KEY`. If both are blank or missing it checks the same names in `.env`. The app reads only the key from this file automatically. Git ignores `.env`. The default model is `minimaxai/minimax-m3.1-flash`; `PROVIDER_MODEL` and the other provider settings are configurable.

## Study on desktop from source

Run `powershell.exe -NoProfile -File .\scripts\desktop.ps1` after building the frontend. On a configured desktop you can double-click **ProfessorAI.lnk**. The first desktop launch of this update opens **Pod lab**. Pick a saved lesson in the sidebar to resume it on subsequent launches. After editing the frontend, run `npm.cmd --prefix frontend run build`, close the window and reopen the app.

- **Pod lab** opens a Kubernetes placement simulation. Select pod 4 and raise CPU per pod from 1 to 1.25 to see it move from A to B. Raise memory per pod to 8 GiB to inspect the waiting queue. Each adjustment replays scheduling from empty nodes. The animation compares proposed placements. A real bound pod stays on its assigned node for its lifetime. See the [Kubernetes pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/).
- **Live math lab** opens a two-token attention example. Drag either slider or use the arrow keys. Click the axis name to change the plotted input.
- In a saved lesson, choose **Explore** and **Generate interactive simulation**. For new lessons, the Visual Tutor automatically creates an interactive scene using the cited passages when the visual preference is on. You can change this in Progress. Numerical topics use moving shapes, sliders and formulas. Process walkthroughs let you switch paths, track items and replay steps. Older fixed examples need to be regenerated once. A local module checks permitted operations and sample inputs. It cannot establish that the scientific assumptions are correct.
- The browser computes each slider change locally. The saved formula and ranges are available in the notebook. Moving the sliders does not award mastery.
- Open **Agents and skills** to see live tasks, expand a role for its skills and model, or inspect **Activity history** for reported models and timings.

## Run

Backend, from the repository root:

```powershell
uv run uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

To also load model, endpoint and other settings from `.env` explicitly, use

```powershell
uv run --env-file .env uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Frontend, in another terminal:

```powershell
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Open http://127.0.0.1:5173. API docs are at http://127.0.0.1:8000/docs.

## Verify

```powershell
uv run pytest
cd frontend
npm test
npm run build
npm run test:e2e
```

Browser tests use installed Chrome and deterministic API fixtures. Real NVIDIA and Docker outcomes are never replaced with claimed successes.

## Evaluate

```powershell
uv run python -m evals.run_eval
```

Artifacts are written under `evals/results/<run-id>/`. Qualitative judgments remain pending until reviewed; the runner does not invent accuracy or teaching-quality scores.

## Current limits

- Local single-student deployment; no remote authentication or hostile multi-tenant isolation.
- Four built-in packs include hand-designed workshops. New topics depend on available sources and the selected model. Generated visuals support two-input mathematical scenes and finite step-by-step paths.
- Research uses the curated source registry and supported scholarly indexes.
- Lab commands are predefined. Docker and kind must be installed/running by the user's own action before approval can execute their respective plans.
- Mastery is an explainable heuristic, not a psychometrically validated model.

See `PROJECT.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `EVALUATION.md` and `AGENTS.md` for the design and later phases.

## Desktop study desk

Run `scripts/desktop.ps1` or create a Windows shortcut to it with PowerShell. The launcher serves the built interface on 127.0.0.1:8743 and opens it in a dedicated Edge or Chrome window. Opening the shortcut again focuses the running window. The backend inherits the Windows user environment, including NVIDIA_API_KEY. Startup and lesson restoration run locally. A new tutor question, lab plan, or submitted exam uses the configured model.

The sidebar reopens saved lessons with their passages, diagrams and recorded activity. The desktop remembers the selected lesson in its browser profile. Historical calls may lack model metadata. New calls show the requested model when they start and the model identifier returned by the provider when available.

For a fresh checkout, prepare the Python environment with `uv sync`, then run `npm ci` and `npm run build` in frontend. The Windows shortcut uses a machine-specific path and is excluded from Git.

## Graphify and learning handoff

From the project root, run the commands below in PowerShell. The first command creates a fresh learning snapshot in var/notebook. It includes lessons, source passages, editable diagrams, notes, evidence, course progress and recent assessment and lab history. SQLite holds the durable records.

```powershell
.\.venv\Scripts\python.exe -m backend.app.notebook
$graphify = "$env:USERPROFILE\.local\bin\graphify.exe"
& $graphify query "kubernetes" --graph var/notebook/graph.json
& $graphify query "tutor_events" --graph graphify-out/graph.json
```

Any local model can read var/notebook/handoff.json directly. While ProfessorAI is open, GET http://127.0.0.1:8743/api/v1/notebook for a current snapshot. Use Study notes inside a lesson to save material from the desktop. Follow-up questions include the previous lesson summary, the recorded assessment state for its concept, and excerpts from its three newest notes. To save a UTF-8 note or study material, supply its file and an optional lesson ID from the handoff. Saving regenerates both learning exports. Notes preserve learner or model observations and carry no grading weight.

```powershell
.\.venv\Scripts\python.exe -m backend.app.notebook save --title "Scheduling questions" --file .\notes.md --lesson LESSON_ID
```

Refresh the project code graph after code changes with `graphify update .` at the project root. This pass uses local code extraction. Install the upstream CLI with `uv tool install graphifyy` if needed. Learning data stays under var and is excluded from project indexing.

### Visual learning map

Open **Graphify** in the desktop navigation, or open `/?panel=graphify` on the desktop server. Select a record to see its neighbors, inspect its details, reopen a lesson or follow a material link. Refresh map reads the current local SQLite records. The notebook export and the interactive view use the same graph builder.

Opening an outline workshop records its most recent visit from this version onward. Visits and notes are separate from assessment evidence. The Dean and Professor can retrieve relevant personal study records when routing and teaching, and the Lab Engineer can use topic-related history while planning. Expand **Study memory consulted** in the team activity to see exactly which records were supplied. The Examiner grades the current submission independently.
