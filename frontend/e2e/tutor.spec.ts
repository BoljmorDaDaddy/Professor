import { expect, test } from "@playwright/test";

const source = {
  id: "linux-namespaces-7",
  type: "manual",
  title: "namespaces(7) — Linux manual page",
  publisher: "Linux man-pages project",
  url: "https://man7.org/linux/man-pages/man7/namespaces.7.html",
  locator: "DESCRIPTION",
  excerpt: "A namespace wraps a global system resource in an abstraction.",
  retrieved_at: "2026-12-09",
};

const result = {
  decision: { intent: "teach", rationale: "Kernel mechanism question." },
  sources: [source],
  lesson: {
    title: "Namespace Isolation in the Linux Kernel",
    summary: "Namespaces give processes isolated views of kernel resources.",
    intuition: "Each process sees a private resource view.",
    mechanism: "clone creates namespaces with CLONE_NEW flags.",
    formal: "A namespace wraps a global system resource.",
    check_question: "Which flag isolates process IDs?",
    citation_ids: [source.id],
  },
  visual: {
    mermaid: "flowchart LR\n  Process --> Namespace",
    rationale: "A mechanism map.",
  },
};

const events = [
  { run_id: "browser-test", sequence: 1, type: "run.started", payload: {} },
  { run_id: "browser-test", sequence: 2, type: "agent.started", agent: "Dean", payload: { task: "Select the learning path", provider: "nvidia", requested_model: "test-requested" } },
  { run_id: "browser-test", sequence: 3, type: "agent.completed", agent: "Dean", payload: { duration_ms: 10, usage: {}, reported_model: "test-reported" } },
  { run_id: "browser-test", sequence: 4, type: "source.retrieved", agent: "Researcher", payload: source },
  { run_id: "browser-test", sequence: 5, type: "run.completed", payload: result },
];

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/team/catalog", route => route.fulfill({json:["test/model"]}));
  await page.route("**/api/v1/team/models", route => route.fulfill({json:{provider:"nvidia",default_model:"test/model",choices:{}}}));
  await page.route("**/api/v1/lessons/*/activities", route => route.fulfill({ json: {} }));
  await page.route("**/api/v1/lessons/*/notes", route => route.fulfill({ json: [] }));
  await page.route("**/api/v1/lessons", route => route.fulfill({ json: [] }));
  await page.route("**/api/v1/subjects", (route) => route.fulfill({ json: { subjects: [{ id: "containers", title: "Containers" }] } }));
  await page.route("**/api/v1/health", (route) => route.fulfill({
    json: { status: "ok", provider: { name: "nvidia", model: "test", configured: true } },
  }));
  await page.route("**/api/v1/tutor/stream", (route) => route.fulfill({
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
    body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
  }));
});

test("renders real event data, citations and Mermaid in the workspace", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Ask ProfessorAI" }).click();

  await expect(page.getByRole("heading", { name: result.lesson.title, exact: true })).toBeVisible();
  await expect(page.locator(".diagram")).toBeVisible();
  await expect(page.locator(".diagram-error")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Agents and skills"})).toHaveAttribute("aria-expanded","true");
  await expect(page.getByText("Select the learning path")).toBeVisible();
  await expect(page.getByText(/Requested.*test-requested/)).toBeVisible();
  await expect(page.getByText(/Reported model.*test-reported/)).toBeVisible();
  await page.locator(".sources summary").click();
  await expect(page.getByRole("region", { name: "Sources" }).getByText(source.excerpt)).toBeVisible();
  await page.screenshot({ path: "../var/screenshots/lesson-1440.png", fullPage: true });
});

test("mobile layout keeps the tutor usable without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await expect(page.getByRole("button", { name: "Ask ProfessorAI" })).toBeVisible();
  const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(dimensions.scroll).toBe(dimensions.width);
  await page.screenshot({ path: "../var/screenshots/workspace-390.png", fullPage: true });
});

test("reopens a saved lesson and its trace on startup", async ({ page }) => {
  await page.route("**/api/v1/lessons", route => route.fulfill({ json: [
    { id: "saved", title: result.lesson.title, question: "How does isolation work?" }
  ] }));
  await page.route("**/api/v1/runs/saved", route => route.fulfill({ json: { events:events.map(e => ({...e,run_id:"saved"})) } }));
  await page.route("**/api/v1/lessons/saved/activities", route => route.fulfill({json:{
    events:[{run_id:"math",sequence:3,type:"formula.validated",agent:"Mathematician",
      created_at:"2026-12-10T13:00:00Z",payload:{metric:"Load",formula:"x + y"}}],
    simulation:{title:"Legacy",outcomes:[]},
  }}));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: result.lesson.title })).toBeVisible();
  await expect(page.getByRole("button",{name:"Agents and skills"})).toHaveAttribute("aria-expanded","true");
  await expect(page.getByText(/Reported model.*test-reported/)).toBeVisible();
  await expect(page.getByText(/older fixed example/)).toBeVisible();
  await expect(page.locator(".team-card").getByText(/Load = x/)).toBeVisible();
  await page.locator(".faculty-list summary").filter({hasText:"Mathematician"}).click();
  await expect(page.locator(".faculty-list details[open]")).toContainText("No model call");
  await expect(page.locator(".student-turn")).toContainText("How does isolation work?");
  await expect(page.getByLabel("Ask about any topic")).toHaveValue("");
  await page.getByText("Study notes (0)").click();
  await page.getByLabel("Note title").fill("Review scheduling");
  await page.getByLabel("Notes and materials").fill("Trace the scheduling decision.");
  await page.route("**/api/v1/lessons/saved/notes", route => route.fulfill({
    json: { id: "note", ...route.request().postDataJSON() }
  }));
  await page.getByRole("button", {name:"Save note"}).click();
  await expect(page.getByRole("heading", {name:"Review scheduling"})).toBeVisible();
  await page.getByRole("button", {name:"Agents and skills"}).click();
  await expect(page.getByLabel("Agent activity", {exact:true})).toBeHidden();
});

test("browse the course outline and prepare a topic in night mode", async ({ page }) => {
  await page.route("**/api/v1/subjects/containers/graph", route => route.fulfill({
    json: {nodes:[{id:"namespaces", title:"Linux namespaces"}]}
  }));
  await page.goto("/");
  await page.getByRole("button", {name:"Linux namespaces"}).click();
  await expect(page.getByRole("heading", {name:"Linux namespaces"})).toBeVisible();
  await expect(page.getByLabel("Ask about any topic")).toHaveValue("Teach me about Linux namespaces.");
  expect(await page.locator(".lesson-panel").evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgb(16, 17, 24)");
});

test("guided Raft lesson connects replication, majority math and prediction", async ({ page }) => {
  const lesson = { ...result, decision:{intent:"teach", concept:"raft-consensus", rationale:"Raft"} };
  await page.route("**/api/v1/lessons", route => route.fulfill({json:[{id:"raft", title:"Raft", question:"How does a majority work?"}]}));
  await page.route("**/api/v1/runs/raft", route => route.fulfill({json:{events:[{type:"run.completed",payload:lesson}]}}));
  await page.route("**/api/v1/research/lectures", route => {
    expect(route.request().postDataJSON().concept).toBe("raft-consensus");
    return route.fulfill({json:{lectures:[{title:"Raft",publisher:"USENIX",url:"https://www.usenix.org/",evidence_url:"https://www.usenix.org/",basis:"Publisher abstract",notes:["Raft separates election and replication."]}],unavailable:[],events:[]}});
  });
  await page.goto("/");
  await expect(page.getByText("2 / 5 copies")).toBeVisible();
  await page.getByLabel("Ask about any topic").fill("Where can I watch a video about this topic?");
  await page.getByRole("button", {name:"Ask ProfessorAI"}).click();
  await expect(page.getByText("Raft separates election and replication.")).toBeVisible();
  await expect(page.getByRole("region",{name:"Video recommendations"}).getByRole("link",{name:/USENIX/})).toBeVisible();
  await expect(page.getByText("2 / 5 copies")).toBeVisible();
  await page.getByRole("button", {name:/Follower 2/}).click();
  await expect(page.getByText(/Majority reached/)).toBeVisible();
  await expect(page.locator(".watch-card")).toBeVisible();
  await page.getByRole("button", {name:/Continue to understand/}).click();
  await expect(page.getByRole("heading", {name:"Formal model"})).toBeVisible();
  await page.getByRole("button", {name:/Continue to practice/}).click();
  await page.getByRole("button", {name:"Two more"}).click();
  await expect(page.getByText(/Try again/)).toBeVisible();
  await page.getByRole("button", {name:"One more"}).click();
  await expect(page.getByText(/Correct. A majority/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", {name:"One more"})).toBeVisible();
});

test("shows role skills and saves an individual model override", async ({page}) => {
  const choices: Record<string,string> = {};
  await page.route("**/api/v1/team/models", async route => {
    if (route.request().method() === "POST") {
      const {scope,model} = route.request().postDataJSON();
      if (model) choices[scope]=model;
      else delete choices[scope];
    }
    await route.fulfill({json:{provider:"nvidia",default_model:"test/default",choices}});
  });
  await page.goto("/?panel=agents");
  await expect(page.getByRole("button",{name:"Agents and skills"})).toHaveAttribute("aria-expanded","true");
  await page.locator(".faculty-list summary").filter({hasText:"Professor"}).click();
  await expect(page.getByText(/Builds intuition, explains mechanisms/)).toBeVisible();
  await page.getByLabel("Apply to").selectOption("Professor");
  await page.getByLabel("Provider catalog").selectOption("test/model");
  await page.getByRole("button",{name:"Save model"}).click();
  await expect(page.getByText("Saved for new requests.")).toBeVisible();
  expect(choices.Professor).toBe("test/model");
  await page.getByRole("button",{name:"Use team model"}).click();
  await expect(page.locator(".faculty-settings form strong")).toHaveText("test/default");
});

test("Graphify traces a saved note to its course and filters communities", async ({ page }) => {
  const graph = {
    nodes: [
      { id: "course:containers", label: "Containers", source_location: "subjects/containers" },
      { id: "lesson:one", label: "PID views", source_location: "lessons/0" },
      { id: "note:one", label: "My reminder", source_location: "notes/0" },
      { id: "note:two", label: "Loose note", source_location: "notes/1" },
    ],
    links: [
      { source: "note:one", target: "lesson:one", relation: "annotates" },
      { source: "course:containers", target: "lesson:one", relation: "covers" },
    ],
  };
  await page.route("**/api/v1/learning-map", route => route.fulfill({ json: { graph, notebook: {
    subjects: { containers: {} },
    lessons: [{ id: "one", question: "How do PID views work?" }],
    notes: [{ title: "My reminder", body: "Compare the two observers." }, { title: "Loose note" }],
  } } }));
  await page.goto("/?panel=graphify&node=note%3Aone");
  await expect(page.getByRole("heading", { name: "Graphify learning map" })).toBeVisible();
  await expect(page.locator(".map-detail")).toContainText("Compare the two observers.");
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await page.getByRole("button", { name: "Trace path from here" }).click();
  await page.locator(".react-flow__node[aria-label=Containers]").click();
  await expect(page.getByRole("status")).toHaveText("2 connections");
  await expect(page.locator(".react-flow__edge.animated")).toHaveCount(2);
  const community = page.getByRole("checkbox", { name: "Containers" });
  await community.uncheck();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await expect(page.getByRole("status")).toContainText("No path");
  await community.check();
  await expect(page.getByRole("status")).toHaveText("2 connections");
  await page.getByRole("button", { name: "Clear path" }).click();
  await page.getByRole("searchbox", { name: "Find a record" }).fill("PID");
  await page.getByRole("button", { name: "lesson · PID views" }).click();
  await expect(page.getByRole("button", { name: "Open saved lesson" })).toBeVisible();
});

test("lesson controls change outcomes, play YouTube inline and start a graded exam", async ({page}) => {
  await page.route("**/api/v1/lessons/*/activities/simulation", route => route.fulfill({json:{
    events: [], simulation: {
      title:"Compare allocations", challenge:"Fit two jobs", assumption:"One slot per job", metric:"Jobs", unit:"slots",
      first:{name:"Capacity",unit:"",low:0,high:100,initial:20},second:{name:"Demand",unit:"",low:0,high:100,initial:10},
      formula:"0.6*x+0.4*y",program:[0.6,"x","*",0.4,"y","*","+"],source_id:source.id,
    },
  }}));
  await page.route("**/api/v1/lessons/*/activities/exam", route => route.fulfill({json:{
    attempt_id:"abc", concept_id:"containers", prompt:"Which process can see the file?", hints:0, events:[],
  }}));
  await page.route("**/api/v1/research/lectures", route => route.fulfill({json:{lectures:[
    {url:"https://www.youtube.com/watch?v=uOfonONtIuk",title:"How DNS works",publisher:"Computerphile",notes:[],basis:"Video description"}
  ],unavailable:[],events:[]}}));
  await page.route("https://www.youtube-nocookie.com/**", route => route.fulfill({body:"Player"}));
  await page.goto("/");
  await page.getByRole("button",{name:"Ask ProfessorAI"}).click();
  await page.getByRole("button",{name:"Generate interactive simulation"}).click();
  const output = page.locator(".plot output");
  await expect(output).toContainText("16 slots");
  const first = page.getByRole("slider",{name:"Capacity"});
  await first.scrollIntoViewIfNeeded();
  const slider = await first.boundingBox();
  await page.mouse.move(slider!.x + slider!.width * .2, slider!.y + slider!.height / 2);
  await page.mouse.down();
  await page.mouse.move(slider!.x + slider!.width * .46, slider!.y + slider!.height / 2, {steps:8});
  const mid = Number(await first.inputValue());
  expect(mid).toBeGreaterThan(40);
  expect(parseFloat(await output.innerText())).toBeCloseTo(.6*mid + 4, 3);
  await page.mouse.move(slider!.x + slider!.width * .72, slider!.y + slider!.height / 2, {steps:14});
  await page.mouse.up();
  const x = Number(await first.inputValue());
  expect(x).toBeGreaterThan(65);
  const second = page.getByRole("slider",{name:"Demand"});
  await second.press("End");
  expect(parseFloat(await output.innerText())).toBeCloseTo(.6*x + 40, 3);
  await expect(page.locator(".live-equation")).toContainText("0.4×100");
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await expect(output).toContainText("16 slots");
  await page.getByRole("button",{name:/3.*Practice/}).click();
  await page.getByRole("button",{name:"Generate graded exam"}).click();
  await expect(page.getByText("Which process can see the file?")).toBeVisible();
  await page.getByLabel("Ask about any topic").fill("Show a video on DNS");
  await page.getByRole("button",{name:"Ask ProfessorAI"}).click();
  await page.getByRole("button",{name:/Watch here/}).click();
  await expect(page.locator(".inline-player iframe")).toHaveAttribute("src", /youtube-nocookie.com\/embed\/uOfonONtIuk/);
});

test("a new topic automatically generates a walkthrough and reloads without another call", async ({page})=>{
  const scene = {mode:"process",title:"City transport",challenge:"Follow the parcel",source_id:source.id,
    assumption:"Single parcel",places:["Depot","Destination","Returns"],items:["Parcel"],
    routes:[{name:"Delivered",steps:[{action:"Load",positions:[1]},{action:"Arrived",positions:[2]}]},
      {name:"Rejected",steps:[{action:"Load",positions:[1]},{action:"Returned",positions:[3]}]}]};
  const trace = events.map(e=>e.type==="run.completed" ? {...e,payload:{...result,
    requested_activity:"simulation",decision:{intent:"teach",concept:"open-transport"}}} : e);
  let calls=0;
  await page.route("**/api/v1/tutor/stream",route=>route.fulfill({contentType:"text/event-stream",
    body:trace.map(e=>"data: "+JSON.stringify(e)+"\n\n").join("")}));
  await page.route("**/api/v1/lessons/*/activities/simulation",route=>{
    calls++;
    return route.fulfill({json:{simulation:scene,events:[{run_id:"scene",sequence:1,type:"scene.validated",
      agent:"Visual Tutor",payload:{mode:"process",elements:scene.places}}]}});
  });
  await page.goto("/");
  await page.getByRole("button",{name:"Ask ProfessorAI"}).click();
  await expect(page.getByText(/Checked item locations/)).toBeVisible();
  await page.getByRole("button",{name:"Parcel",exact:true}).click();
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByRole("region",{name:"Destination"}).getByRole("button")).toContainText("Parcel");
  await expect(page.locator(".scene-follow")).toContainText("Depot → Destination");
  await page.getByRole("button",{name:"Rejected"}).click();
  await page.getByRole("slider",{name:"Walkthrough step"}).press("End");
  await expect(page.locator(".scene-follow")).toContainText("Depot → Returns");
  await page.route("**/api/v1/lessons",route=>route.fulfill({json:[{id:"browser-test",title:"City",question:"Delivery"}]}));
  await page.route("**/api/v1/runs/browser-test",route=>route.fulfill({json:{events:trace}}));
  await page.route("**/api/v1/lessons/browser-test/activities",route=>route.fulfill({json:{simulation:scene}}));
  await page.reload();
  await expect(page.getByRole("heading",{name:"City transport"})).toBeVisible();
  expect(calls).toBe(1);
});

test("generated canvas draws from the formula and switches to its graph",async ({page})=>{
  await page.route("**/api/v1/lessons/*/activities/simulation",route=>route.fulfill({json:{events:[],simulation:{
    mode:"canvas",title:"Travel distance",challenge:"Increase time",assumption:"Fixed speed",
    first:{name:"Speed",unit:"m/s",initial:2,low:1,high:5,step:1},
    second:{name:"Time",unit:"s",initial:2,low:0,high:10},
    metric:"Distance",unit:"m",formula:"x*y",program:["x","y","*"],source_id:source.id,
    layers:[{label:"Track",repeat:5,shape:"polyline",programs:{x:["i",20,"*"],y:[20],size:[1]}},
      {label:"Parcel",shape:"dot",repeat:1,programs:{x:["v"],y:[20],size:[3]}}]
  }}}));
  await page.goto("/");
  await page.getByRole("button",{name:"Ask ProfessorAI"}).click();
  await page.getByRole("button",{name:"Generate interactive simulation"}).click();
  const mark=page.locator(".scene-canvas circle");
  await expect(mark).toHaveAttribute("cx","4");
  await page.getByRole("slider",{name:"Speed"}).press("ArrowRight");
  await expect(mark).toHaveAttribute("cx","6");
  await page.getByRole("slider",{name:"Time"}).press("End");
  await expect(mark).toHaveAttribute("cx","30");
  await expect(page.locator(".plot output")).toContainText("30 m");
  await page.getByRole("button",{name:"Show graph"}).click();
  await expect(page.getByRole("img",{name:/Distance versus Speed/})).toBeVisible();
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await expect(mark).toHaveAttribute("cx","4");
});

test("desktop opens pod lab and replays CPU and memory placement", async ({page}) => {
  await page.route("**/api/v1/lessons", route => route.fulfill({json:[{id:"saved",title:"Other",question:"Other"}]}));
  await page.route("**/api/v1/runs/saved", route => route.fulfill({json:{events}}));
  await page.goto("/?desktop=build1");
  await expect(page).toHaveTitle(/Kubernetes scheduling/);
  const pod = page.locator('[data-pod="4"]');
  await expect(pod).toHaveAccessibleName("Pod 4 on Node A");
  await pod.click();
  const cpu = page.getByRole("slider",{name:"CPU per pod"});
  await cpu.press("ArrowRight");
  await expect(pod).toHaveAccessibleName("Pod 4 on Node B");
  await expect(page.locator(".pod-trace")).toContainText("2.75 − 1.25 = 1.5 CPU");
  await cpu.press("End");
  await expect(pod).toHaveAccessibleName("Pod 4 pending");
  await expect(page.locator(".pod-queue")).toContainText("5 pending");
  await expect(page.locator(".pod-gaps")).toContainText("A needs 4 CPU");
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await page.getByRole("slider",{name:"Memory per pod"}).press("End");
  await expect(page.getByRole("button",{name:"Pod 1 on Node A"})).toBeVisible();
  await expect(page.locator(".pod-gaps")).toContainText("B needs 4 GiB");
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await page.getByRole("button",{name:"Pack",exact:true}).click();
  await expect(page.locator('[data-pod="2"]')).toHaveAccessibleName("Pod 2 on Node A");
  await page.getByRole("slider",{name:"Replicas"}).press("End");
  await expect(page.locator(".pod-tile")).toHaveCount(9);
  await page.locator(".recent").first().click();
  await expect(page.getByRole("heading",{name:result.lesson.title})).toBeVisible();
  await page.goto("/?desktop=build2");
  await expect(page.getByRole("heading",{name:result.lesson.title})).toBeVisible();
});

test("pod lab fits a small screen and follows reduced motion", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize({width:390,height:844});
  await page.goto("/?panel=pods");
  await page.getByRole("slider",{name:"CPU per pod"}).press("End");
  await expect(page.locator(".pod-queue .pod-tile")).toHaveCount(5);
  expect(await page.locator(".pod-lab").evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect(await page.locator('[data-pod="4"]').evaluate(el=>getComputedStyle(el).transform)).toBe("none");
});

test("live lab opens over lesson history, switches axis and updates a nonlinear graph", async ({page}) => {
  await page.route("**/api/v1/lessons", route => route.fulfill({json:[{id:"saved",title:"Other",question:"Other"}]}));
  await page.goto("/?panel=math");
  const output = page.locator(".plot output");
  await expect(output).toContainText("81.7574");
  const curve = page.locator('.plot path[stroke="#af9aff"]');
  const before = await curve.getAttribute("d");
  await page.getByRole("slider",{name:"Temperature"}).press("End");
  expect(parseFloat(await output.innerText())).toBeCloseTo(100/(1+Math.exp(-.5)),3);
  await expect(curve).not.toHaveAttribute("d",before!);
  await page.getByRole("button",{name:"Score difference"}).click();
  await expect(page.getByRole("img",{name:/versus Temperature/})).toBeVisible();
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await expect(output).toContainText("81.7574");
});
