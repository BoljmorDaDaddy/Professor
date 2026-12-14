import { compute } from "./compute";
import { SpatialScene, type Layer, Passage } from "./SceneView";
import { useId, useState, useEffect } from "react";
import { Activity, RotateCcw, MoveHorizontal, Play, Pause } from "lucide-react";

type Slider = { name: string; unit: string; low: number; high: number; initial: number; step?: number };
export type Simulation = {
  title: string; challenge: string; assumption: string; first: Slider; second: Slider;
  metric: string; unit: string; formula: string; program: (number | string)[]; source_id: string;
  mode?: "canvas"; layers?: Layer[]; view?: number[];
  scene?: "attention" | "timeshare";
};

function fmt(n: number) {
  if (!Number.isFinite(n)) return "Undefined";
  return String(Number(n.toPrecision(6)));
}

export const attentionExample: Simulation = {
  scene: "attention",
  title: "Attention weights", challenge: "How much attention goes to the first token as you change its score?",
  first: { name: "Score difference", unit: "", low: -6, high: 6, initial: 1.5 },
  second: { name: "Temperature", unit: "", low: 0.2, high: 3, initial: 1 },
  metric: "First token weight", unit: "%", formula: "100 / (1 + exp(-x / y))",
  program: [100,1,"x","neg","y","/","exp","+","/"],
  assumption: "Two-token softmax. The score difference is the first score minus the second. Higher temperatures move both weights toward 50%.",
  source_id: "https://arxiv.org/abs/1706.03762",
};

function Mechanism({scene, x, y, value}: {scene: Simulation["scene"]; x:number; y:number; value:number}) {
  if (scene === "attention") return <svg className="mechanism" viewBox="0 0 440 100" role="img"
    aria-label={`Attention split. Token A receives ${fmt(value)}%, token B receives ${fmt(100-value)}%`}>
    {[value,100-value].map((weight,i) => {
      const cy = 24 + i*52;
      const color = i ? "#b9a6ff" : "#78e6cb";
      return <g key={i}>
        <path d={`M105 50 C180 50 200 ${cy} 275 ${cy}`} stroke={color} fill="none" strokeWidth={weight*.33}/>
        <rect x="266" y={cy-19} width="168" height="38" rx="8" fill="#181c2a" stroke={color}/>
        <text x="279" y={cy+5}>Token {i ? "B" : "A"}</text>
        <text x="420" y={cy+5} textAnchor="end" style={{fill:color}}>{Number(weight.toFixed(2))}%</text>
      </g>;
    })}
    <rect x="7" y="30" width="105" height="40" rx="8" fill="#322b50" stroke="#8973d0"/>
    <text x="59" y="55" textAnchor="middle">Query</text>
  </svg>;
  if (scene === "timeshare") {
    const work = 104 * x / (x+y);
    return <svg className="mechanism" viewBox="0 0 440 84" role="img"
      aria-label={`Four turns. Each has ${fmt(x)} ms of work and ${fmt(y)} ms of switching.`}>
      <text x="12" y="16">CPU timeline</text>
      <text x="428" y="16" textAnchor="end" style={{fill:"#ffd386"}}>Switch · {fmt(y)} ms</text>
      {[0,1,2,3].map(i => <g transform={`translate(${12+i*104} 26)`} key={i}>
        <rect width={work} height="26" fill={i%2 ? "#b9a6ff" : "#78e6cb"}/>
        <rect x={work} width={104-work} height="26" fill="#ffd386"/>
        <text x={work/2} y="46" textAnchor="middle">{i%2 ? "B" : "A"}</text>
      </g>)}
    </svg>;
  }
  return null;
}

export function LiveExperiment({ model }: { model: Simulation }) {
  const id = useId();
  const [x, setX] = useState(model.first.initial);
  const [y, setY] = useState(model.second.initial);
  const [swap, setSwap] = useState(false);
  const [playFrom, setPlayFrom] = useState<number>();
  const playing = playFrom !== undefined;
  const [graph, setGraph] = useState(false);
  const axis = swap ? model.second : model.first;
  useEffect(() => {
    if (playFrom === undefined) return;
    const start = performance.now() - 6000 * playFrom;
    const timer = setInterval(() => {
      const t = Math.min((performance.now() - start) / 6000, 1);
      const delta = (axis.high - axis.low) * t;
      const number = axis.low + (axis.step ? Math.round(delta / axis.step) * axis.step : delta);
      (swap ? setY : setX)(number);
      if (t === 1) setPlayFrom(undefined);
    }, 33);
    return () => clearInterval(timer);
  }, [playFrom, axis, swap]);
  const fraction = ((swap ? y : x) - axis.low) / (axis.high - axis.low);
  const value = compute(model.program, x, y);
  const steps = axis.step ? Math.round((axis.high-axis.low)/axis.step) : 160;
  const resolution = Math.min(160, steps);
  const samples = Array.from({length: model.layers && !graph ? 0 : resolution+1}, (_, i) => {
    const a = axis.low + (axis.step ? Math.round(steps*i/resolution)*axis.step : (axis.high-axis.low)*i/resolution);
    return compute(model.program, swap ? x : a, swap ? a : y);
  });
  const finite = samples.concat(value).filter(Number.isFinite);
  const min = finite.length ? Math.min(...finite) : 0;
  const max = finite.length ? Math.max(...finite) : 1;
  const padding = (max - min || Math.abs(max) || 1) * 0.12;
  const percentage = model.unit === "%" && min >= 0 && max <= 100;
  const bottom = percentage ? 0 : min - padding;
  const span = percentage ? 100 : max - min + 2 * padding;
  const px = (t: number) => 68 + t * 536;
  const py = (n: number) => 181 - (n - bottom) / span * 159;
  const path = samples.map((n, i) => !Number.isFinite(n) ? "" :
    (i && Number.isFinite(samples[i - 1]) ? "L" : "M") + px(i / resolution) + " " + py(n)).join(" ");
  const math = model.formula.replaceAll("**", "^").replaceAll("*", "×");
  const substituted = math.replace(/\b[xy]\b/g, variable => {
    const n = variable === "x" ? x : y;
    return n < 0 ? "(" + fmt(n) + ")" : fmt(n);
  });

  return <section className="math-lab" aria-label="Live simulation">
    <header><span><Activity size={16}/>Live simulation</span>
      <button onClick={() => { setPlayFrom(undefined); setGraph(false); setX(model.first.initial); setY(model.second.initial); setSwap(false); }}><RotateCcw size={14}/>Reset</button>
    </header>
    <h2>{model.title}</h2>
    <p>{model.challenge}</p>
    <Mechanism scene={model.scene} x={x} y={y} value={value}/>
    {model.layers && !graph && <SpatialScene layers={model.layers} view={model.view} x={x} y={y} value={value}/>}
    <div className="plot">
      <div className="plot-title"><div><span>{model.metric}</span>
        <output aria-live="polite">{fmt(value)} <small>{Number.isFinite(value) && model.unit}</small></output></div>
        {model.layers && <div className="scene-tools">
          <button onClick={() => setPlayFrom(playing ? undefined : fraction >= 1 ? 0 : fraction)}>{playing ? <Pause size={13}/> : <Play size={13}/>}{playing ? "Pause" : "Play " + (swap ? "y" : "x")}</button>
          <button onClick={() => setGraph(!graph)}>{graph ? "Show scene" : "Show graph"}</button>
        </div>}
        <button title="Switch the horizontal axis" onClick={() => {setPlayFrom(undefined);setSwap(!swap);}}><MoveHorizontal size={14}/>{axis.name}</button>
      </div>
      {(!model.layers || graph) && <svg viewBox="0 0 640 214" role="img" aria-label={model.metric + " versus " + axis.name + ", current value " + fmt(value)}>
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#a891ff" stopOpacity=".36"/><stop offset="1" stopColor="#8c73ff" stopOpacity=".01"/>
        </linearGradient></defs>
        {[0,.25,.5,.75,1].map(f => <g key={f}>
          <path className="gridline" d={`M68 ${181 - f*159} H604 M${px(f)} 22 V181`}/>
          <text x="57" y={185 - f*159} textAnchor="end">{Number((bottom + span*f).toPrecision(4))}</text>
          <text x={px(f)} y="203" textAnchor="middle">{fmt(axis.low + f*(axis.high-axis.low))}</text>
        </g>)}
        {samples.every(Number.isFinite) && <path d={path + " L604 181 H68 Z"} fill={`url(#${id})`}/>}
        <path d={path} fill="none" stroke="#af9aff" strokeWidth="3.4" strokeLinejoin="round"/>
        {Number.isFinite(value) && <g>
          <path stroke="#66e8cb" strokeDasharray="4 4" fill="none" d={`M68 ${py(value)} H${px(fraction)} V181`}/>
          <circle cx={px(fraction)} cy={py(value)} r="13" fill="#64f0cd" opacity=".16"/>
          <circle cx={px(fraction)} cy={py(value)} r="6" fill="#66e8cb" stroke="#12202c" strokeWidth="2"/>
        </g>}
      </svg>}
    </div>
    <div className="slider-pair">{[model.first, model.second].map((control,i) => {
      const current = i ? y : x;
      const pct = 100 * (current-control.low)/(control.high-control.low);
      return <label key={i}><span><b>{i ? "y" : "x"}</b>{control.name}<strong>{fmt(current)} {control.unit}</strong></span>
        <input type="range" aria-label={control.name} min={control.low} max={control.high} step={control.step ?? "any"}
          value={current} onChange={e => {setPlayFrom(undefined); (i ? setY : setX)(e.target.valueAsNumber);}}
          style={{background: `linear-gradient(to right, var(--knob) ${pct}%, #343949 ${pct}%)`}}/>
        <small>{control.low}<span>{control.high}</span></small></label>;
    })}</div>
    <div className="live-equation"><span>f(x, y) = {math}</span>
      <strong>{substituted} ≈ {fmt(value)} {Number.isFinite(value) && model.unit}</strong></div>
    {!Number.isFinite(value) && <p role="alert">Outside the model’s valid range. Adjust either input.</p>}
    <p>{model.assumption}</p>
    <Passage source={model.source_id}/>
  </section>;
}
