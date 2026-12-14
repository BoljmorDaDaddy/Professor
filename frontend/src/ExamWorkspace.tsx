import { observedRequest } from "./observedRequest";
import { useEffect, useState } from "react";
import type { TutorEvent } from "./types";

export type Attempt = { attempt_id: string; concept_id: string; prompt: string; hints: number };
type Grade = { score_percent: number; feedback: string; weight: number; misconception_codes: string[]; events: TutorEvent[] };

export function ExamWorkspace({ subjectId, initialConcept, onEvents, onEvidence, generated, onNext }: { generated?: Attempt; onNext?: () => void; subjectId: string; initialConcept?: string; onEvents: (events: TutorEvent[]) => void; onEvidence: () => void }) {
  const [concept, setConcept] = useState(initialConcept ?? "namespaces");
  const [attempt, setAttempt] = useState<Attempt | null>(generated ?? null);
  const [concepts, setConcepts] = useState<{ id: string; title: string }[]>([]);
  const [answer, setAnswer] = useState("");
  const [hint, setHint] = useState("");
  const [grade, setGrade] = useState<Grade | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (generated) return;
    setAttempt(null); setGrade(null); setError("");
    fetch(`/api/v1/subjects/${subjectId}/exam-concepts`)
      .then((response) => response.json())
      .then((data) => {
        setConcepts(data.concepts);
        setConcept(initialConcept && data.concepts.some((item: { id: string }) => item.id === initialConcept) ? initialConcept : data.concepts[0]?.id ?? "");
      })
      .catch(() => setError("Exam concepts could not be loaded."));
  }, [subjectId, initialConcept]);

  async function request(url: string, body: object) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail ?? "Exam request failed");
    return data;
  }

  async function start() {
    setLoading(true); setError(""); setAnswer(""); setHint(""); setGrade(null);
    try { setAttempt(await request("/api/v1/exam-attempts", { subject_id: subjectId, concept_id: concept, mode: "exam" })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start exam"); }
    finally { setLoading(false); }
  }

  async function getHint() {
    if (!attempt) return;
    setLoading(true); setError("");
    try {
      const data = await request(`/api/v1/exam-attempts/${attempt.attempt_id}/hints`, {});
      setHint(data.hint);
      setAttempt({ ...attempt, hints: data.hints });
    } catch { setError("Could not get a hint. Please retry."); }
    finally { setLoading(false); }
  }

  async function submit() {
    if (!attempt || !answer.trim()) return;
    setLoading(true); setError("");
    try {
      const data = await observedRequest<Grade>(trace_id => request(`/api/v1/exam-attempts/${attempt.attempt_id}/submit`, { answer, trace_id }), onEvents);
      setGrade(data); onEvidence();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not grade exam"); }
    finally { setLoading(false); }
  }

  return (
    <section className="exam-view">
      <span className="eyebrow">Independent assessment</span>
      {generated ? <h2>Graded exam</h2> : <h1>Explain your mental model</h1>}
      <p className="lesson-summary">The Examiner does not see the Professor’s answer. Hints remain available, but reduce evidence weight.</p>
      {!attempt && <div className="workspace-controls"><label>Concept<select value={concept} onChange={(event) => setConcept(event.target.value)}>{concepts.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><button className="primary" onClick={start} disabled={loading}>Start assessment</button></div>}
      {attempt && <article className="exam-card"><div className="exam-meta"><span>{attempt.concept_id}</span><span>{attempt.hints} hints</span></div><h2>{attempt.prompt}</h2>{hint && <p className="hint"><strong>Hint:</strong> {hint}</p>}<label htmlFor="exam-answer">Your explanation</label><textarea id="exam-answer" rows={8} value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={!!grade} placeholder="Explain the mechanism, not only the terminology…" /><div className="exam-actions">{!grade && <><button onClick={getHint} disabled={loading}>Request a hint</button><button className="primary" onClick={submit} disabled={loading || !answer.trim()}>{loading ? "Examiner working…" : "Submit for independent review"}</button></>}</div></article>}
      {grade && <article className="grade-card"><span className="eyebrow">Examiner result</span><div className="grade-score">{grade.score_percent}<small>/100</small></div><p>{grade.feedback}</p><dl><div><dt>Evidence weight</dt><dd>{grade.weight}</dd></div><div><dt>Misconceptions</dt><dd>{grade.misconception_codes.join(", ") || "None identified"}</dd></div></dl><button className="primary" onClick={() => { setAttempt(null); setGrade(null); setAnswer(""); setHint(""); onNext?.(); }}>Start another assessment</button></article>}
      {error && <p className="error-message" role="alert">{error}</p>}
    </section>
  );
}
