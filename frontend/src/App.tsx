import { Boxes, ArrowUp, BookOpen, ChartNoAxesCombined, ChevronRight, CirclePlay, ClipboardCheck, FlaskConical, GraduationCap, History, Library, Menu, MessagesSquare, Network, PanelRight, PencilLine, Plus, Search, Sparkles, Users, X, Zap } from "lucide-react";
import { attentionExample, LiveExperiment } from "./LiveExperiment";
import { LessonActivities } from "./LessonActivities";
import { VideoPlayer } from "./VideoPlayer";
import { LearningMap } from "./LearningMap";
import videos from "../../content/study-videos.json";
import { FacultySettings } from "./FacultySettings";
import { TeachingTeam } from "./TeachingTeam";
import { Prediction, VisualWorkshop, workshopFor, usesPodLab } from "./VisualWorkshop";
import { FormEvent, useEffect, useRef, useState } from "react";
import { StudyNotes } from "./StudyNotes";
import { Curriculum } from "./Curriculum";
import { ExamWorkspace } from "./ExamWorkspace";
import { LabWorkspace } from "./LabWorkspace";
import { MermaidDiagram } from "./MermaidDiagram";
import { ProgressDashboard } from "./ProgressDashboard";
import { takeSseEvents } from "./stream";
import type { Lecture, Lesson, Source, TutorEvent, TutorResult, Visual } from "./types";

const icons = { lesson: BookOpen, curriculum: Library, exam: ClipboardCheck, lab: FlaskConical, progress: ChartNoAxesCombined, graphify: Network };
const suggestions = [
  "Why do containers exist?",
  "How does namespace isolation work inside the Linux kernel?",
  "How does the operating system virtualize the CPU?",
];

type SavedLesson = { id: string; title: string; question: string; subject_id?: string };

const podTopic = {id: "k8s-scheduling", title: "Kubernetes scheduling"};
const nativeApp = (window as Window & {chrome?: {webview?: {postMessage: (value:string)=>void}}}).chrome?.webview;

export default function App() {
  const [openPods] = useState(() => {
    const query = new URLSearchParams(location.search);
    return query.get("panel") === "pods" || (query.has("desktop") && !query.has("panel") &&
      (!localStorage.getItem("professorai.podLabSeen") || localStorage.getItem("professorai.desktopView") === "pods"));
  });
  const [demo, setDemo] = useState(() => new URLSearchParams(location.search).get("panel") === "math");
  const [question, setQuestion] = useState(openPods ? "Why does my pod stay pending when the cluster has enough memory?" : demo ? "Teach me how softmax weights change with temperature." : suggestions[1]);
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState<TutorEvent[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [visual, setVisual] = useState<Visual | null>(null);
  const [result, setResult] = useState<TutorResult | null>(null);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("Checking API…");
  const [workspace, setWorkspace] = useState<"lesson" | "curriculum" | "exam" | "lab" | "progress" | "graphify">(() => new URLSearchParams(location.search).get("panel") === "graphify" ? "graphify" : "lesson");
  const [evidenceVersion, setEvidenceVersion] = useState(0);
  const [workspaceConcept, setWorkspaceConcept] = useState(openPods ? podTopic.id : demo ? "" : "namespaces");
  const [subjectId, setSubjectId] = useState(openPods ? "kubernetes" : "containers");
  const [subjects, setSubjects] = useState<{ id: string; title: string }[]>([]);

  const [history, setHistory] = useState<SavedLesson[]>([]);
  const [activeId, setActiveId] = useState("");
  const [inspecting, setInspecting] = useState(() => new URLSearchParams(location.search).get("panel") === "agents" || window.innerWidth >= 1100);
  const [filter, setFilter] = useState("");
  const [topics, setTopics] = useState<{id: string; title: string}[]>([]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState(openPods ? podTopic.title : demo ? "Self-attention" : "");
  const courseName = subjects.find(subject => subject.id === subjectId)?.title ?? "Course";
  useEffect(() => {
    const abort = new AbortController();
    setTopics([]);
    fetch(`/api/v1/subjects/${subjectId}/graph`, { signal: abort.signal })
      .then(response => response.json())
      .then(graph => { if (!abort.signal.aborted) setTopics(graph.nodes ?? []); })
      .catch(() => {});
    return () => abort.abort();
  }, [subjectId]);

  function chooseTopic(topic: {id: string; title: string}) {
    ++navigation.current;
    setLectureReply(null);
    setOutlineOpen(false);
    setWorkspace("lesson");
    if (topic.id && workshopFor(topic.id)) {
      fetch(`/api/v1/workshops/${encodeURIComponent(topic.id)}/visit`, {method:"POST"})
        .then(r=>{ if(!r.ok) throw new Error(); }).catch(()=>setError("Workshop opened, but the visit could not be saved."));
    }
    setDemo(false);
    setSelectedTopic(topic.title);
    setStage(0);
    setWorkspaceConcept(topic.id);
    setLesson(null);
    setSources([]);
    setVisual(null);
    setResult(null);
    setEvents([]);
    setActiveId("");
    setError("");
    setQuestion(`Teach me about ${topic.title}.`);
    readerPanel.current?.scrollTo(0, 0);
  }

  useEffect(() => {
    const title = workspace === "lesson" ? lesson?.title || selectedTopic || "New lesson" : workspace;
    document.title = "ProfessorAI · " + title;
  }, [workspace, lesson, selectedTopic]);

  useEffect(() => {
    if (!new URLSearchParams(location.search).has("desktop")) return;
    if (openPods) localStorage.setItem("professorai.podLabSeen", "yes");
    localStorage.setItem("professorai.desktopView", selectedTopic === podTopic.title ? "pods" : "lesson");
  }, [selectedTopic, openPods]);

  const topicIndex = topics.findIndex(topic => topic.id === workspaceConcept);
  const nextTopic = topicIndex >= 0 ? topics[topicIndex + 1] : undefined;
  const [lectureReply, setLectureReply] = useState<{lectures:Lecture[]; unavailable:string[]} | null>(null);
  const [noteVersion, setNoteVersion] = useState(0);
  const [savingLecture, setSavingLecture] = useState("");
  const [savedLectures, setSavedLectures] = useState<string[]>([]);
  async function saveLecture(item: Lecture) {
    if (!activeId || savingLecture) return;
    const key = activeId + item.url;
    setSavingLecture(key);
    try {
      const response = await fetch(`/api/v1/lessons/${activeId}/notes`, {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({title: item.title, body: [item.publisher, item.url, ...item.notes, item.basis + " · " + item.evidence_url].join("\n")}),
      });
      if (!response.ok) throw new Error();
      setSavedLectures(current => [...current, key]);
      setNoteVersion(current => current + 1);
    } catch { setError("Could not save the lecture to your lesson notes."); }
    finally { setSavingLecture(""); }
  }
  const concept = result?.decision?.concept ?? (selectedTopic ? workspaceConcept : "");
  const lectureCards = lectureReply?.lectures ?? (result?.lectures?.length ? result.lectures : undefined) ?? videos.filter(item => item.concepts.includes(concept));
  const [requested, setRequested] = useState("");
  const [stage, setStage] = useState(0);
  const researchTopic = result?.decision?.research_topic ?? "";
  const isPlacement = concept.startsWith("open-") && /\b(kubernetes|k8s)\b/i.test(researchTopic)
    && /schedul|bin.pack|pod placement|resource requests/i.test(researchTopic);
  const workshop = workshopFor(isPlacement ? podTopic.id : concept);
  const hasPodLab = usesPodLab(concept) || isPlacement;
  const latestCall = [...events].reverse().find(event => ["agent.started", "agent.completed", "agent.failed", "research.started", "lecture.search", "run.failed", "run.completed"].includes(event.type));
  const working = latestCall?.type === "agent.started" || latestCall?.type === "research.started";
  const stages = ["Explore", "Understand", "Practice"];
  function goToStage(index: number) {
    setStage(index);
    if (activeId) localStorage.setItem("professorai.stage." + activeId, String(index));
    readerPanel.current?.scrollTo(0, 0);
  }
  const navigation = useRef(0);
  const draftEdits = useRef(0);
  const readerPanel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!activeId || workspace !== "lesson") return;
    const panel = readerPanel.current;
    if (!panel) return;
    const key = `professorai.scroll.${activeId}.${stage}`;
    panel.scrollTop = Number(localStorage.getItem(key)) || 0;
    const save = () => localStorage.setItem(key, String(panel.scrollTop));
    panel.addEventListener("scroll", save);
    return () => panel.removeEventListener("scroll", save);
  }, [activeId, workspace, stage]);

  async function reopen(item: SavedLesson, initialDraftVersion = draftEdits.current) {
    const version = ++navigation.current;
    try {
      const response = await fetch(`/api/v1/runs/${item.id}`);
      if (!response.ok) throw new Error("Could not reopen this lesson.");
      const data = await response.json();
      if (version !== navigation.current) return;
      const saved: TutorResult = data.events.find((e: TutorEvent) => e.type === "run.completed").payload;
      setLectureReply(null);
      setEvents(data.events);
      setSources(saved.sources ?? []);
      setLesson(saved.lesson ?? null);
      setVisual(saved.visual ?? null);
      setDemo(false);
      setRequested("");
      setResult(saved);
      setSubjectId(saved.subject_id ?? "containers");
      setWorkspaceConcept(saved.decision?.concept ?? "namespaces");
      if (initialDraftVersion === draftEdits.current) setQuestion(localStorage.getItem("professorai.draft." + item.id) ?? "");
      setWorkspace("lesson");
      setSelectedTopic("");
      setActiveId(item.id);
      setStage(Math.max(0, Math.min(2, Number(localStorage.getItem("professorai.stage." + item.id)) || 0)));
      setError("");
      localStorage.setItem("professorai.lesson", item.id);
    } catch {
      if (version === navigation.current) setError("Could not reopen this lesson.");
    }
  }

  useEffect(() => {
    const version = navigation.current;
    const draftVersion = draftEdits.current;
    fetch("/api/v1/lessons").then(r => r.json()).then((rows: SavedLesson[]) => {
      if (!Array.isArray(rows) || navigation.current !== version) return;
      setHistory(rows);
      const item = rows.find(row => row.id === localStorage.getItem("professorai.lesson")) ?? rows[0];
      if (item && !openPods && !demo && new URLSearchParams(location.search).get("panel") !== "graphify") void reopen(item, draftVersion);
    }).catch(() => setError("Saved lessons could not be loaded."));
    fetch("/api/v1/subjects").then((response) => response.json()).then((data) => setSubjects(data.subjects)).catch(() => setSubjects([]));
    fetch("/api/v1/health")
      .then((response) => response.json())
      .then((health) => setProvider(health.provider.configured ? `${health.provider.name} · ${health.provider.model}` : "Provider key missing"))
      .catch(() => setProvider("API offline"));
  }, []);

  function handleEvent(event: TutorEvent) {
    setEvents((current) => [...current, event]);
    if (event.type === "source.retrieved") {
      const source = event.payload as Source;
      setSources((current) => current.some((item) => item.id === source.id) ? current : [...current, source]);
    }
    if (event.type === "run.completed") {
      const completed = event.payload as TutorResult;
      if (completed.subject_id) setSubjectId(completed.subject_id);
      if (completed.lesson && event.run_id) {
        const item = { id: event.run_id, title: completed.lesson.title, question, subject_id: completed.subject_id };
        if (activeId) localStorage.removeItem("professorai.draft." + activeId);
        setQuestion(current => current === question ? "" : current);
        setRequested(completed.requested_activity ?? "");
        const firstStage = completed.requested_activity === "exam" ? 2 : 0;
        setStage(firstStage);
        localStorage.setItem("professorai.stage." + item.id, String(firstStage));
        setActiveId(item.id);
        readerPanel.current?.scrollTo(0, 0);
        localStorage.setItem("professorai.lesson", item.id);
        setHistory(current => [item, ...current.filter(other => other.id !== item.id)]);
      }
      setSelectedTopic("");
      setResult(completed);
      setLesson(completed.lesson ?? null);
      setVisual(completed.visual ?? null);
      if (completed.decision?.concept) setWorkspaceConcept(completed.decision.concept);
      if (completed.decision && ["lab", "exam", "diagnostic", "progress"].includes(completed.decision.intent)) {
        setWorkspace(completed.decision.intent === "diagnostic" ? "exam" : completed.decision.intent as "lab" | "exam" | "progress");
      }
      setLoading(false);
    }
    if (event.type === "run.failed") {
      setError(event.payload.message ?? "The run failed.");
      setLoading(false);
    }
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    if (question.trim().length < 3 || loading) return;
    const wantsVideo = !/\b(teach|explain|class|lesson|course|understand)\b/i.test(question) && /\b(videos?|lectures?|youtube|yt|cs50x?)\b/i.test(question);
    if (wantsVideo) {
      const version = ++navigation.current;
      setLoading(true);
      setError("");
      setLectureReply(null);
      try {
        const response = await fetch("/api/v1/research/lectures", {
          method: "POST", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({question, concept}),
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (version === navigation.current) {
          setLectureReply(data);
          requestAnimationFrame(() => document.getElementById("lesson-videos")?.scrollIntoView({block:"start"}));
          setEvents(current => [...current, ...data.events]);
        }
      } catch {
        if (version === navigation.current) setError("Lecture search could not be completed. Try again.");
      } finally {
        setLoading(false);
      }
      return;
    }
    setLectureReply(null);
    ++navigation.current;
    setWorkspace("lesson");
    setActiveId("");
    setLoading(true);
    setDemo(false);
    readerPanel.current?.scrollTo(0, 0);
    setEvents([]);
    setSources([]);
    setLesson(null);
    setVisual(null);
    setResult(null);
    setError("");

    try {
      const response = await fetch("/api/v1/tutor/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, lesson_id: activeId || null }),
      });
      if (!response.ok || !response.body) throw new Error(`Tutor API returned ${response.status}`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const parsed = takeSseEvents(buffer);
        buffer = parsed.remainder;
        parsed.events.forEach(handleEvent);
        if (done) {
          setLoading(false);
          if (buffer.trim()) takeSseEvents(`${buffer}\n\n`).events.forEach(handleEvent);
          break;
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The tutor request failed.");
      setLoading(false);
    }
  }

  const matches = (label: string) => label.toLowerCase().includes(filter.trim().toLowerCase());
  const displayCourse = concept.startsWith("open-") ? "Independent study" : demo ? "AI fundamentals" : courseName;
  const activeQuestion = history.find(item => item.id === activeId)?.question;
  return (
    <div className={["app-shell", "studio", inspecting ? "with-team" : "", workspace === "lesson" ? "studying" : ""].join(" ")}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="ProfessorAI home"><i><GraduationCap size={22} strokeWidth={2.2}/></i>Professor<span>AI</span></a>
        <button className="outline-toggle" aria-label="Course outline" aria-expanded={outlineOpen}
          onClick={() => { setOutlineOpen(!outlineOpen); if (window.innerWidth < 900) setInspecting(false); }}><Menu size={20}/></button>
        <div className="crumb"><BookOpen size={16}/><span>{workspace === "lesson" ? displayCourse : "Workspace"}</span>
          <ChevronRight size={14}/><strong>{workspace === "lesson" ? lesson?.title || selectedTopic || "New lesson" : workspace}</strong>
        </div>
        {nativeApp && <button className="desktop-key" onClick={()=>nativeApp.postMessage("nvidia-key")}>
          {provider === "Provider key missing" ? "Add NVIDIA key" : "NVIDIA key"}
        </button>}
        <button className="inspector-toggle" aria-label="Agents and skills" aria-expanded={inspecting}
          onClick={() => {setInspecting(!inspecting);setOutlineOpen(false);}}>
          <Users size={17}/><b className="mobile-agents">Agents</b> <span>{working ? latestCall.agent + " working…" : "Agents and skills"}</span><PanelRight size={16}/>
        </button>
      </header>
      <main className={["workspace", inspecting ? "" : "folded", workspace === "graphify" ? "graph-workspace" : ""].join(" ")}>
        <aside className={outlineOpen ? "library expanded" : "library"}>
          <button className="new-lesson" disabled={loading} onClick={() => { chooseTopic({id:"",title:""}); setQuestion(""); requestAnimationFrame(() => document.getElementById("question")?.focus()); }}><Plus size={17}/>New lesson</button>
        <nav className="workspace-tabs" aria-label="Workspace views">
            {(["lesson", "curriculum", "exam", "lab", "progress", "graphify"] as const).map((tab) => { const Icon = icons[tab]; return <button className={workspace === tab ? "active" : ""} onClick={() => {
              ++navigation.current;
              if (tab === "exam" && activeId && concept.startsWith("open-")) {
                setWorkspace("lesson");
                goToStage(2);
              } else setWorkspace(tab);
              setOutlineOpen(false);
            }} key={tab}><Icon size={17}/>{tab[0].toUpperCase() + tab.slice(1)}</button>})}
          </nav>
          <div className="find-topic"><Search size={15}/><input type="search" aria-label="Search lessons" placeholder="Search lessons" value={filter} onChange={e => setFilter(e.target.value)}/></div>
          <button className="sandbox-entry" aria-current={workspace === "lesson" && selectedTopic === podTopic.title ? "page" : undefined}
            disabled={loading} onClick={() => {setSubjectId("kubernetes"); chooseTopic(podTopic);}}><Boxes size={17}/>Pod lab</button>
          <button className="sandbox-entry" aria-current={demo && workspace === "lesson" ? "page" : undefined} disabled={loading} onClick={() => {chooseTopic({id:"",title:"Self-attention"});setDemo(true);setQuestion("Teach me how softmax weights change with temperature.");}}><Zap size={16}/>Live math lab</button>
          <label htmlFor="course">Course</label>
          <select disabled={loading} id="course" className="course course-select" aria-label="Subject" value={subjectId} onChange={(event) => { ++navigation.current; setSubjectId(event.target.value); chooseTopic({id:"", title:""}); setQuestion(""); setWorkspace("curriculum"); }}>{subjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.title}</option>)}</select>
          <h2><Library size={14}/> Course outline</h2>
          <ol className="outline-list">{topics.filter(topic => matches(topic.title)).map(topic => <li key={topic.id}>
            <button disabled={loading} aria-current={workspace === "lesson" && !demo && topic.id === workspaceConcept ? "step" : undefined}
              onClick={() => chooseTopic(topic)}>{topic.title}</button>
          </li>)}</ol>

          <h2><History size={14}/>Recent lessons</h2>
          {history.length === 0 && <p>Your lessons appear here as you study.</p>}
          {history.filter(item => matches(item.title)).map(item => <button className="recent" key={item.id} aria-current={activeId === item.id ? "page" : undefined} disabled={loading} onClick={() => { setOutlineOpen(false); void reopen(item); }}>{item.title}</button>)}
          {filter && ![...topics,...history].some(item => matches(item.title)) && <p>No lessons found.</p>}
        </aside>
        <aside hidden={!inspecting} className="activity-panel" aria-label="Agent activity">
          <div className="panel-heading">
            <div><h2><Users size={18}/>Teaching team</h2></div>
            <button aria-label="Close team panel" onClick={() => setInspecting(false)}><X size={16}/></button>
          </div>

          <p title={provider} className="model-ID">Team default · {provider}</p>
          {working && <p className="team-now" role="status"><strong>{latestCall.agent}</strong> · {latestCall.payload.task ?? latestCall.payload.query}</p>}
          {inspecting && <FacultySettings onModelChange={setProvider} events={events} />}
          <h3><History size={15}/>Activity history</h3>
          <TeachingTeam events={events} />
        </aside>
        <section ref={readerPanel} className="lesson-panel" aria-label="Learning workspace">

          {workspace === "lesson" && <>
          {activeQuestion && <div className="student-turn"><MessagesSquare size={15}/><span>{activeQuestion}</span></div>}
          {!lesson && !loading && !result && (
            <div className="lesson-empty">
              <span className="course-path"><Sparkles size={14}/>{selectedTopic ? displayCourse : "Study with ProfessorAI"}</span>
              <h1>{selectedTopic || "What do you want to learn?"}</h1>
              {demo ? <LiveExperiment model={attentionExample}/> : selectedTopic && workshop ? <div key={workspaceConcept} className="outline-workshop">
                <VisualWorkshop workshop={workshop} />
                <details className="bench-practice"><summary>Test your prediction</summary><Prediction workshop={workshop} /></details>
                {nextTopic && <button className="primary" onClick={() => chooseTopic(nextTopic)}>Next topic · {nextTopic.title} →</button>}
              </div> : <p>{selectedTopic ? "Ask ProfessorAI to teach this topic, or edit the question below." : "Pick a topic from the course outline or ask your own question."}</p>}
              {!selectedTopic && <LiveExperiment model={attentionExample}/>}
              {!selectedTopic && <div className="suggestions">{suggestions.map(item => <button key={item} onClick={() => setQuestion(item)}>{item}</button>)}</div>}
            </div>
          )}
          {loading && !lesson && <div className="lesson-loading"><span className="loader" /><p>Building a sourced explanation. Open Agents and skills to follow the work.</p></div>}
          {result?.decision?.intent === "unsupported" && (
            <div className="lesson-empty"><span className="eyebrow">Research</span><h1>I need more information to teach this.</h1><p>{result.decision.rationale}</p></div>
          )}
          {lesson && (
            <article className="lesson" id="overview">
              <span className="course-path"><GraduationCap size={15}/>Professor</span>
              <h1>{lesson.title}</h1>
              {stage !== 2 && <p className="lesson-summary">{lesson.summary}</p>}
              {events.some(e => e.run_id === activeId && e.type === "visual.failed") && <p role="status">Diagram unavailable. The written lesson is ready.</p>}
              <nav className="stage-nav" aria-label="Study steps">{stages.map((label,i) => <button key={label} aria-current={stage === i ? "step" : undefined} onClick={() => goToStage(i)}><b>{i+1}</b> {label}</button>)}
                {lectureCards.length > 0 && <button onClick={() => document.getElementById("lesson-videos")?.scrollIntoView({block:"start"})}><CirclePlay size={16}/>Watch</button>}
              </nav>
              {stage === 0 && hasPodLab && workshop && <VisualWorkshop key={activeId} workshop={workshop}/>}
              {activeId && <LessonActivities key={activeId} lessonId={activeId} stage={stage} requested={requested}
                subject={subjectId} concept={concept} onEvents={incoming => setEvents(current => {
                  if (!current.some(e => e.run_id === activeId)) return current;
                  const known = new Set(current.map(e => e.run_id + "/" + e.sequence));
                  return [...current, ...incoming.filter(e => !known.has(e.run_id + "/" + e.sequence))];
                })}
                onEvidence={() => setEvidenceVersion(value => value + 1)} />}
              {stage === 0 && !hasPodLab && requested !== "simulation" && (workshop ? <VisualWorkshop key={activeId} workshop={workshop} /> : <section className="visual-section">
                <h2>{visual ? "Explore the mechanism" : "Start with the idea"}</h2>
                {visual && <MermaidDiagram source={visual.mermaid} />}<p>{lesson.intuition}</p>
              </section>)}
              {stage === 1 && <>
              <section id="intuition"><h2>The idea</h2><p>{lesson.intuition}</p></section>
              <section id="mechanism"><h2>How it works</h2><p>{lesson.mechanism}</p></section>
              <section id="formal"><h2>Formal model</h2><p>{lesson.formal}</p></section>
              {visual && <section className="visual-section" id="map"><div className="section-heading"><h2>Mechanism map</h2><span>Visual Tutor · Mermaid</span></div><MermaidDiagram source={visual.mermaid} /><p className="muted">{visual.rationale}</p></section>}
              </>}
              {stage === 2 && requested !== "exam" && <section className="socratic" id="practice"><span className="eyebrow">Practice</span>{workshop && <Prediction key={activeId} workshop={workshop} />}<h2>{lesson.check_question}</h2><button className="primary" onClick={() => { const input = document.querySelector<HTMLTextAreaElement>("#question"); input?.focus(); input?.select(); }}>Discuss my answer <span aria-hidden="true">→</span></button></section>}
              {stage < 2 && <div className="stage-footer"><button className="primary" onClick={() => goToStage(stage + 1)}>Continue to {stages[stage+1].toLowerCase()} →</button></div>}
              <details className="lesson-meta"><summary>Research and memory</summary>
              {result?.decision?.research_topic && <p className="muted">Research topic · {result.decision.research_topic}</p>}
              {events.filter(e => e.run_id === activeId && e.type === "memory.saved").map(e =>
                <p key={e.sequence} className="muted">{e.payload.qdrant ? "Saved in Qdrant and Graphify" : "Saved in Graphify · Qdrant sync pending"} · <a href={`/?panel=graphify&node=lesson:${activeId}`} target="_blank" rel="noreferrer">View connections ↗</a></p>)}
              </details>
            </article>
          )}
          {(lectureReply || lectureCards.length > 0) && <section id="lesson-videos" className="video-results" aria-label="Video recommendations" aria-live="polite">
            <h2>{lectureReply ? "Researcher’s lecture picks" : "Watch with this lesson"}</h2>
            {lectureCards.map(item => <article key={item.url}>
              <a href={item.url} target="_blank" rel="noreferrer">{item.title} · {item.publisher} ↗</a>
              <VideoPlayer title={item.title} url={item.url} />
              {item.notes.length > 0 ? <ul>{item.notes.map(note => <li key={note}>{note}</li>)}</ul> : <p>Open the course notes for the instructor’s walkthrough.</p>}
              <a className="lecture-evidence" href={item.evidence_url} target="_blank" rel="noreferrer">{item.basis} ↗</a>
              {activeId && <button type="button" disabled={!!savingLecture || savedLectures.includes(activeId + item.url)} onClick={() => void saveLecture(item)}>
                {savedLectures.includes(activeId + item.url) ? "Saved to study notes" : "Save to lesson notes"}
              </button>}
            </article>)}
            {!lectureCards.length && <p>No matching lecture found. Try a specific topic such as binary search.</p>}
            {!!lectureReply?.unavailable.length && <small>Live index unavailable for {lectureReply.unavailable.join(", ")}. Saved references are included when they match.</small>}
          </section>}
          {sources.length > 0 && (
            <section className="sources" aria-label="Sources">
              <div className="section-heading"><h2>Sources</h2><span>{sources.length} references</span></div>
              {sources.map((source) => (
                <details className="source" id={`source-${source.id}`} key={source.id}>
                  <summary><span className="source-type">{source.type}</span><span><strong>{source.title}</strong>{lesson?.citation_ids.includes(source.id) && <small>Cited in this lesson</small>}<small>{source.publisher}{source.authors?.length ? ` · ${source.authors.join(" & ")}` : ""} · {source.locator}</small></span></summary>
                  <blockquote>{source.excerpt}</blockquote>
                  <div className="source-footer"><span>Snapshot {source.retrieved_at}</span><a href={source.url} target="_blank" rel="noreferrer">Open original ↗</a></div>
                </details>
              ))}
            </section>
          )}
          {lesson && activeId && <StudyNotes key={activeId} lessonId={activeId} refreshKey={noteVersion} />}
          </>}
          {workspace === "graphify" && <LearningMap openLesson={id=>{
            const item = history.find(row=>row.id===id);
            if(item) void reopen(item);
            else fetch("/api/v1/lessons").then(r=>r.json()).then((rows:SavedLesson[])=>{
              setHistory(rows); const match=rows.find(row=>row.id===id); if(match) void reopen(match);
            }).catch(()=>setError("Could not reopen this lesson."));
          }}/>}
          {workspace === "curriculum" && <Curriculum subjectId={subjectId} refreshKey={evidenceVersion} />}
          {workspace === "exam" && <ExamWorkspace subjectId={subjectId} initialConcept={workspaceConcept} onEvents={(newEvents) => setEvents((current) => [...current, ...newEvents])} onEvidence={() => setEvidenceVersion((value) => value + 1)} />}
          {workspace === "lab" && <LabWorkspace subjectId={subjectId} initialConcept={workspaceConcept} onEvents={(newEvents) => setEvents((current) => [...current, ...newEvents])} onEvidence={() => setEvidenceVersion((value) => value + 1)} />}
          {workspace === "progress" && <ProgressDashboard subjectId={subjectId} refreshKey={evidenceVersion} />}

        {lesson && stage === 2 && workspace === "lesson" && nextTopic && <div className="next-topic">
          <button onClick={() => chooseTopic(nextTopic)}>Next topic <strong>{nextTopic.title} &rarr;</strong></button>
        </div>}
        </section>


        {workspace === "lesson" && <aside className="tutor-panel" aria-label="Tutor conversation">
          {error && <div className="error-message" role="alert">{error}</div>}
          <form className="question-form" onSubmit={ask}>
            <label htmlFor="question" title="Ask about any topic"><PencilLine size={17}/></label>
            <textarea aria-label="Ask about any topic" placeholder={activeId ? "Ask a follow-up or request an experiment…" : "What would you like to learn?"} id="question" value={question}
              onKeyDown={event => {if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }}}
              onChange={(event) => { ++draftEdits.current; setQuestion(event.target.value); if (activeId) localStorage.setItem("professorai.draft." + activeId, event.target.value); }} rows={2} maxLength={4000} required />
            <button aria-label="Ask ProfessorAI" title="Send to ProfessorAI" className="primary" disabled={loading || question.trim().length < 3}>{loading ? <span className="loader"/> : <ArrowUp size={21}/>}</button>
          </form>
        </aside>}
      </main>
    </div>
  );
}
