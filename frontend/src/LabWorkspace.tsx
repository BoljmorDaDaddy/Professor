import { observedRequest } from "./observedRequest";
import { useEffect, useState } from "react";
import type { TutorEvent } from "./types";

type Lab = { id: string; concept_id: string; title: string; objective: string; image: string };
type Plan = { run_id: string; status: string; lab: { title: string; objective: string }; plan: { runtime?: string; args: string[]; steps?: { name: string; args: string[]; timeout_seconds: number }[]; resource_name: string; timeout_seconds: number; external_effects: string[] }; plan_hash: string; guidance: { summary: string; expected_observation: string; learning_prompt: string }; events: TutorEvent[] };
type LabResult = { status: string; stdout: string | null; stderr: string | null; exit_code: number | null; verifier: { passed: boolean; rule?: string; cleanup_error?: string } | null };

export function LabWorkspace({ subjectId, initialConcept, onEvents, onEvidence }: { subjectId: string; initialConcept?: string; onEvents: (events: TutorEvent[]) => void; onEvidence: () => void }) {
  const [labs, setLabs] = useState<Lab[]>([]);
  const [selected, setSelected] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [result, setResult] = useState<LabResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setPlan(null); setResult(null); setError("");
    fetch(`/api/v1/labs?subject_id=${subjectId}`).then((response) => response.json()).then((data) => { setLabs(data.labs); setSelected(data.labs.find((lab: Lab) => lab.concept_id === initialConcept)?.id ?? data.labs[0]?.id ?? ""); }).catch(() => setError("Lab definitions could not be loaded."));
  }, [subjectId, initialConcept]);

  async function request(url: string, body: object) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail ?? "Lab request failed");
    return data;
  }

  async function createPlan() {
    setLoading(true); setError(""); setResult(null);
    try { const data = await observedRequest<Plan>(trace_id => request(`/api/v1/labs/${selected}/plans`, { subject_id: subjectId, trace_id }), onEvents); setPlan(data); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not plan lab"); }
    finally { setLoading(false); }
  }

  async function decide(approved: boolean) {
    if (!plan) return;
    setLoading(true); setError("");
    try { const data = await request(`/api/v1/lab-runs/${plan.run_id}/approval`, { approved, plan_hash: plan.plan_hash }); setResult(data); onEvidence(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Lab decision failed"); }
    finally { setLoading(false); }
  }

  return (
    <section className="lab-view">
      <span className="eyebrow">Disposable lab workspace</span>
      <h1>Verify with real execution</h1>
      <p className="lesson-summary">Lab Engineer explains reviewed plans. Approval authorizes the exact command; output and verifier outcomes come from Docker, not the model.</p>
      {labs.length === 0 && <p className="empty-state">No practical labs are registered for this subject yet. Theory and assessments remain available.</p>}
      {labs.length > 0 && <div className="workspace-controls"><label>Experiment<select value={selected} onChange={(event) => { setSelected(event.target.value); setPlan(null); setResult(null); }}>{labs.map((lab) => <option value={lab.id} key={lab.id}>{lab.title}</option>)}</select></label><button className="primary" onClick={createPlan} disabled={loading || !selected}>{loading ? "Working…" : "Prepare lab plan"}</button></div>}
      {plan && <article className="lab-plan"><div className="exam-meta"><span>Lab Engineer · awaiting approval</span><span>{plan.plan.timeout_seconds}s limit</span></div><h2>{plan.lab.title}</h2><p>{plan.guidance.summary}</p><h3>Exact execution plan {plan.plan.runtime ? `· ${plan.plan.runtime}` : "· docker"}</h3><div className="command-plan">{plan.plan.steps ? plan.plan.steps.map((step) => <div className="command-step" key={step.name}><span>{step.name} · {step.timeout_seconds}s</span><pre>{step.args.join(" ")}</pre></div>) : <pre>{plan.plan.args.join(" ")}</pre>}</div><ul>{plan.plan.external_effects.map((effect) => <li key={effect}>{effect}</li>)}</ul><p className="hash">SHA-256 · {plan.plan_hash}</p><p className="hint">Expected observation: {plan.guidance.expected_observation}</p>{!result && <div className="exam-actions"><button onClick={() => decide(false)} disabled={loading}>Reject plan</button><button className="primary" onClick={() => decide(true)} disabled={loading}>{loading ? "Executing…" : "Approve and execute"}</button></div>}</article>}
      {result && <article className={`lab-result ${result.status === "passed" ? "passed" : "failed"}`}><div className="section-heading"><h2>Execution {result.status}</h2><span>Exit {result.exit_code ?? "none"}</span></div><p><strong>Verifier:</strong> {result.verifier?.rule ?? result.verifier?.cleanup_error ?? "No verifier result"}</p><h3>Actual stdout</h3><pre>{result.stdout || "(empty)"}</pre><h3>Actual stderr</h3><pre>{result.stderr || "(empty)"}</pre>{result.status === "passed" && <p className="hint">{plan?.guidance.learning_prompt}</p>}</article>}
      {error && <p className="error-message" role="alert">{error}</p>}
    </section>
  );
}
