import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/team/catalog", route => route.fulfill({json:["test/model"]}));
  await page.route("**/api/v1/team/models", route => route.fulfill({json:{provider:"nvidia",default_model:"test/model",choices:{}}}));
  await page.route("**/api/v1/subjects", (route) => route.fulfill({ json: { subjects: [{ id: "containers", title: "Containers" }] } }));
  await page.route("**/api/v1/subjects/containers/exam-concepts", (route) => route.fulfill({ json: { concepts: [{ id: "namespaces", title: "Linux namespaces" }, { id: "containers", title: "Containers" }, { id: "cgroups", title: "Control groups" }] } }));
  await page.route("**/api/v1/health", (route) => route.fulfill({ json: { status: "ok", provider: { name: "nvidia", configured: true } } }));
});

test("curriculum renders prerequisite nodes and assessed state", async ({ page }) => {
  await page.route("**/api/v1/subjects/containers/graph", (route) => route.fulfill({ json: {
    nodes: [
      { id: "syscalls", title: "System calls", prerequisites: [], state: "developing", score: 70, evidence_count: 1 },
      { id: "namespaces", title: "Linux namespaces", prerequisites: ["syscalls"], state: "unknown", score: null, evidence_count: 0 },
    ],
    edges: [{ source: "syscalls", target: "namespaces" }],
    recommended_topics: ["syscalls"],
  } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Curriculum", exact: true }).click();

  await expect(page.getByText("System calls · 70%", { exact: true })).toBeVisible();
  await expect(page.getByText("Linux namespaces", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
});

test("student can complete an exam and see independent feedback", async ({ page }) => {
  await page.route("**/api/v1/exam-attempts", (route) => route.fulfill({ json: { attempt_id: "exam-1", concept_id: "namespaces", prompt: "Explain namespace-local PID 1.", hints: 0 } }));
  await page.route("**/api/v1/exam-attempts/exam-1/hints", (route) => route.fulfill({ json: { hints: 1, hint: "Compare host and namespace views." } }));
  await page.route("**/api/v1/exam-attempts/exam-1/submit", (route) => route.fulfill({ json: {
    score_percent: 80,
    feedback: "You distinguished the two views correctly.",
    weight: 0.6,
    misconception_codes: [],
    events: [{ run_id: "exam-run", sequence: 1, type: "agent.completed", agent: "Examiner", payload: { duration_ms: 10, usage: {} } }],
  } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Exam", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  await expect(page.getByText("Explain namespace-local PID 1.")).toBeVisible();
  await expect(page.getByText("Reference:", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "Request a hint" }).click();
  await page.getByLabel("Your explanation").fill("The PID differs between the host and namespace views.");
  await page.getByRole("button", { name: "Submit for independent review" }).click();

  await expect(page.getByText("You distinguished the two views correctly.")).toBeVisible();
  await expect(page.getByText("0.6", { exact: true })).toBeVisible();
  await expect(page.getByRole("button",{name:"Agents and skills"})).toHaveAttribute("aria-expanded","true");
  await expect(page.getByText("Examiner", { exact: true }).last()).toBeVisible();
});

test("progress dashboard loads evidence and saves learning preferences", async ({ page }) => {
  await page.route("**/api/v1/students/local-student/progress?*", (route) => route.fulfill({ json: {
    mastery: { namespaces: { state: "mastered", score: 100, evidence_count: 2 } },
    recommended_topics: ["cgroups"], recurring_misconceptions: [],
    exam_history: [{ id: "exam-1", item_id: "namespaces-model-1", status: "submitted", score: 1, hints: 0 }],
    lab_history: [{ id: "lab-1", lab_id: "namespace-identity", status: "passed", exit_code: 0 }],
  } }));
  await page.route("**/api/v1/students/local-student", (route) => route.fulfill({ json: { id: "local-student", preferences: { detail_level: "deep", visual: true, socratic: true } } }));
  await page.route("**/api/v1/students/local-student/preferences", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    expect(body.visual).toBe(false);
    await route.fulfill({ json: { id: "local-student", preferences: body } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Progress", exact: true }).click();

  await expect(page.getByText("namespaces-model-1")).toBeVisible();
  await expect(page.getByText("namespace-identity", { exact: true })).toBeVisible();
  await page.getByLabel("Generate diagrams").uncheck();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
});

test("lab requires exact-plan approval before showing verifier output", async ({ page }) => {
  const lab = { id: "namespace-identity", concept_id: "namespaces", title: "Inspect namespace identity", objective: "Observe procfs.", image: "busybox:1.37" };
  await page.route("**/api/v1/labs?*", (route) => route.fulfill({ json: { labs: [lab] } }));
  await page.route("**/api/v1/labs/namespace-identity/plans", (route) => route.fulfill({ json: {
    run_id: "lab-1", status: "awaiting_approval", lab: { title: lab.title, objective: lab.objective },
    plan: { args: ["docker", "run", "--rm", "busybox:1.37"], resource_name: "professorai-lab-1", timeout_seconds: 20, external_effects: ["Create and delete the named disposable container"] },
    plan_hash: "abc123", guidance: { summary: "Inspect real namespace identifiers.", expected_observation: "A PID namespace identifier.", learning_prompt: "What changed?" },
    events: [],
  } }));
  await page.route("**/api/v1/lab-runs/lab-1/approval", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    expect(body).toEqual({ approved: true, plan_hash: "abc123" });
    await route.fulfill({ json: { status: "passed", stdout: "PID namespace: pid:[123]", stderr: "", exit_code: 0, verifier: { passed: true, rule: "exit_code == 0" } } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Lab", exact: true }).click();
  await page.getByRole("button", { name: "Prepare lab plan" }).click();

  await expect(page.getByText("docker run --rm busybox:1.37")).toBeVisible();
  await expect(page.getByText("PID namespace: pid:[123]")).toHaveCount(0);
  await page.getByRole("button", { name: "Approve and execute" }).click();
  await expect(page.getByText("Execution passed")).toBeVisible();
  await expect(page.getByText("PID namespace: pid:[123]")).toBeVisible();
});
