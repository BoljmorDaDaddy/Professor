"use client";
import { PodLab } from "./PodLab";
import { courseWorkshops } from "./CourseWorkshops";
import videos from "../../content/study-videos.json";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const motionTokens = { duration: { fast: 0.18, normal: 0.35 } };

function Signal({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  return <motion.span aria-hidden="true" className="signal" initial={false}
    animate={{ opacity: active ? 1 : 0.24, scale: reduced ? 1 : active ? 1 : 0.78 }}
    transition={{ duration: reduced ? 0 : motionTokens.duration.normal }} />;
}

function ReplicationMap({copies}: {copies:boolean[]}) {
  const reduced = useReducedMotion();
  const sites = [[172,32],[356,32],[172,126],[356,126]];
  return <svg className="replication-map" viewBox="0 0 440 164" role="img" aria-label={copies.filter(Boolean).length + " of five servers hold the entry"}>
    {sites.map(([x,y],i) => <g key={i}>
      <path d={`M65 79 L${x} ${y}`} stroke={copies[i+1] ? "#68ccb5" : "#394457"} strokeWidth="2" strokeDasharray={copies[i+1] ? undefined : "4 5"}/>
      {copies[i+1] && <motion.circle r="4" fill="#b4ffe9" initial={reduced ? false : {cx:65,cy:79}} animate={{cx:x,cy:y}} transition={{duration:reduced ? 0 : motionTokens.duration.normal}} />}
      <rect x={x-26} y={y-12} width="52" height="24" rx="5" fill={copies[i+1] ? "#214e47" : "#242e3c"} stroke={copies[i+1] ? "#79dac2" : "#586477"}/>
      <text x={x} y={y+4} textAnchor="middle">F{i+1}</text>
      <text className="rack-label" x={x} y={y+28} textAnchor="middle">{copies[i+1] ? "copied" : "waiting"}</text>
    </g>)}
    <rect x="26" y="61" width="76" height="36" rx="8" fill="#3d315d" stroke="#bca6fa"/><text x="64" y="83" textAnchor="middle">Leader</text>
  </svg>;
}

function Quorum() {
  const [copies, setCopies] = useState([true, true, false, false, false]);
  const count = copies.filter(Boolean).length;
  return <>
    <h2>When can the leader commit?</h2>
    <p>One new entry, five voting servers. Choose which followers receive a copy before the leader checks for a majority.</p>
    <ReplicationMap copies={copies} /><div className="server-row">{copies.map((active, i) => <button key={i} disabled={i === 0} aria-pressed={active}
      onClick={() => setCopies(copies.map((copy, j) => j === i ? !copy : copy))}>
      <Signal active={active} /><strong>{i === 0 ? "Leader" : "Follower " + i}</strong><small>{active ? "Entry stored" : "Awaiting entry"}</small>
    </button>)}</div>
    <output className="model-readout"><b>{count} / 5 copies</b> {count >= 3 ? "Majority reached · ready to commit" : "Waiting for a majority"}</output>
    <p className="formula">Majority = floor(5 / 2) + 1 = 3. This snapshot assumes one leader and an entry from its current term.</p>
  </>;
}

function Timeshare() {
  const reduced = useReducedMotion();
  const [tick, setTick] = useState(0);
  const [quantum, setQuantum] = useState(2);
  const owner = (i: number) => Math.floor(i / quantum) % 2 ? "B" : "A";
  return <>
    <h2>How can two tasks share one CPU?</h2><p>Advance the clock. Both tasks stay ready, and each gets one turn before the other runs.</p>
    <label className="model-input">Time slice <b>{quantum} ticks</b><input aria-label="Time slice" type="range" min="1" max="4" value={quantum} onChange={e => {setQuantum(+e.target.value);setTick(0);}} /></label>
    <div className="clock-strip">{Array.from({length:12}, (_, i) => <motion.span initial={false} animate={{opacity:i < tick ? 1 : 0.55, y:reduced || i < tick ? 0 : 3}} transition={{duration:reduced ? 0 : motionTokens.duration.fast}} className={i < tick ? "filled task-" + owner(i) : ""} key={i}>{i < tick ? owner(i) : "·"}</motion.span>)}</div>
    <output className="model-readout">{tick} ticks elapsed · {tick === 12 ? "Trace complete" : `Task ${owner(tick)} runs next`}</output>
    <div className="model-actions"><button onClick={() => setTick(tick+1)} disabled={tick === 12}>Advance one tick →</button><button onClick={() => setTick(0)}>Reset</button></div>
    <p className="formula">Under round-robin scheduling, two equal turns give each task ½ of the CPU over a full cycle. Switching costs are omitted.</p>
  </>;
}

function ProcessView() {
  const [inside, setInside] = useState(true);
  return <>
    <h2>Can one process have two PIDs?</h2><p>Switch the observer. Follow the same worker across the host and its child PID namespace.</p>
    <div className="model-actions">{["Container view", "Host view"].map((label, i) => <button key={label} aria-pressed={inside === (i === 0)} onClick={() => setInside(i === 0)}>{label}</button>)}</div>
    <div className="process-list">{(!inside ? [["Host init",1],["Container init",5400],["Worker",5401]] : [["Container init",1],["Worker",2]]).map(([task,pid]) => <div key={task}><span><Signal active={task === "Worker"}/>{task}</span><b>PID {pid}</b></div>)}</div>
    <output className="model-readout">Worker · {inside ? "PID 2 in the child namespace" : "PID 5401 in the host namespace"}</output>
    <p className="formula">Illustrative PIDs. An ancestor namespace can see child processes; the child cannot see host-only processes.</p>
  </>;
}

function DnsCache() {
  const [ttl,setTtl] = useState(0);
  const [answer,setAnswer] = useState("The resolver cache starts empty.");
  function lookup() {
    setAnswer(ttl > 0 ? "Cache hit. The resolver reuses its saved answer." : "Cache miss. The resolver fetches and stores a fresh answer.");
    if (!ttl) setTtl(30);
  }
  return <><h2>When does a resolver ask again?</h2><p>Look up the same name twice, then let the cached answer expire.</p>
    <div className="process-list"><div><span>Resolver cache</span><b>{ttl ? "192.0.2.1" : "Empty"}</b></div>
    <div><span>Remaining TTL</span><b>{ttl} seconds</b></div></div>
    <div className="model-actions"><button onClick={lookup}>Look up example.test</button><button disabled={!ttl} onClick={() => {setTtl(Math.max(0,ttl-10));setAnswer(ttl <= 10 ? "Entry expired. Predict the next lookup." : "Ten seconds elapsed.");}}>Advance 10 seconds</button></div>
    <output className="model-readout">{answer}</output><p className="formula">Each fresh answer has a 30-second TTL in this example.</p></>;
}

const workshops = [
  ...courseWorkshops,
  { ids:["k8s-bin-packing"], Model:() => <PodLab packed/>, prediction:"With four CPUs free on A, can a six-CPU request be packed there?", choices:["Yes","No"], correct:1, feedback:"Scoring preferences apply only to feasible nodes.", source:"Kubernetes resource bin packing", url:"https://kubernetes.io/docs/concepts/scheduling-eviction/resource-bin-packing/" },
  { ids:["dns-resolution"], Model:DnsCache, prediction:"A cached answer has 10 seconds left. After 10 seconds, which lookup needs a fresh answer?", choices:["The next lookup", "Only the second lookup"], correct:0, feedback:"At zero TTL the entry expires. The next lookup refreshes it.", source:"Cloudflare · DNS records", url:"https://www.cloudflare.com/learning/dns/dns-records/" },
  { ids:["raft-consensus","distributed-quorums","raft-log-replication","distributed-replication"], Model:Quorum, prediction:"A five-server cluster stores a current-term entry on the leader and one follower. How many more copies does it need to commit?", choices:["One more", "Two more", "Three more"], correct:0, feedback:"A majority is three. Two servers already hold the entry, so one additional follower is enough.", source:"Raft paper · §5.3–5.4", url:"https://raft.github.io/raft.pdf" },
  { ids:["k8s-scheduling"], Model:PodLab, prediction:"A pod needs 5 CPUs and 1 GiB. Nodes A, B and C start with 2, 4 and 6 CPUs free. Which can take it?", choices:["Node A", "Node B", "Node C"], correct:2, feedback:"Only C meets the request. It has 6 - 5 = 1 CPU left after placement.", source:"Kubernetes · kube-scheduler", url:"https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/" },
  { ids:["linux-processes"], Model:Timeshare, prediction:"With two always-ready tasks and a slice of two ticks, which task runs on the third tick if A starts?", choices:["Task A", "Task B"], correct:1, feedback:"A takes ticks one and two. B starts its turn on tick three.", source:"OSTEP · Scheduling introduction", url:"https://pages.cs.wisc.edu/~remzi/OSTEP/cpu-sched.pdf" },
  { ids:["namespaces"], Model:ProcessView, prediction:"The host sees worker PID 5401. The child namespace sees PID 2. How many worker processes are represented?", choices:["One worker", "Two workers"], correct:0, feedback:"Both PIDs name the same worker. The observing PID namespace determines the visible number.", source:"Linux manual · pid_namespaces(7)", url:"https://man7.org/linux/man-pages/man7/pid_namespaces.7.html" },
];

export function workshopFor(concept?: string | null) {
  return workshops.find(entry => entry.ids.includes(concept ?? ""));
}

export function usesPodLab(concept: string) {
  return concept === "k8s-scheduling" || concept === "k8s-bin-packing";
}

export function VisualWorkshop({ workshop }: { workshop: typeof workshops[number] }) {
  const video = videos.find(item => item.concepts.includes(workshop.ids[0]));
  return <><div className={usesPodLab(workshop.ids[0]) ? "pod-experiment" : "experiment"}>{!usesPodLab(workshop.ids[0]) && <span className="experiment-label">Interactive model</span>}<workshop.Model />
    <a className="model-source" href={workshop.url} target="_blank" rel="noreferrer">{workshop.source} ↗</a></div>

    {video && <a className="watch-card" href="#lesson-videos"><span aria-hidden="true">▶</span><div><small>{video.publisher}</small><strong>{video.title} ↓</strong></div></a>}</>;
}

export function Prediction({workshop}: {workshop:typeof workshops[number]}) {
  const [answer,setAnswer] = useState<number | null>(null);
  return <div className="prediction"><h2>{workshop.prediction}</h2><div className="model-actions">{workshop.choices.map((choice,index) =>
    <button key={choice} aria-pressed={answer === index} onClick={() => setAnswer(index)}>{choice}</button>)}</div>
    {answer !== null && <output className="model-readout">{answer === workshop.correct ? "Correct. " + workshop.feedback : "Try again. Return to Explore to test your prediction."}</output>}
  </div>;
}
