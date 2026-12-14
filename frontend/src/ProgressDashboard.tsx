import { useEffect, useState } from "react";

type Progress = {
  mastery: Record<string, { state: string; score: number | null; evidence_count: number }>;
  recommended_topics: string[];
  recurring_misconceptions: string[];
  exam_history: { id: string; item_id: string; concept_id: string; status: string; score: number | null; hints: number }[];
  lab_history: { id: string; lab_id: string; status: string; exit_code: number | null }[];
};
type Preferences = { detail_level: "concise" | "deep"; visual: boolean; socratic: boolean };

export function ProgressDashboard({ subjectId, refreshKey }: { subjectId: string; refreshKey: number }) {
  const [data, setData] = useState<Progress | null>(null);
  const [preferences, setPreferences] = useState<Preferences>({ detail_level: "deep", visual: true, socratic: true });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch(`/api/v1/students/local-student/progress?subject_id=${subjectId}`).then((response) => response.json()).then(setData);
    fetch("/api/v1/students/local-student").then((response) => response.json()).then((profile) => setPreferences((current) => ({ ...current, ...profile.preferences })));
  }, [subjectId, refreshKey]);

  async function save() {
    const response = await fetch("/api/v1/students/local-student/preferences", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(preferences) });
    if (response.ok) { setSaved(true); setTimeout(() => setSaved(false), 1800); }
  }

  return (
    <section className="progress-view">
      <span className="eyebrow">Student model</span><h1>Evidence, not impressions</h1>
      <p className="lesson-summary">Mastery is recomputed from examination and lab evidence. Every state remains inspectable.</p>
      <div className="dashboard-grid">
        <article className="dashboard-card"><h2>Recommended next</h2><div className="topic-list">{data?.recommended_topics.map((topic) => <span key={topic}>{topic}</span>) || <span>Loading…</span>}</div></article>
        <article className="dashboard-card"><h2>Recurring misconceptions</h2><p>{data?.recurring_misconceptions.join(", ") || "None recorded"}</p></article>
      </div>
      <article className="dashboard-card"><div className="section-heading"><h2>Concept mastery</h2><span>Two distinct exam items required</span></div><div className="mastery-list">{data && Object.entries(data.mastery).map(([id, value]) => <div className="mastery-row" key={id}><span>{id}</span><div className="mastery-track"><i style={{ width: `${value.score ?? 0}%` }} /></div><strong>{value.score === null ? "Unknown" : `${value.score}%`}</strong><small>{value.evidence_count} records</small></div>)}</div></article>
      <div className="dashboard-grid">
        <article className="dashboard-card"><h2>Examination history</h2>{data?.exam_history.length ? <ul className="history-list">{data.exam_history.map((exam) => <li key={exam.id}><span>{exam.item_id}</span><strong>{exam.score === null ? exam.status : `${Math.round(exam.score * 100)}%`}</strong><small>{exam.hints} hints</small></li>)}</ul> : <p>No assessments yet.</p>}</article>
        <article className="dashboard-card"><h2>Practical lab results</h2>{data?.lab_history.length ? <ul className="history-list">{data.lab_history.map((lab) => <li key={lab.id}><span>{lab.lab_id}</span><strong>{lab.status}</strong><small>Exit {lab.exit_code ?? "—"}</small></li>)}</ul> : <p>No lab runs yet.</p>}</article>
      </div>
      <article className="dashboard-card"><h2>Learning preferences</h2><div className="preferences-form"><label>Explanation depth<select value={preferences.detail_level} onChange={(event) => setPreferences({ ...preferences, detail_level: event.target.value as Preferences["detail_level"] })}><option value="deep">Deep mechanisms</option><option value="concise">Concise review</option></select></label><label><input type="checkbox" checked={preferences.visual} onChange={(event) => setPreferences({ ...preferences, visual: event.target.checked })} /> Generate diagrams and interactive scenes for new lessons</label><label><input type="checkbox" checked={preferences.socratic} onChange={(event) => setPreferences({ ...preferences, socratic: event.target.checked })} /> Socratic checks</label><button className="primary" onClick={save}>{saved ? "Saved" : "Save preferences"}</button></div></article>
    </section>
  );
}
