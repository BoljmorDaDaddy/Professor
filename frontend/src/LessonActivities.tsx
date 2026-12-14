import { useEffect, useRef, useState } from "react";
import { observedRequest } from "./observedRequest";
import { ExamWorkspace, type Attempt } from "./ExamWorkspace";
import type { TutorEvent } from "./types";

import { LiveExperiment, type Simulation } from "./LiveExperiment";
import { ProcessScene, type Walkthrough } from "./SceneView";
import { SlidersHorizontal } from "lucide-react";

const timeSlice: Simulation = {
  scene: "timeshare",
  title: "How much CPU time goes to useful work?",
  challenge: "Adjust the time slice and the cost of each switch. Can you get above 95%?",
  first: {name:"Time slice", unit:"ms", low:0.1, high:20, initial:4},
  second: {name:"Switch cost", unit:"ms", low:0, high:2, initial:0.6},
  metric:"Useful CPU time", unit:"%", formula:"100 * x / (x + y)",
  program:[100,"x","*","x","y","+","/"],
  assumption:"This example assumes a full slice of useful work followed by one context switch. Shorter slices give each task a turn sooner but spend a larger fraction of time switching.",
  source_id:"https://pages.cs.wisc.edu/~remzi/OSTEP/cpu-sched.pdf",
};

type Props = {
  lessonId: string; stage: number; subject: string; concept: string;
  requested?: string; onEvents: (events: TutorEvent[]) => void; onEvidence: () => void;
};

export function LessonActivities({ lessonId, stage, requested, subject, concept, onEvents, onEvidence }: Props) {
  const [model, setModel] = useState<Simulation | Walkthrough>();
  const [legacy, setLegacy] = useState(false);
  const shown = model ?? (concept === "linux-processes" && !requested ? timeSlice : undefined);
  const [attempt, setAttempt] = useState<Attempt>();
  const [busy, setBusy] = useState("loading");
  const [error, setError] = useState("");
  const started = useRef(false);
  const experiment = useRef<HTMLDivElement>(null);
  const base = "/api/v1/lessons/" + encodeURIComponent(lessonId) + "/activities";

  async function generate(kind: string) {
    setBusy(kind);
    setError("");
    try {
      const result = await observedRequest<{events: TutorEvent[]; simulation?: Simulation | Walkthrough} & Attempt>(async trace_id => {
        const response = await fetch(base + "/" + kind, {
          method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({trace_id}),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail);
        return data;
      }, onEvents);
      if (result.simulation) {
        setModel(result.simulation);
        requestAnimationFrame(() => experiment.current?.scrollIntoView({ block: "start" }));
      }
      else setAttempt(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Activity unavailable. Retry."); }
    finally { setBusy(""); }
  }

  useEffect(() => {
    const abort = new AbortController();
    fetch(base, {signal: abort.signal}).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (abort.signal.aborted) return;
      if (data.events?.length) onEvents(data.events);
      const live = data.simulation?.program || data.simulation?.mode === "process" ? data.simulation : undefined;
      setModel(live);
      setLegacy(!!data.simulation && !live);
      setAttempt(data.attempt);
      if (requested && !started.current && !(requested === "exam" ? data.attempt : live)) {
        started.current = true;
        void generate(requested);
      } else setBusy("");
    }).catch(() => {
      if (!abort.signal.aborted) { setError("Saved activities could not be loaded."); setBusy(""); }
    });
    return () => abort.abort();
  }, [lessonId]);

  return <>
    <div ref={experiment} hidden={stage !== 0}>
      {shown && (shown.mode === "process" ? <ProcessScene key={shown.title} model={shown}/> :
        <LiveExperiment key={shown.formula} model={shown} />)}
      {legacy && !model && <p className="muted">This lesson has an older fixed example. Generate an interactive visual to replace it.</p>}
      {!model?.mode && <button className="activity-action" disabled={!!busy} onClick={() => void generate("simulation")}>
        <SlidersHorizontal size={16}/> {busy === "loading" ? "Loading experiment…" : busy === "simulation" ? "Visual Tutor is building your interactive scene…" : model ? "Upgrade to an interactive visual" : "Generate interactive simulation"}
      </button>}
    </div>
    <div hidden={stage !== 2}>
      {attempt ? <ExamWorkspace key={attempt.attempt_id} subjectId={subject} initialConcept={concept} generated={attempt}
        onEvents={onEvents} onEvidence={onEvidence} onNext={() => setAttempt(undefined)} /> :
        <button className="activity-action" disabled={!!busy} onClick={() => void generate("exam")}>
          {busy === "exam" ? "Examiner is writing your question…" : "Generate graded exam"}
        </button>}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
  </>;
}
