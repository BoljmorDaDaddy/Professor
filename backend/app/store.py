import json
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4


def now() -> str:
    return datetime.now(UTC).isoformat()


class Store:
    def __init__(self, path: Path):
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as connection:
            connection.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS runs (
                    id TEXT PRIMARY KEY,
                    question TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS events (
                    run_id TEXT NOT NULL REFERENCES runs(id),
                    sequence INTEGER NOT NULL,
                    type TEXT NOT NULL,
                    agent TEXT,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (run_id, sequence)
                );
                CREATE TABLE IF NOT EXISTS workshop_visits (
                    student_id TEXT NOT NULL, concept_id TEXT NOT NULL, last_opened TEXT NOT NULL,
                    PRIMARY KEY(student_id, concept_id)
                );
                CREATE TABLE IF NOT EXISTS model_choices (
                    scope TEXT PRIMARY KEY, model TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS study_notes (
                    id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
                    lesson_id TEXT REFERENCES runs(id), created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS students (
                    id TEXT PRIMARY KEY,
                    display_name TEXT NOT NULL,
                    preferences_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS lesson_activities (
                    id TEXT PRIMARY KEY REFERENCES runs(id),
                    lesson_id TEXT NOT NULL REFERENCES runs(id),
                    kind TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS activity_lesson ON lesson_activities(lesson_id,kind);
                CREATE TABLE IF NOT EXISTS exam_attempts (
                    id TEXT PRIMARY KEY,
                    student_id TEXT NOT NULL REFERENCES students(id),
                    item_id TEXT NOT NULL,
                    concept_id TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    status TEXT NOT NULL,
                    hints INTEGER NOT NULL DEFAULT 0,
                    score REAL,
                    feedback TEXT,
                    created_at TEXT NOT NULL,
                    submitted_at TEXT
                );
                CREATE TABLE IF NOT EXISTS exam_responses (
                    attempt_id TEXT PRIMARY KEY REFERENCES exam_attempts(id),
                    answer TEXT NOT NULL,
                    result_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS mastery_evidence (
                    id TEXT PRIMARY KEY,
                    student_id TEXT NOT NULL REFERENCES students(id),
                    concept_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    artifact_id TEXT NOT NULL,
                    score REAL NOT NULL,
                    weight REAL NOT NULL,
                    misconceptions_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(student_id, concept_id, kind, artifact_id)
                );
                CREATE TABLE IF NOT EXISTS lab_runs (
                    id TEXT PRIMARY KEY,
                    student_id TEXT NOT NULL REFERENCES students(id),
                    lab_id TEXT NOT NULL,
                    concept_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    plan_json TEXT NOT NULL,
                    plan_hash TEXT NOT NULL,
                    approved_at TEXT,
                    stdout TEXT,
                    stderr TEXT,
                    exit_code INTEGER,
                    verifier_json TEXT,
                    created_at TEXT NOT NULL,
                    finished_at TEXT
                );
                """
            )

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.path)) as connection, connection:
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            yield connection

    def visit_workshop(self, concept: str, student: str = "local-student") -> None:
        with self._connect() as connection:
            connection.execute("INSERT OR REPLACE INTO workshop_visits VALUES (?, ?, ?)", (student, concept, now()))

    def workshop_history(self, student: str) -> list[dict]:
        with self._connect() as connection:
            return [dict(row) for row in connection.execute(
                "SELECT concept_id, last_opened FROM workshop_visits WHERE student_id=? ORDER BY last_opened DESC", (student,)
            )]

    def exam_archive(self, student: str) -> list[dict]:
        with self._connect() as connection:
            return [dict(row) for row in connection.execute(
                """SELECT a.id,a.item_id,a.concept_id,a.mode,a.status,a.hints,a.score,a.feedback,
                   a.created_at,a.submitted_at,r.answer,g.lesson_id,json_extract(g.content,'$.prompt') AS prompt
                   FROM exam_attempts a LEFT JOIN lesson_activities g ON g.id=a.item_id LEFT JOIN exam_responses r
                   ON a.id=r.attempt_id WHERE a.student_id=? ORDER BY a.created_at DESC""", (student,)
            )]

    def lecture_searches(self) -> list[dict]:
        with self._connect() as connection:
            rows = connection.execute("""
                SELECT r.id, r.question, r.created_at, e.payload_json
                FROM runs r JOIN events e ON r.id=e.run_id
                WHERE e.type='lecture.search' AND e.sequence=2 AND r.status='completed'
                AND NOT EXISTS (SELECT 1 FROM events t WHERE t.run_id=r.id AND t.type='run.completed')
                ORDER BY r.created_at DESC
            """).fetchall()
        return [{"id": row["id"], "question": row["question"], "created_at": row["created_at"],
                 **json.loads(row["payload_json"])} for row in rows]

    def model_choices(self) -> dict[str, str]:
        with self._connect() as connection:
            return dict(connection.execute("SELECT scope, model FROM model_choices"))

    def set_model_choice(self, scope: str, model: str | None) -> None:
        with self._connect() as connection:
            if model is None:
                connection.execute("DELETE FROM model_choices WHERE scope = ?", (scope,))
            else:
                connection.execute("INSERT OR REPLACE INTO model_choices VALUES (?, ?)", (scope, model))

    def start_run(self, question: str, run_id: str | None = None) -> str:
        run_id = run_id or str(uuid4())
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO runs VALUES (?, ?, 'running', ?)",
                (run_id, question, now()),
            )
        return run_id

    def record(self, run_id: str, sequence: int, event_type: str, agent: str | None, payload: Any) -> dict[str, Any]:
        event = {
            "run_id": run_id,
            "sequence": sequence,
            "type": event_type,
            "agent": agent,
            "payload": payload,
            "created_at": now(),
        }
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO events VALUES (?, ?, ?, ?, ?, ?)",
                (run_id, sequence, event_type, agent, json.dumps(payload), event["created_at"]),
            )
        return event

    def finish(self, run_id: str, status: str) -> None:
        with self._connect() as connection:
            connection.execute("UPDATE runs SET status = ? WHERE id = ?", (status, run_id))

    def save_note(self, title: str, body: str, lesson_id: str | None):
        note = {"id": str(uuid4()), "title": title, "body": body, "lesson_id": lesson_id, "created_at": now()}
        with self._connect() as connection:
            connection.execute("INSERT INTO study_notes VALUES (:id, :title, :body, :lesson_id, :created_at)", note)
        return note

    def study_notes(self, lesson_id: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as connection:
            return [dict(row) for row in connection.execute(
                "SELECT * FROM study_notes WHERE (? IS NULL OR lesson_id = ?) ORDER BY created_at",
                (lesson_id, lesson_id),
            )]

    def lessons(self, student_id: str = "local-student") -> list[dict[str, Any]]:
        with self._connect() as connection:
            rows = connection.execute(
                """SELECT r.id, r.question, e.created_at,
                          json_extract(e.payload_json, '$.lesson.title') AS title,
                          json_extract(e.payload_json, '$.subject_id') AS subject_id
                   FROM runs r JOIN events e ON e.run_id = r.id AND e.type = 'run.completed'
                   JOIN events start ON start.run_id = r.id AND start.type = 'run.started'
                   WHERE json_type(e.payload_json, '$.lesson.title') = 'text'
                     AND COALESCE(json_extract(start.payload_json, '$.student_id'), 'local-student') = ?
                   ORDER BY e.created_at DESC""", (student_id,)
            ).fetchall()
        return [dict(row) for row in rows]

    def get(self, run_id: str) -> dict[str, Any]:
        with self._connect() as connection:
            run = connection.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
            if run is None:
                raise KeyError(run_id)
            events = connection.execute(
                "SELECT * FROM events WHERE run_id = ? ORDER BY sequence", (run_id,)
            ).fetchall()
        return {
            "run": dict(run),
            "events": [{**dict(event), "payload": json.loads(event["payload_json"])} for event in events],
        }

    def ensure_student(self, student_id: str = "local-student") -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT OR IGNORE INTO students VALUES (?, ?, '{}', ?)",
                (student_id, "Engineering student", now()),
            )

    def save_activity(self, lesson_id, run, concept, kind, content):
        self.ensure_student()
        with self._connect() as connection:
            connection.execute("INSERT INTO lesson_activities VALUES (?, ?, ?, ?, ?)",
                               (run, lesson_id, kind, json.dumps(content), now()))
            if kind == "simulation":
                return {"simulation": content}
            attempt = str(uuid4())
            connection.execute(
                "INSERT INTO exam_attempts (id, student_id, item_id, concept_id, mode, status, created_at) "
                "VALUES (?, 'local-student', ?, ?, 'exam', 'active', ?)",
                (attempt, run, concept, now()),
            )
            return {"attempt_id": attempt, "concept_id": concept, "prompt": content["prompt"], "hints": 0}

    def previous_questions(self, lesson_id):
        with self._connect() as connection:
            return [row[0] for row in connection.execute(
                "SELECT json_extract(content,'$.prompt') FROM lesson_activities "
                "WHERE lesson_id=? AND kind='exam' ORDER BY created_at DESC LIMIT 4", (lesson_id,))]

    def generated_question(self, item_id):
        with self._connect() as connection:
            row = connection.execute("SELECT content FROM lesson_activities WHERE id=? AND kind='exam'", (item_id,)).fetchone()
            return json.loads(row[0]) if row else None

    def lesson_activities(self, lesson_id, *, with_events=False):
        with self._connect() as connection:
            rows = connection.execute("""
                SELECT a.kind,a.id,a.content,e.id AS attempt_id,e.concept_id,e.hints,e.status
                FROM lesson_activities a LEFT JOIN exam_attempts e ON e.item_id=a.id
                WHERE a.lesson_id=? ORDER BY a.created_at DESC
            """, (lesson_id,)).fetchall()
            if with_events:
                traces = connection.execute("""
                    SELECT e.run_id, e.sequence, e.type, e.agent, e.created_at, e.payload_json
                    FROM events e JOIN lesson_activities a ON a.id=e.run_id
                    WHERE a.lesson_id=? ORDER BY a.created_at, e.sequence
                """, (lesson_id,)).fetchall()
        result = {}
        if with_events:
            result["events"] = []
            for trace in traces:
                event = dict(trace)
                event["payload"] = json.loads(event.pop("payload_json"))
                result["events"].append(event)
        for row in rows:
            if row["kind"] == "simulation" and "simulation" not in result:
                result["simulation"] = json.loads(row["content"])
            if row["kind"] == "exam" and row["status"] == "active" and "attempt" not in result:
                result["attempt"] = {key: row[key] for key in ("attempt_id", "concept_id", "hints")}
                result["attempt"]["prompt"] = json.loads(row["content"])["prompt"]
        return result

    def create_exam(self, student_id: str, item_id: str, concept_id: str, mode: str) -> str:
        self.ensure_student(student_id)
        attempt_id = str(uuid4())
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO exam_attempts (id, student_id, item_id, concept_id, mode, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)",
                (attempt_id, student_id, item_id, concept_id, mode, now()),
            )
        return attempt_id

    def get_exam(self, attempt_id: str) -> dict[str, Any]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)
            ).fetchone()
        if row is None:
            raise KeyError(attempt_id)
        return dict(row)

    def add_hint(self, attempt_id: str) -> int:
        with self._connect() as connection:
            cursor = connection.execute(
                "UPDATE exam_attempts SET hints = hints + 1 WHERE id = ? AND status = 'active'",
                (attempt_id,),
            )
            if cursor.rowcount != 1:
                raise ValueError("Exam is not active")
            return connection.execute(
                "SELECT hints FROM exam_attempts WHERE id = ?", (attempt_id,)
            ).fetchone()[0]

    def submit_exam(self, attempt_id: str, answer: str, result: dict[str, Any]) -> None:
        with self._connect() as connection:
            cursor = connection.execute(
                "UPDATE exam_attempts SET status = 'submitted', score = ?, feedback = ?, submitted_at = ? WHERE id = ? AND status = 'active'",
                (result["score"], result["feedback"], now(), attempt_id),
            )
            if cursor.rowcount != 1:
                raise ValueError("Exam is not active")
            connection.execute(
                "INSERT INTO exam_responses VALUES (?, ?, ?)",
                (attempt_id, answer, json.dumps(result)),
            )

    def add_evidence(self, student_id: str, concept_id: str, kind: str, artifact_id: str, score: float, weight: float, misconceptions: list[str]) -> None:
        self.ensure_student(student_id)
        with self._connect() as connection:
            connection.execute(
                "INSERT OR REPLACE INTO mastery_evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (str(uuid4()), student_id, concept_id, kind, artifact_id, score, weight, json.dumps(misconceptions), now()),
            )

    def evidence(self, student_id: str) -> list[dict[str, Any]]:
        self.ensure_student(student_id)
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT * FROM mastery_evidence WHERE student_id = ? ORDER BY created_at",
                (student_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def preferences(self, student_id: str) -> dict[str, Any]:
        self.ensure_student(student_id)
        with self._connect() as connection:
            row = connection.execute(
                "SELECT preferences_json FROM students WHERE id = ?", (student_id,)
            ).fetchone()
        return json.loads(row[0])

    def set_preferences(self, student_id: str, preferences: dict[str, Any]) -> None:
        self.ensure_student(student_id)
        with self._connect() as connection:
            connection.execute(
                "UPDATE students SET preferences_json = ? WHERE id = ?",
                (json.dumps(preferences), student_id),
            )

    def exam_history(self, student_id: str) -> list[dict[str, Any]]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT id, item_id, concept_id, mode, status, hints, score, feedback, created_at, submitted_at FROM exam_attempts WHERE student_id = ? ORDER BY created_at DESC LIMIT 50",
                (student_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def lab_history(self, student_id: str, limit: int = 50) -> list[dict[str, Any]]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT id, lab_id, concept_id, status, exit_code, verifier_json, created_at, finished_at FROM lab_runs WHERE student_id = ? ORDER BY created_at DESC LIMIT ?",
                (student_id, limit),
            ).fetchall()
        return [
            {**dict(row), "verifier": json.loads(row["verifier_json"]) if row["verifier_json"] else None}
            for row in rows
        ]

    def create_lab(self, student_id: str, lab_id: str, concept_id: str, plan: dict[str, Any], plan_hash: str, run_id: str | None = None) -> str:
        self.ensure_student(student_id)
        run_id = run_id or str(uuid4())
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO lab_runs (id, student_id, lab_id, concept_id, status, plan_json, plan_hash, created_at) VALUES (?, ?, ?, ?, 'awaiting_approval', ?, ?, ?)",
                (run_id, student_id, lab_id, concept_id, json.dumps(plan), plan_hash, now()),
            )
        return run_id

    def get_lab(self, run_id: str) -> dict[str, Any]:
        with self._connect() as connection:
            row = connection.execute("SELECT * FROM lab_runs WHERE id = ?", (run_id,)).fetchone()
        if row is None:
            raise KeyError(run_id)
        result = dict(row)
        result["plan"] = json.loads(result.pop("plan_json"))
        result["verifier"] = json.loads(result["verifier_json"]) if result["verifier_json"] else None
        return result

    def set_lab_status(self, run_id: str, status: str) -> None:
        with self._connect() as connection:
            connection.execute(
                "UPDATE lab_runs SET status = ?, finished_at = CASE WHEN ? IN ('rejected', 'passed', 'failed', 'timed_out', 'execution_error') THEN ? ELSE finished_at END WHERE id = ?",
                (status, status, now(), run_id),
            )

    def approve_lab(self, run_id: str, plan_hash: str) -> None:
        with self._connect() as connection:
            run = connection.execute(
                "SELECT created_at FROM lab_runs WHERE id = ?", (run_id,)
            ).fetchone()
            if run and datetime.now(UTC) > datetime.fromisoformat(run["created_at"]) + timedelta(minutes=15):
                connection.execute(
                    "UPDATE lab_runs SET status = 'expired', finished_at = ? WHERE id = ?",
                    (now(), run_id),
                )
                connection.commit()
                raise ValueError("Approval expired; create a new lab plan")
            cursor = connection.execute(
                "UPDATE lab_runs SET status = 'approved', approved_at = ? WHERE id = ? AND plan_hash = ? AND status = 'awaiting_approval'",
                (now(), run_id, plan_hash),
            )
            if cursor.rowcount != 1:
                raise ValueError("Approval does not match the pending plan")

    def finish_lab(self, run_id: str, status: str, stdout: str, stderr: str, exit_code: int | None, verifier: dict[str, Any]) -> None:
        with self._connect() as connection:
            connection.execute(
                "UPDATE lab_runs SET status = ?, stdout = ?, stderr = ?, exit_code = ?, verifier_json = ?, finished_at = ? WHERE id = ?",
                (status, stdout, stderr, exit_code, json.dumps(verifier), now(), run_id),
            )
