import { useEffect, useMemo, useState } from "react";
import { ControlButton, Controls, Handle, Position, ReactFlow, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { kind, prepareGraph, shortestPath, type Entry, type Graph } from "./learningGraph";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type MapData = { graph: Graph; notebook: Record<string, Json> };
type Dot = Node<{ label: string; color: string; focused: boolean }, "dot">;

function GraphDot({ data }: NodeProps<Dot>) {
  return <div className="graph-dot" style={{ backgroundColor: data.color }} title={data.label}>
    <Handle type="target" position={Position.Top} />
    <Handle type="source" position={Position.Bottom} />
    {data.focused && <span>{data.label}</span>}
  </div>;
}

const nodeTypes = { dot: GraphDot };
const emptyGraph: Graph = { nodes: [], links: [] };
const detailKeys = ["question", "summary", "body", "answer", "feedback", "status", "mode", "score", "weight", "hints", "exit_code", "last_opened", "created_at", "publisher", "locator", "excerpt", "state", "evidence_count"];

function recordAt(data: MapData, entry: Entry) {
  let value: Json = data.notebook;
  for (const key of entry.source_location.split("/")) {
    if (!value || typeof value !== "object") return {};
    value = Array.isArray(value) ? value[Number(key)] : value[key];
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function FitPath({ path }: { path: string[] }) {
  const { fitView } = useReactFlow();
  return <ControlButton title="Fit highlighted path" aria-label="Fit highlighted path" disabled={!path.length}
    onClick={() => void fitView({ nodes: path.map(id => ({ id })), duration: 220, padding: "15%", maxZoom: 1.8 })}>↔</ControlButton>;
}

export function LearningMap({ openLesson }: { openLesson: (id: string) => void }) {
  const [data, setData] = useState<MapData | null>(null);
  const [selected, setSelected] = useState(new URLSearchParams(location.search).get("node") ?? "");
  const [hidden, setHidden] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/v1/learning-map", { signal: abort.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const result: MapData = await response.json();
      if (abort.signal.aborted) return;
      setData(result);
      setError("");
      setSelected(id => result.graph.nodes.some(node => node.id === id) ? id : "");
    }).catch(() => { if (!abort.signal.aborted) setError("Could not load your learning map."); });
    return () => abort.abort();
  }, [reload]);

  const graph = useMemo(() => prepareGraph(data?.graph ?? emptyGraph), [data]);
  const shown = graph.points.filter(point => !hidden.includes(point.community.id));
  const visible = new Set(shown.map(point => point.id));
  const current = shown.find(node => node.id === selected);
  const neighbors = shown.filter(node => graph.adjacency.get(selected)?.has(node.id));
  const term = search.trim().toLowerCase();
  const matched = term ? shown.filter(node => (node.label + " " + node.id).toLowerCase().includes(term)) : [];
  const byId = new Map(graph.points.map(point => [point.id, point]));
  const path = start && end ? shortestPath(graph.adjacency, start, end, visible) : [];
  const pathIndex = new Map(path.map((id, index) => [id, index]));
  const nodes: Dot[] = shown.map(point => {
    const index = pathIndex.get(point.id);
    const focused = point.id === selected || point.id === start || point.id === end;
    return {
      id: point.id, type: "dot", position: { x: point.x, y: point.y },
      width: point.size, height: point.size, ariaLabel: point.label, selected: point.id === selected,
      zIndex: focused ? 2 : 0,
      style: { opacity: start && end && index === undefined && !focused ? 0.24 : 1 },
      data: { label: point.label, color: index !== undefined ? "#ffe09a" : point.community.color, focused },
    };
  });
  const edges: Edge[] = graph.links.filter(link => visible.has(link.source) && visible.has(link.target)).map((link, index) => {
    const a = pathIndex.get(link.source);
    const b = pathIndex.get(link.target);
    const lit = a !== undefined && b !== undefined && Math.abs(a - b) === 1;
    const related = link.source === selected || link.target === selected;
    return {
      id: String(index), source: link.source, target: link.target, type: "straight",
      animated: lit, zIndex: lit ? 1 : 0,
      ariaLabel: link.relation.replaceAll("_", " "),
      style: { stroke: lit ? "#ffe09a" : byId.get(link.source)?.community.color,
        strokeWidth: lit ? 2.5 : related ? 1.4 : 1, opacity: lit ? 1 : start && end ? 0.13 : related ? 0.8 : 0.33 },
    };
  });
  const record = data && current ? recordAt(data, current) : {};

  function select(id: string) {
    setSelected(id);
    if (start && id !== start) setEnd(id);
  }

  return <section className="learning-map">
    <header><div><h1>Graphify learning map</h1><p>Explore how your lessons, notes, and evidence connect.</p></div>
      <button onClick={() => setReload(value => value + 1)}>Refresh map</button></header>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p>Loading your study history…</p>}
    {data && <div className="graph-layout">
      <div className="graph-stage">
        <div className="graph-toolbar">
          <label>Find a record<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Lesson, topic, note…" /></label>
          <span>{shown.length} records · {edges.length} connections</span>
        </div>
        {term && <div className="map-picker">{matched.length ? matched.map(node =>
          <button key={node.id} aria-pressed={selected === node.id} onClick={() => { select(node.id); setSearch(""); }}>{kind(node.id)} · {node.label}</button>
        ) : <p>No matching records.</p>}</div>}
        <div className="study-graph" aria-label="Connected learning records">
          <ReactFlow className="dark" nodeTypes={nodeTypes} nodes={nodes} edges={edges} nodeOrigin={[0.5, 0.5]}
            nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} minZoom={0.1} maxZoom={3}
            fitView fitViewOptions={{ maxZoom: 2, padding: "8%" }}
            onNodeClick={(_, node) => select(node.id)}
            onNodesChange={changes => {
              const choice = [...changes].find(change => change.type === "select" && change.selected);
              if (choice?.type === "select") select(choice.id);
            }}>
            <Controls showInteractive={false}><FitPath path={path} /></Controls>
          </ReactFlow>
          {!shown.length && <p className="graph-empty">{graph.points.length ? "All communities are hidden." : "No study records yet."}</p>}
        </div>
      </div>
      <aside className="graph-sidebar" aria-label="Graph controls">
        <section aria-label="Communities">
          <h2>Communities</h2>
          <label className="graph-community"><input type="checkbox" checked={!hidden.length}
            ref={input => { if (input) input.indeterminate = hidden.length > 0 && shown.length > 0; }}
            onChange={() => setHidden(hidden.length ? [] : graph.communities.map(group => group.id))} /> Show all</label>
          {graph.communities.map(group => <label key={group.id} className="graph-community">
            <input type="checkbox" checked={!hidden.includes(group.id)}
              onChange={() => setHidden(ids => ids.includes(group.id) ? ids.filter(id => id !== group.id) : [...ids, group.id])} />
            <i style={{ backgroundColor: group.color }} /><span>{group.label}</span><small>{group.count}</small>
          </label>)}
        </section>
        {start && <section className="graph-path" aria-label="Highlighted path">
          <h2>Path</h2>
          <p role="status">{!end ? "Pick a second record." : path.length ? `${path.length - 1} connections` : "No path through the visible communities."}</p>
          <ol>{path.map(id => <li key={id}>{byId.get(id)?.label}</li>)}</ol>
          <button onClick={() => { setStart(""); setEnd(""); }}>Clear path</button>
        </section>}
        {current ? <article className="map-detail">
          <small>{kind(selected)}</small><h2>{current.label}</h2>
          <button onClick={() => { setStart(current.id); setEnd(""); }}>Trace path from here</button>
          {kind(selected) === "lesson" && <button onClick={() => openLesson(selected.slice(7))}>Open saved lesson</button>}
          {typeof record.url === "string" && /^https?:\/\//i.test(record.url) && <a href={record.url} target="_blank" rel="noreferrer">Open material ↗</a>}
          {detailKeys.map(key => record[key] != null && typeof record[key] !== "object" ? <p key={key}><b>{key.replaceAll("_", " ")}</b> {String(record[key])}</p> : null)}
          {kind(selected) === "lab" && <a href={`/api/v1/lab-runs/${encodeURIComponent(selected.slice(4))}`} target="_blank" rel="noreferrer">Open execution record and output ↗</a>}
          {neighbors.length > 0 && <details><summary>Connected records ({neighbors.length})</summary>{neighbors.map(node =>
            <button key={node.id} onClick={() => select(node.id)}>{node.label}</button>)}</details>}
        </article> : <p className="graph-hint">Select a node to see its record.</p>}
      </aside>
    </div>}
  </section>;
}
