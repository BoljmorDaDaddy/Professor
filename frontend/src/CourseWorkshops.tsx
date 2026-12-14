import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";

type Values = Record<string, number>;
type Control = { key: string; label: string; options: string[] } | { key: string; label: string; min?: number; max: number; unit: string };
type Action = { label: string; apply: (s: Values) => Values };
type Row = [label: string, value: string, fraction?: number];
type Experiment = {
  id: string; title: string; setup: string; initial: Values; controls: Control[]; actions?: Action[];
  observe: (s: Values) => {rows: Row[]; outcome: string};
  rule: string; source: string; url: string; prediction: string; choices: string[]; correct: number; feedback: string;
};
const docker = "https://docs.docker.com/";
const kube = "https://kubernetes.io/docs/concepts/";
const scenarios: Experiment[] = [
  {
    id:"syscalls", title:"How much does one read return?", setup:"A regular file contains eight bytes. Request a read at the current offset, then read again.", initial:{size:3, offset:0, last:0}, controls:[{key:"size",label:"Requested bytes",max:8,unit:"bytes"}],
    actions:[{label:"Read once",apply:s => {const last=Math.min(s.size,8-s.offset);return {...s,last,offset:s.offset+last};}}],
    observe:s=>({rows:[["File","ABCDEFGH"],["Next byte",s.offset===8?"End of file":"ABCDEFGH"[s.offset]],["Offset",s.offset+" / 8",s.offset/8]],outcome:`Last read returned ${s.last} bytes. ${8-s.offset} remain.`}),
    rule:"For this successful regular-file read, returned bytes advance the offset. A read at EOF returns zero.",source:"Linux manual · read(2)",url:"https://man7.org/linux/man-pages/man2/read.2.html",
    prediction:"Two bytes remain. You ask for five. How far does the offset advance?",choices:["Two bytes","Five bytes"],correct:0,feedback:"Only the two remaining bytes are returned."
  },
  {
    id:"cgroups",title:"When does a busy container get throttled?",setup:"One runnable task wants an entire CPU. Change its quota for a single 100 ms scheduling period.",initial:{quota:5},controls:[{key:"quota",label:"CPU budget in 10 ms units",min:1,max:10,unit:"units"}],
    observe:s=>({rows:[["Period","100 ms",1],["Runnable execution",s.quota*10+" ms",s.quota/10],["Throttled time",100-s.quota*10+" ms",1-s.quota/10]],outcome:`Average CPU allowance = ${s.quota*10}/100 = ${s.quota/10} CPU.`}),
    rule:"This idealized period has constant demand and no contention.",source:"Docker · CPU constraints",url:docker+"engine/containers/resource_constraints/",
    prediction:"At a 30 ms budget per 100 ms, how much CPU time can this task consume per period?",choices:["30 ms","70 ms","100 ms"],correct:0,feedback:"The quota is a ceiling of 30 ms per period."
  },
  {
    id:"capabilities",title:"Which permission changes the decision?",setup:"An ordinary app process asks to give its own file to a different user. Change the permission available to the process.",initial:{cap:0},controls:[{key:"cap",label:"Effective CAP_CHOWN",options:["Absent","Present"]}],
    observe:s=>({rows:[["Caller","App user"],["Request","Change file owner"],["Kernel check",s.cap?"Capability present":"Capability absent"]],outcome:s.cap?"Ownership change permitted in this example.":"Ownership change denied."}),
    rule:"This model isolates the ownership check on a writable filesystem in the same user namespace. Other access controls can also apply.",source:"Linux manual · CAP_CHOWN",url:"https://man7.org/linux/man-pages/man7/capabilities.7.html",
    prediction:"Does granting this one capability also grant all root permissions?",choices:["Yes","No"],correct:1,feedback:"A capability covers a particular set of privileged operations."
  },
  {
    id:"container-images",title:"Which layer supplies the file?",setup:"The base image ships a blue theme. Add an image override and then change the running container’s copy.",initial:{image:0,edit:0},controls:[{key:"image",label:"Upper image layer",options:["No theme file","Gold theme"]},{key:"edit",label:"Container layer",options:["No edit","Mint theme"]}],
    observe:s=>({rows:[["Container layer",s.edit?"Mint":"No override"],["Upper image layer",s.image?"Gold":"No override"],["Base image","Blue"]],outcome:"App reads the "+(s.edit?"mint":s.image?"gold":"blue")+" theme."}),
    rule:"For this file lookup, the highest layer containing the path wins. Editing a container leaves the base image reusable.",source:"Docker · Storage drivers",url:docker+"engine/storage/drivers/",
    prediction:"The container edits a file. What does a fresh sibling from the same image see?",choices:["The container’s edit","The image version"],correct:1,feedback:"The edit lives in the first container’s writable layer."
  },
  {
    id:"containers",title:"What do sibling containers share?",setup:"Start two containers from the same image. Edit the greeting inside either one and compare their views.",initial:{a:0,b:0},controls:[{key:"a",label:"Container A greeting",options:["Image default","Custom A"]},{key:"b",label:"Container B greeting",options:["Image default","Custom B"]}],
    observe:s=>({rows:[["Read-only image","Hello"],["Container A",s.a?"Hello from A":"Hello"],["Container B",s.b?"Hello from B":"Hello"]],outcome:"Two independent writable layers use the same image and host kernel."}),
    rule:"These containers have no shared volume. Each reads its own edit before the underlying image file.",source:"Docker · Container writable layers",url:docker+"engine/storage/drivers/",
    prediction:"If only container B edits its greeting, does A see that edit?",choices:["Yes","No"],correct:1,feedback:"Their writable layers are separate."
  },
  {
    id:"dockerfiles",title:"Which build steps run again?",setup:"A previous image is cached. Change one input in this single-stage build and inspect the cache decisions.",initial:{change:0},controls:[{key:"change",label:"Changed input",options:["Nothing","Dependency list","Application code"]}],
    observe:s=>{const first=[4,1,3][s.change]; const steps=["Base image","Copy dependency list","Install dependencies","Copy application"];return {rows:steps.map((name,i)=>[name,i<first?"Cache hit":"Rebuild"]),outcome:`${first} cached steps · ${4-first} rebuilt steps`};},
    rule:"With an unchanged base and no alternative matching cache entries, a changed COPY input invalidates that step and its descendants.",source:"Docker · Build cache invalidation",url:docker+"build/cache/invalidation/",
    prediction:"Only application code changes in this build. Do dependencies reinstall?",choices:["Yes","No"],correct:1,feedback:"The application is copied after the dependency installation step."
  },
  {
    id:"container-networking",title:"Can the frontend reach the API by name?",setup:"The frontend stays on user-defined bridge blue. Move the API between two separate bridges. Both services are listening, with no published ports or custom routes.",initial:{network:1},controls:[{key:"network",label:"API network",options:["Blue bridge","Green bridge"]}],
    observe:s=>({rows:[["Frontend","Blue bridge"],["API",s.network?"Green bridge":"Blue bridge"],["Shared bridge",s.network?"None":"Blue"]],outcome:s.network?"No shared bridge path to the API by container name.":"The frontend can resolve the API name and connect on the blue bridge."}),
    rule:"User-defined bridges provide name resolution between attached containers and isolate separate bridge networks by default.",source:"Docker · Bridge networking",url:docker+"engine/network/drivers/bridge/",
    prediction:"Both containers run on the same host. Is that alone enough for this name lookup?",choices:["Yes","No"],correct:1,feedback:"In this example they must share a user-defined bridge."
  },
  {
    id:"container-storage",title:"What survives a container replacement?",setup:"Choose where to save a note, write it, then replace the container. Each replacement reattaches the same named volume.",initial:{target:0,local:0,volume:0,generation:1},controls:[{key:"target",label:"Write destination",options:["Container layer","Named volume"]}],
    actions:[{label:"Write note",apply:s=>({...s,[s.target?"volume":"local"]:1})},{label:"Replace container",apply:s=>({...s,local:0,generation:s.generation+1})}],
    observe:s=>({rows:[["Container generation",String(s.generation)],["Writable layer",s.local?"Note present":"Empty"],["Named volume",s.volume?"Note present":"Empty"]],outcome:`The current container can read ${s.local+s.volume} saved note location(s).`}),
    rule:"Removing the old container removes its writable layer. The named volume has a separate lifetime.",source:"Docker · Volumes",url:docker+"engine/storage/volumes/",
    prediction:"You wrote only to the volume and replaced the container. Where is the note?",choices:["Gone","On the reattached volume"],correct:1,feedback:"The replacement sees the note through the same volume."
  },
  {
    id:"container-security",title:"Where can this service write?",setup:"Run the app with a writable temporary mount. Change the root filesystem policy and select a destination.",initial:{readonly:1,target:0},controls:[{key:"readonly",label:"Root filesystem",options:["Writable","Read-only"]},{key:"target",label:"Write destination",options:["App directory","Temporary mount"]}],
    observe:s=>({rows:[["Root mount",s.readonly?"Read-only":"Writable"],["Temporary mount","Writable"],["Selected path",s.target?"/tmp/result":"/app/result"]],outcome:s.readonly&&!s.target?"Write rejected by the read-only mount.":"Write allowed by this mount policy."}),
    rule:"Assume ordinary file permissions allow the write. Mount permissions determine the outcome here.",source:"Docker · Read-only container filesystem",url:docker+"reference/cli/docker/container/run/#read-only",
    prediction:"Can an app with a read-only root write to a separately mounted writable temporary directory?",choices:["Yes","No"],correct:0,feedback:"The temporary directory uses its own writable mount."
  },
  {
    id:"k8s-api",title:"Does applying a spec instantly create running Pods?",setup:"Edit a Deployment draft. Apply it to the API, then compare the saved target with the observed replica count.",initial:{draft:4,spec:2},controls:[{key:"draft",label:"Draft replicas",max:6,unit:"Pods"}],
    actions:[{label:"Apply draft",apply:s=>({...s,spec:s.draft})}],
    observe:s=>({rows:[["Local draft",String(s.draft),s.draft/6],["Stored spec",String(s.spec),s.spec/6],["Observed replicas","2",2/6]],outcome:`The API records a target of ${s.spec}. The last observation still shows 2.`}),
    rule:"This snapshot stops before controllers act. Editing a draft, saving intent and observing cluster state are separate events.",source:"Kubernetes · Object spec and status",url:kube+"overview/working-with-objects/",
    prediction:"After applying a target of five, must status already report five ready replicas?",choices:["Yes","No"],correct:1,feedback:"Status records observations and can lag the desired state."
  },
  {
    id:"k8s-controllers",title:"Can the controller close the gap?",setup:"Change the desired replica count or remove a Pod. Advance this simplified controller one adjustment at a time.",initial:{wanted:3,actual:2},controls:[{key:"wanted",label:"Desired replicas",max:6,unit:"Pods"}],
    actions:[{label:"Remove one Pod",apply:s=>({...s,actual:Math.max(0,s.actual-1)})},{label:"Reconcile one step",apply:s=>({...s,actual:s.actual+Math.sign(s.wanted-s.actual)})}],
    observe:s=>({rows:[["Desired",String(s.wanted),s.wanted/6],["Observed",String(s.actual),s.actual/6]],outcome:s.wanted===s.actual?"Target reached. No replica adjustment needed.":`Gap = ${s.wanted} − ${s.actual} = ${s.wanted-s.actual}. Next step will ${s.wanted>s.actual?"add":"remove"} a Pod.`}),
    rule:"A real control loop can batch changes and observes them asynchronously. This model makes each adjustment visible.",source:"Kubernetes · Controllers",url:kube+"architecture/controller/",
    prediction:"Desired is two and observed is four. Which direction should the controller move?",choices:["Add Pods","Remove Pods"],correct:1,feedback:"Removing replicas moves observed state toward the target."
  },
  {
    id:"k8s-kubelet",title:"Which probe changes what happens next?",setup:"An assigned Pod has one container, restartPolicy Always, and a failure threshold of one. Choose a probe, then deliver a failed check.",initial:{probe:0,restarts:0,ready:1},controls:[{key:"probe",label:"Probe type",options:["Readiness","Liveness"]}],
    actions:[{label:"Fail selected probe",apply:s=>({...s,ready:0,restarts:s.restarts+s.probe})},{label:"Pass readiness probe",apply:s=>({...s,ready:1})}],
    observe:s=>({rows:[["Node agent","Kubelet"],["Container restarts",String(s.restarts)],["Ready condition",s.ready?"Ready":"Not ready"]],outcome:s.ready?"The Pod is ready for normal Service traffic.":"The Pod is unavailable for normal Service traffic."}),
    rule:"A readiness failure affects traffic eligibility. A liveness failure at threshold causes a restart here. Startup delays and backoff are omitted.",source:"Kubernetes · Container probes",url:kube+"configuration/liveness-readiness-startup-probes/",
    prediction:"A readiness probe fails while liveness still passes. Does readiness alone restart the container?",choices:["Yes","No"],correct:1,feedback:"Readiness controls eligibility for traffic."
  },
  {
    id:"k8s-namespaces",title:"Can two Services have the same name?",setup:"A Service named api exists in dev. Choose the namespace for a new Service with the same name, then submit the request.",initial:{ns:0,prod:0,last:0},controls:[{key:"ns",label:"Target namespace",options:["dev","prod"]}],
    actions:[{label:"Create Service",apply:s=>({...s,prod:s.ns?1:s.prod,last:s.ns&&!s.prod?1:2})}],
    observe:s=>({rows:[["dev / api","Exists"],["prod / api",s.prod?"Exists":"Absent"]],outcome:["Ready to create api.", "Created prod / api.", "Already exists in that namespace."][s.last]}),
    rule:"Names for Services must be unique within each namespace. Namespace scope alone does not enforce network isolation.",source:"Kubernetes · Namespaces",url:kube+"overview/working-with-objects/namespaces/",
    prediction:"Can dev/api and prod/api coexist as Services?",choices:["Yes","No"],correct:0,feedback:"Their namespaces are different."
  },
];

function Workbench({experiment}: {experiment:Experiment}) {
  const [state,setState] = useState<Values>(experiment.initial);
  const reduced = useReducedMotion();
  const {rows,outcome}=experiment.observe(state);
  return <><h2>{experiment.title}</h2><p>{experiment.setup}</p>
    {experiment.controls.map(control=><div key={control.key} className="bench-control">
      {"options" in control ? <fieldset><legend>{control.label}</legend><div className="model-actions">{control.options.map((label,index)=><button key={label} aria-pressed={state[control.key]===index} onClick={()=>setState(s=>({...s,[control.key]:index}))}>{label}</button>)}</div></fieldset> :
      <label className="model-input">{control.label}<b>{state[control.key]} {control.unit}</b><input aria-label={control.label} type="range" min={control.min ?? 0} max={control.max} value={state[control.key]} onChange={e=>setState({...state,[control.key]:Number(e.target.value)})}/></label>}
    </div>)}
    {experiment.actions && <div className="model-actions">{experiment.actions.map(action=><button key={action.label} onClick={()=>setState(action.apply)}>{action.label}</button>)}</div>}
    <div className="bench-observations">{rows.map(([label,value,fraction])=><div key={label}><small>{label}</small><motion.strong key={value} initial={{opacity:reduced?1:0.55}} animate={{opacity:1}}>{value}</motion.strong>
      {fraction!==undefined && <span className="bench-track"><motion.i initial={false} animate={{scaleX:fraction}} transition={{duration:reduced?0:0.25}}/></span>}</div>)}</div>
    <output className="model-readout">{outcome}</output><p className="formula">{experiment.rule}</p>
    <button className="bench-reset" onClick={()=>setState(experiment.initial)}>Reset experiment</button>
  </>;
}

export const courseWorkshops = scenarios.map(experiment => ({
  ids:[experiment.id], Model:()=><Workbench experiment={experiment}/>, prediction:experiment.prediction,
  choices:experiment.choices, correct:experiment.correct, feedback:experiment.feedback, source:experiment.source, url:experiment.url,
}));
