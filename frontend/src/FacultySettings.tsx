import { GraduationCap, BookOpen, FlaskConical, ClipboardCheck, Search, ChartSpline, Sigma, ChevronDown, SlidersHorizontal } from "lucide-react";
import type { TutorEvent } from "./types";
import { useEffect, useState } from "react";

const faculty = [
  {name:"Dean", icon:GraduationCap, specialty:"Lesson planning", kind:"Runtime agent", skills:"Routes your question, plans a new topic or selects an existing concept, and delegates the lesson.", model:true},
  {name:"Professor", icon:BookOpen, specialty:"Concepts & examples", kind:"Runtime agent", skills:"Builds intuition, explains mechanisms and formal models, and cites retrieved passages.", model:true},
  {name:"Lab Engineer", icon:FlaskConical, specialty:"Practical experiments", kind:"Runtime agent", skills:"Explains a reviewed lab plan, the expected observation, and a follow-up question.", model:true},
  {name:"Examiner", icon:ClipboardCheck, specialty:"Quizzes & grading", kind:"Runtime agent", skills:"Writes source-based exams, grades your answer independently and identifies misconceptions.", model:true},
  {name:"Researcher", icon:Search, specialty:"Sources & lectures", kind:"Local module", skills:"Searches OpenAlex and Crossref, retrieves course passages, and tracks citations and memory saves.", model:false},
  {name:"Visual Tutor", icon:ChartSpline, specialty:"Interactive scenes", kind:"Lesson module", skills:"Designs moving objects, slider formulas, and step-by-step paths from the cited lesson. Your device runs the interactions locally.", model:true},
  {name:"Mathematician", icon:Sigma, specialty:"Formula validation", kind:"Local module", skills:"Checks permitted operations, tests sample inputs for finite results and verifies both sliders affect the output. This local check cannot verify the teaching assumptions.", model:false},
];
type Configuration = {provider:string; default_model:string; choices:Record<string,string>};

export function FacultySettings({onModelChange,events}:{events:TutorEvent[]; onModelChange:(label:string)=>void}) {
  const [config,setConfig] = useState<Configuration | null>(null);
  const [scope,setScope] = useState("Team");
  const [draft,setDraft] = useState("");
  const [models,setModels] = useState<string[]>([]);
  const [notice,setNotice] = useState("");
  const [catalogMessage,setCatalogMessage] = useState("");
  const [saving,setSaving] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    fetch("/api/v1/team/models",{signal:controller.signal}).then(async r=>{
      if(!r.ok) throw new Error();
      const data:Configuration = await r.json();
      setConfig(data); setDraft(data.choices.Team ?? "");
    }).catch(()=>{if(!controller.signal.aborted) setNotice("Could not load model settings. Reopen Agents and skills to retry.");});
    fetch("/api/v1/team/catalog",{signal:controller.signal}).then(async r=>{
      if(!r.ok) throw new Error();
      setModels(await r.json());
    }).catch(()=>{if(!controller.signal.aborted) setCatalogMessage("Catalog unavailable. Enter a provider model ID below.");});
    return ()=>controller.abort();
  },[]);
  const team = config?.choices.Team ?? config?.default_model;
  const effective = (name:string) => config?.choices[name] ?? team;
  async function save(value:string | null) {
    setSaving(true);setNotice("");
    try {
      const r = await fetch("/api/v1/team/models",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope,model:value})});
      if(!r.ok) throw new Error();
      const updated:Configuration = await r.json();
      setConfig(updated);setDraft(updated.choices[scope] ?? "");
      onModelChange(updated.provider+" · "+(updated.choices.Team ?? updated.default_model));
      setNotice("Saved for new requests.");
    } catch { setNotice("Could not save this model. Check the ID and try again."); }
    finally {setSaving(false);}
  }
  return <div className="faculty-settings">

    <div className="faculty-list">{faculty.map(person => {
      const actions = events.filter(event => event.agent === person.name);
      const last = actions.at(-1);
      const started = [...actions].reverse().find(event => event.type === "agent.started" || event.type === "research.started");
      const busy = started && !events.some(event => event.run_id === started.run_id &&
        (event.sequence ?? 0) > (started.sequence ?? 0) &&
        (["run.failed", "run.completed"].includes(event.type) || (event.agent === person.name &&
         ["agent.completed","agent.failed","lecture.search","source.failed"].includes(event.type))));
      const finished = [...actions].reverse().find(event => event.type === "agent.completed");
      const status = busy ? "Working" : last?.type.endsWith(".failed") ? "Failed" : last ? "Done" : "Idle";
      return <details key={person.name} className={status.toLowerCase()}>
        <summary><i><person.icon size={17}/></i><span><strong>{person.name}</strong>
          <small>{busy ? started.payload.task ?? started.payload.query : person.specialty}</small></span>
          <em>{status}</em><ChevronDown size={13}/></summary>
      <p>{person.skills}</p>
      {last?.type === "formula.validated" && <small>{new Date(last.created_at!).toLocaleTimeString()} · {last.payload.metric} = {last.payload.formula}</small>}
      {!person.model && <small>Local module · No model call</small>}
      {started?.created_at && <p>{busy ? "Started" : "Last started"} {new Date(started.created_at).toLocaleTimeString()} · {started.payload.task ?? started.payload.query}</p>}
      {finished && <small>Last call · {finished.payload.reported_model ?? "Model unreported"} · {(finished.payload.duration_ms / 1000).toFixed(2)} s</small>}
      {person.model && <small>Configured model · {effective(person.name) ?? "Loading…"}</small>}
    </details>})}</div>
    <details className="model-config" open={new URLSearchParams(location.search).get("panel") === "agents"}>
      <summary><SlidersHorizontal size={15}/>Model settings<ChevronDown size={15}/></summary>
    <form onSubmit={e=>{e.preventDefault();void save(draft.trim() || null);}}>
      <label>Apply to<select value={scope} disabled={saving} onChange={e=>{setScope(e.target.value);setDraft(config?.choices[e.target.value] ?? "");setNotice("");}}>
        <option value="Team">Whole team</option>{faculty.filter(p=>p.model).map(p=><option key={p.name}>{p.name}</option>)}
      </select></label>
      <p>Current model <strong>{effective(scope) ?? "Loading…"}</strong></p>
      {models.length>0 && <label>Provider catalog<select value={models.includes(draft) ? draft : ""} disabled={saving} onChange={e=>setDraft(e.target.value)}>
        <option value="">Choose a model…</option>{models.map(id=><option key={id}>{id}</option>)}
      </select></label>}
      {catalogMessage && <small>{catalogMessage}</small>}
      <label>Model ID<input value={draft} maxLength={160} disabled={saving} onChange={e=>setDraft(e.target.value)} placeholder={scope==="Team" ? config?.default_model : team} /></label>
      <small>Choose a chat model that supports structured output. Changes apply to new requests.</small>
      <button className="primary" disabled={!config || saving || !draft.trim()}>Save model</button>
      {config?.choices[scope] && <button type="button" disabled={saving} onClick={()=>void save(null)}>{scope==="Team" ? "Use configured default" : "Use team model"}</button>}
      <span role="status">{notice}</span>
    </form></details>
  </div>;
}
