"use client";
import { useId, useState } from "react";
import { Box, CircleDashed, Cpu, MemoryStick, RotateCcw, Server } from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";

const capacity = [
  { name: "A", cpu: 2, memory: 8 },
  { name: "B", cpu: 4, memory: 4 },
  { name: "C", cpu: 6, memory: 6 },
];
const defaults = { cpu: 1, memory: 1, count: 6 };
const controls = [
  { key: "cpu", label: "CPU per pod", unit: "CPU", min: .25, max: 6, step: .25, Icon: Cpu },
  { key: "memory", label: "Memory per pod", unit: "GiB", min: .25, max: 8, step: .25, Icon: MemoryStick },
  { key: "count", label: "Replicas", unit: "pods", min: 1, max: 9, step: 1, Icon: Box },
] as const;
const motionTokens = { duration: { normal: .35 }, easing: { smooth: [.22, 1, .36, 1] } } as const;

// Replay placement from empty nodes. Keep the pre-bind snapshot for every decision.
function schedule({cpu, memory, count}: typeof defaults, pack: boolean) {
  const nodes = capacity.map(node => ({ ...node, pods: [] as number[] }));
  const pending: number[] = [];
  const decisions = Array.from({length: count}, (_, index) => {
    const before = nodes.map(({ name, cpu, memory }) => ({name, cpu, memory}));
    const eligible = nodes.filter(node => node.cpu >= cpu && node.memory >= memory);
    if (!pack) eligible.sort((a,b) => a.pods.length - b.pods.length);
    const target = eligible[0];
    if (target) {
      target.pods.push(index + 1);
      target.cpu -= cpu;
      target.memory -= memory;
    } else pending.push(index + 1);
    return { before, selected: target?.name };
  });
  return {nodes, pending, decisions};
}

export function PodLab({packed = false}: {packed?: boolean}) {
  const [request, setRequest] = useState(defaults);
  const [pack, setPack] = useState(packed);
  const [focus, setFocus] = useState<number>();
  const group = useId();
  const reduced = useReducedMotion();
  const {nodes, pending, decisions} = schedule(request, pack);
  const inspect = focus ?? pending[0] ?? request.count;
  const {before, selected} = decisions[inspect - 1];
  const chosen = before.find(node => node.name === selected);

  function pod(id: number) {
    const location = decisions[id-1].selected;
    return <motion.button key={id} layoutId={reduced ? undefined : "pod-" + id}
      initial={false} transition={{duration: motionTokens.duration.normal, ease: motionTokens.easing.smooth}}
      className="pod-tile" data-pod={id} data-color={(id-1)%6} aria-pressed={id === inspect}
      aria-label={"Pod " + id + (location ? " on Node " + location : " pending")}
      onClick={() => setFocus(focus === id ? undefined : id)}>
      <Box size={17} strokeWidth={1.8}/><span>{id}</span>
    </motion.button>;
  }

  return <section className="pod-lab" aria-label="Pod placement simulator">
    <header>
      <strong><Server size={16}/>Cluster preview</strong>
      <div className="pod-policy">{["Spread","Pack"].map((name,i) =>
        <button key={name} aria-pressed={pack === !!i} onClick={() => setPack(!!i)}>{name}</button>)}</div>
      <button className="pod-reset" onClick={() => {setRequest(defaults); setPack(packed); setFocus(undefined);}}>
        <RotateCcw size={14}/>Reset</button>
    </header>
    <div className="pod-controls">{controls.map(({key, label, unit, min, max, step, Icon}) =>
      <label key={key}>
        <span><Icon size={15}/>{label}</span>
        <b>{request[key]} <small>{key === "count" && request.count === 1 ? "pod" : unit}</small></b>
        <input type="range" min={min} max={max} step={step} value={request[key]} aria-label={label}
          aria-valuetext={request[key] + " " + unit} onChange={e => {
            const value = e.currentTarget.valueAsNumber;
            setRequest({...request, [key]:value});
            if (key === "count" && focus && focus > value) setFocus(undefined);
          }}/>
      </label>)}</div>
    <LayoutGroup id={group}>
      <div className="cluster-floor">
        <div className="node-bank">
          {nodes.map((node,i) => <section key={node.name} className="worker-node" aria-label={"Node " + node.name}>
            <h3><Server size={16}/>Node {node.name}<small>{node.pods.length} {node.pods.length === 1 ? "pod" : "pods"}</small></h3>
            <div className="pod-slots">{node.pods.length ? node.pods.map(pod) : <span>Empty</span>}</div>
            {(["cpu","memory"] as const).map(key => {
              const total = capacity[i][key];
              const free = node[key];
              return <div key={key} className={"node-meter " + key}>
                <div><b>{key === "cpu" ? "CPU" : "GiB"}</b><span>{free} / {total} free</span></div>
                <div className="node-track"><i style={{transform:"scaleX(" + (1 - free / total) + ")"}}/></div>
              </div>;
            })}
          </section>)}
        </div>
        <div className="pod-queue" data-blocked={!!pending.length}>
          <strong><CircleDashed size={15}/>{pending.length} pending</strong>
          {pending.map(pod)}
          <span aria-live="polite">{request.count - pending.length} of {request.count} placed</span>
        </div>
      </div>
    </LayoutGroup>
    <div className="pod-trace">
      <strong>Pod {inspect} {chosen ? "→ Node " + chosen.name : "is waiting"}</strong>
      {chosen ? <p>After placement, {chosen.cpu} − {request.cpu} = {chosen.cpu - request.cpu} CPU and {chosen.memory} − {request.memory} = {chosen.memory - request.memory} GiB remain.</p> :
        <p>No single node has both resources. Shortfalls for this pod</p>}
      {!chosen && <div className="pod-gaps">{before.map(n =>
        <span key={n.name}>{n.name} needs {[n.cpu < request.cpu && (request.cpu - n.cpu) + " CPU",
          n.memory < request.memory && (request.memory - n.memory) + " GiB"].filter(Boolean).join(" + ")}</span>)}</div>}
      <small>Click a pod to follow it. {pack ? "Pack takes the first node that fits, from A to C." : "Spread prefers the fewest pods among nodes that fit. Ties go in alphabetical order."}</small>
    </div>
    <details><summary>How this simulation works</summary>
      <p>Each change replays placement from empty nodes, in pod number order. Each pod needs its full CPU and memory request on one node. The meters show reserved resources. These example policies omit other scheduler rules.</p>
      <p>The moving tiles compare two plans. In a real cluster a bound pod stays on its node for its lifetime. A replacement may land elsewhere.</p>
      <a href="https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/#how-pods-with-resource-requests-are-scheduled" target="_blank" rel="noreferrer">Resource requests ↗</a>
      <a href="https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/" target="_blank" rel="noreferrer">Pod lifecycle ↗</a>
    </details>
  </section>;
}
