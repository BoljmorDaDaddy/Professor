"use client";
import { useEffect, useId, useState } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Box, ChevronLeft, ChevronRight, Mail, Pause, Play, RotateCcw, Route, Server, UserRound } from "lucide-react";
import { compute } from "./compute";

type Program = (number | string)[];
export type Layer = {
  label: string; shape: "line"|"arrow"|"ring"|"dot"|"person"|"packet"|"server"|"box"|"polyline";
  programs: {x:Program; y:Program; size:Program; x2?:Program; y2?:Program};
  repeat: number;
};
export type Walkthrough = {
  mode: "process"; title: string; challenge: string; assumption: string; source_id: string;
  places: string[]; items: string[];
  routes: {name:string; steps:{action:string; positions:number[]}[]}[];
};
const colors = ["#b29aff","#63e1c4","#85c6ff","#ffbe72","#ec9dc8","#c2dc86","#ef8d8d","#9cb0ff","#70dce4","#f1df9b"];
const icons = {person: UserRound, server: Server, box: Box, packet: Mail};
const motionTokens = { duration: { normal: .35 }, easing: { smooth: [.22, 1, .36, 1] } } as const;

export function Passage({source}: {source:string}) {
  const external = source.startsWith("https://");
  return <a onClick={() => {
    if (external) return;
    const el = document.getElementById("source-" + source);
    if (el instanceof HTMLDetailsElement) el.open = true;
  }} href={external ? source : "#source-" + source} target={external ? "_blank" : undefined} rel="noreferrer">
    Source passage <ArrowUpRight size={13}/></a>;
}

export function SpatialScene({layers, view = [-4,-4,108,68], x, y, value}: {layers:Layer[]; view?:number[]; x:number; y:number; value:number}) {
  const [selected, select] = useState<number>();
  let invalid = false;
  const shapes = layers.map(({programs:p,repeat,shape,label}, index) => {
    const color = colors[index];
    const inside = (a:number,b:number) => a >= view[0] && a <= view[0]+view[2] && b >= view[1] && b <= view[1]+view[3];
    const points = Array.from({length:repeat}, (_,i) => {
      const run = (expr:Program) => compute(expr,x,y,value,i);
      const cx = run(p.x), cy = run(p.y), size = run(p.size);
      const x2 = p.x2 ? run(p.x2) : cx, y2 = p.y2 ? run(p.y2) : cy;
      if (!inside(cx,cy) || !inside(x2,y2) || !(size >= 0 && size <= 15)) invalid = true;
      return {cx,cy,size,x2,y2};
    });
    return <g key={index} data-layer={label} opacity={selected == null || selected === index ? 1 : .22}>
      <title>{label}</title>
      {shape === "polyline" ? <polyline points={points.map(({cx,cy})=>cx+","+cy).join(" ")}
        stroke={color} fill="none" strokeWidth={points[0].size} strokeLinejoin="round"/> :
      points.map(({cx,cy,size,x2,y2},i) => {
        if (!size) return null;
        if (shape === "line" || shape === "arrow") {
          const angle = 180 * Math.atan2(y2-cy,x2-cx)/Math.PI;
          const head = Math.min(4, 1.5+size, Math.hypot(x2-cx,y2-cy)/2);
          return <g key={i}>
            <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={color} strokeWidth={size} strokeLinecap="round"/>
            {shape === "arrow" && <path transform={`translate(${x2} ${y2}) rotate(${angle}) scale(${head})`}
              d="M0 0 L-1.6 -0.85 L-1.6 0.85 Z" fill={color}/>}
          </g>;
        }
        if (shape === "dot" || shape === "ring") return <circle key={i} cx={cx} cy={cy} r={size}
          stroke={color} strokeWidth={Math.min(size,.55)} fill={shape === "dot" ? color : "none"}/>;
        const Icon = icons[shape];
        return <Icon key={i} x={cx-size} y={cy-size} size={2*size} stroke={color} fill="#191d30" strokeWidth={1.7}/>;
      })}
    </g>;
  });
  if (invalid) return <p role="alert">The drawing is out of range at these settings. Adjust a slider or reset.</p>;
  return <div className="scene-board">
    <svg className="scene-canvas" role="img" aria-label={layers.map(l=>l.label).join(", ")} viewBox={view.join(" ")}>{shapes}</svg>
    <div className="scene-legend">{layers.map((layer,index) =>
      <button key={index} title="Highlight this layer" aria-pressed={selected===index}
        onClick={()=>select(index===selected ? undefined : index)}><i style={{backgroundColor:colors[index]}}/>{layer.label}</button>)}</div>
  </div>;
}

export function ProcessScene({model}: {model:Walkthrough}) {
  const [branch, choose] = useState(0);
  const [step, seek] = useState(0);
  const [playing, play] = useState(false);
  const [tracked, track] = useState<number>();
  const group = useId();
  const reduced = useReducedMotion();
  const {steps} = model.routes[branch];
  const end = steps.length-1;
  const frame = steps[step];
  useEffect(() => {
    if (!playing) return;
    if (step === end) { play(false); return; }
    const timer = setTimeout(() => seek(step+1), Math.max(2200, frame.action.length * 48));
    return () => clearTimeout(timer);
  }, [playing, step, end, frame]);
  function go(n:number) {play(false);seek(n);}
  return <section className="math-lab process-scene" aria-label="Interactive walkthrough">
    <header><span><Route size={16}/>Interactive walkthrough</span>
      <button onClick={()=>{choose(0);go(0);track(undefined);}}><RotateCcw size={14}/>Reset</button></header>
    <h2>{model.title}</h2><p>{model.challenge}</p>
    <div className="scene-routes">{model.routes.map((route,i)=>
      <button key={i} aria-pressed={branch===i} onClick={()=>{choose(i);go(0);}}>{route.name}</button>)}</div>
    <LayoutGroup id={group}>
      <div className="scene-board">
        <div className="scene-places" data-count={model.places.length}>
          {model.places.map((place,p)=>{
            const present = frame.positions.includes(p+1);
            return <section key={p} aria-label={place} className={present ? "occupied" : ""}>
              <h3><span>{p+1}</span>{place}</h3>
              <div>{model.items.map((item,i) => {
                if (frame.positions[i] !== p+1) return null;
                return <motion.button key={i} className="scene-item" initial={false} layoutId={reduced ? undefined : "item-"+i}
                  transition={{duration:motionTokens.duration.normal, ease:motionTokens.easing.smooth}}
                  aria-pressed={tracked===i} style={{color:colors[i]}} onClick={()=>track(tracked===i ? undefined : i)}>
                  <Box size={15}/>{item}</motion.button>;
              })}</div>
            </section>;
          })}
        </div>
        <div className="scene-transport">
          <button disabled={!step} aria-label="Previous step" onClick={()=>go(step-1)}><ChevronLeft size={18}/></button>
          <button aria-label={playing ? "Pause walkthrough" : "Play walkthrough"} onClick={()=>{
            if (step===end) seek(0);
            play(!playing);
          }}>{playing ? <Pause size={16}/> : <Play size={16}/>}</button>
          <button disabled={step===end} aria-label="Next step" onClick={()=>go(step+1)}><ChevronRight size={18}/></button>
          <input type="range" aria-label="Walkthrough step" min={1} max={steps.length} value={step+1}
            onChange={e=>go(e.currentTarget.valueAsNumber-1)}/>
          <span>{step+1} / {steps.length}</span>
        </div>
        <p aria-live="polite">{frame.action}</p>
        {tracked !== undefined && <p className="scene-follow" style={{color:colors[tracked]}}>
          {model.items[tracked]} · {steps.slice(0,step+1).map(s=>s.positions[tracked]).filter((n,i,a)=>n!==a[i-1]).map(n=>model.places[n-1]).join(" → ")}
        </p>}
      </div>
    </LayoutGroup>
    <p>{model.assumption}</p>
    <Passage source={model.source_id}/>
  </section>;
}
