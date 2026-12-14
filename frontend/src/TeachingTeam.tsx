import type { TutorEvent } from "./types";

export function TeachingTeam({events}: {events:TutorEvent[]}) {
  const runs = Array.from(new Set(events.map(event => event.run_id))).reverse();
  return <div className="team-list">{!runs.length && <p className="empty-state">Ask a question to see who works on it.</p>}
    {runs.map(id => {
      const trace = events.filter(event => event.run_id === id);
      const roles = Array.from(new Set([...trace].reverse().map(event => event.agent).filter(Boolean)));
      return <section key={id ?? "local"} className="team-run">
        <h3>{trace.find(e => e.type === "run.started")?.payload.question ?? "Workspace request"}</h3>
        {roles.map(role => {
          const actions = trace.filter(e => e.agent === role);
          const last = actions[actions.length-1];
          const calls = actions.filter(e => e.type === "agent.started");
          const finished = actions.filter(e => e.type === "agent.completed");
          const failed = actions.find(e => e.type.endsWith(".failed"));
          const decision = actions.filter(e => e.type === "agent.decision").at(-1);
          const passages = actions.filter(e => e.type === "source.retrieved");
          const pending = !trace.some(e => ["run.failed","run.completed"].includes(e.type)) && (calls.length > finished.length || last.type === "research.started");
          return <article key={role} className="team-card">
            <header><strong>{role}</strong><small>{failed ? "Failed" : pending ? "Working" : last.type === "approval.requested" ? "Awaiting approval" : "Recorded"}</small></header>
            {calls.map(call => <p key={call.sequence}>{call.created_at && <small>{new Date(call.created_at).toLocaleTimeString()}</small>}{call.payload.task}</p>)}
            {actions.filter(e => e.type === "formula.validated").map(e => <p key={e.sequence}>Checked both inputs and sampled the formula locally. {e.payload.metric} = {e.payload.formula}</p>)}
            {actions.filter(e => e.type === "scene.rejected").map(e => <p key={e.sequence}>{e.payload.message}</p>)}
            {actions.filter(e => e.type === "scene.validated").map(e => <p key={e.sequence}>
              {e.payload.mode === "canvas" ? "Checked drawing layers" : "Checked item locations"} · {e.payload.elements.join(" · ")}
            </p>)}
            {decision && <p>{decision.payload.rationale}</p>}
            {actions.filter(e=>e.type==="lecture.search").map(e=><p key={e.sequence}>Found {e.payload.lectures.length} matching lectures{e.payload.unavailable?.length ? " · some indexes unavailable" : ""}.</p>)}
            {actions.filter(e => e.type === "research.started").map(e => <p key={e.sequence}>{e.payload.indexes.join(" · ")}<br/>{e.payload.query}</p>)}
            {actions.filter(e => e.type === "research.unavailable").map(e => <p key={e.sequence}>{e.payload.index} unavailable</p>)}
            {actions.filter(e => e.type === "memory.saved").map(e => <p key={e.sequence}>Graphify · {e.payload.records} records · Qdrant {e.payload.qdrant ? "synced" : "pending"}</p>)}
            {passages.length > 0 && <details><summary>{passages.length} retrieved passages</summary>{passages.map(e => <blockquote key={e.sequence}><b>{e.payload.title}</b><br/>{e.payload.excerpt}</blockquote>)}</details>}
            {actions.filter(e => e.type === "agent.started" || e.type === "agent.completed").map((e,i) => <small key={i}>
              {e.type === "agent.started" ? `Requested · ${e.payload.provider ?? ""} ${e.payload.requested_model ?? "unavailable"}` :
              `Reported model · ${e.payload.reported_model ?? "unavailable"} · ${e.payload.duration_ms} ms${e.payload.usage?.total_tokens != null ? " · " + e.payload.usage.total_tokens + " tokens" : ""}`}
            </small>)}
            {actions.filter(e=>e.type==="memory.retrieved").map(e=><details key={e.sequence}><summary>Study memory consulted</summary>
              {e.payload.semantic && <p>{e.payload.qdrant ? e.payload.semantic.length + " semantic matches from Qdrant" : "Qdrant unavailable · using graph and text matches"}</p>}
              {(e.payload.records as string[]).map(id=><p key={id}><a href={`/?panel=graphify&node=${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">{id}</a></p>)}
            </details>)}
            {failed && <p>{failed.payload.message ?? failed.payload.error_type}</p>}
          </article>;
        })}
        {trace.filter(e => e.type === "run.failed").map((e,i) => <p role="alert" key={i}>{e.payload.message}</p>)}
        <details className="team-audit"><summary>Event history</summary>{trace.map((e,i) => <p key={i}>{e.created_at && new Date(e.created_at).toLocaleTimeString()} · {e.agent ?? "System"} · {e.type}</p>)}</details>
      </section>;
    })}
  </div>;
}
