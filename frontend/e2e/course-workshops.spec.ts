import { expect, test } from "@playwright/test";
import docker from "../../content/subjects/containers/concepts.json" with { type: "json" };
import kube from "../../content/subjects/kubernetes/concepts.json" with { type: "json" };

test("all Docker and Kubernetes topics open interactive models directly from the outline", async ({ page }) => {
  await page.route("**/api/v1/lessons", route => route.fulfill({json:[]}));
  await page.route("**/api/v1/subjects", route => route.fulfill({json:{subjects:[
    {id:"containers",title:"Docker"}, {id:"kubernetes",title:"Kubernetes"}
  ]}}));
  await page.route("**/api/v1/subjects/*/graph", route => route.fulfill({json:{
    nodes:route.request().url().includes("/kubernetes/") ? kube : docker,
    edges:[], recommended_topics:[]
  }}));
  await page.goto("/");
  for (const pack of [docker,kube]) {
    if (pack === kube) await page.getByLabel("Subject").selectOption("kubernetes");
    for (const topic of pack) {
      await page.locator(".outline-list").getByRole("button",{name:topic.title,exact:true}).click();
      if (topic.id === "k8s-scheduling" || topic.id === "k8s-bin-packing") {
        const lab = page.getByRole("region", { name: "Pod placement simulator" });
        await expect(lab.getByRole("heading")).toHaveCount(3);
        await expect(lab.getByRole("button", { name: topic.id === "k8s-scheduling" ? "Spread" : "Pack" })).toHaveAttribute("aria-pressed", "true");
        await expect(lab.locator(".pod-queue")).toContainText("6 of 6 placed");
        await lab.getByRole("slider", {name:"CPU per pod"}).press("End");
        await expect(lab.locator(".pod-queue")).toContainText("1 of 6 placed");
        continue;
      }
      const experiment=page.locator(".experiment");
      await expect(experiment.getByRole("heading")).toBeVisible();
      await expect(experiment.locator(".model-readout")).toBeVisible();
      if (topic.id === "container-storage") {
        await experiment.getByRole("button",{name:"Write note"}).click();
        await experiment.getByRole("button",{name:"Named volume"}).click();
        await experiment.getByRole("button",{name:"Write note"}).click();
        await experiment.getByRole("button",{name:"Replace container"}).click();
        await expect(experiment.locator(".bench-observations > div").filter({hasText:"Writable layer"})).toContainText("Empty");
        await expect(experiment.locator(".bench-observations > div").filter({hasText:"Named volume"})).toContainText("Note present");
      }
      if (topic.id === "k8s-controllers") {
        await experiment.getByRole("button",{name:"Reconcile one step"}).click();
        await expect(experiment.getByRole("status")).toContainText("Target reached");
        await experiment.getByRole("button",{name:"Remove one Pod"}).click();
        await expect(experiment.getByRole("status")).toContainText("Next step will add");
      }
    }
  }
});
