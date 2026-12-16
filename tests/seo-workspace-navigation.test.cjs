const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const { workspaceRedirectHref, executionViewRoutes, workTaskHref, workTaskIdFromRoute, workTaskListHref, workPlanTaskFilters, backlinkTaskHref } = require("../src/lib/seo-workspace-routes.ts");

test("only Flatkey backlink reviews return to their own backlink records", () => {
  const task = { id: "task:example-backlink-review", siteDomain: "flatkey.ai" };
  assert.equal(backlinkTaskHref(task), "/backlinks?taskId=task%3Aexample-backlink-review");
  assert.equal(backlinkTaskHref({ ...task, id: "task:example-optimization" }), null);
  assert.equal(backlinkTaskHref({ ...task, siteDomain: "example.org" }), null);
});

test("legacy execution views return to their actionable workspace", () => {
  assert.equal(executionViewRoutes.deliveries, "/deliveries");
  assert.equal(executionViewRoutes.runs, "/automations");
  assert.equal(executionViewRoutes.optimizations, "/pages?panel=optimizations");
  assert.equal(executionViewRoutes.approvals, "/approvals");
});

test("panel redirects retain country, dates, site, page URL and repeated filters", () => {
  const pageUrl = "https://rackrate.org/gpu?name=A%2BB&size=2";
  const target = workspaceRedirectHref("/pages?panel=optimizations", {
    tab: "optimizations", country: "BR", site: "rackrate.org", start: "2026-10-20", end: "2026-11-09",
    compareStart: "2026-09-29", compareEnd: "2026-10-19", week: "2026-11-09", pageUrl,
    status: ["planned", "draft"], omitted: undefined,
  });
  const url = new URL(target, "https://test.invalid");
  assert.equal(url.pathname, "/pages");
  assert.equal(url.searchParams.get("country"), "BR");
  assert.equal(url.searchParams.get("site"), "rackrate.org");
  assert.equal(url.searchParams.get("start"), "2026-10-20");
  assert.equal(url.searchParams.get("compareEnd"), "2026-10-19");
  assert.equal(url.searchParams.get("week"), "2026-11-09");
  assert.equal(url.searchParams.get("pageUrl"), pageUrl);
  assert.deepEqual(url.searchParams.getAll("status"), ["planned", "draft"]);
  assert.equal(url.searchParams.has("tab"), false);
  assert.equal(url.searchParams.has("omitted"), false);
  assert.equal(url.searchParams.get("panel"), "optimizations");
  assert.equal(target.match(/\?/g).length, 1);
});

test("legacy route destination chooses its own panel and cannot be overridden", () => {
  const target = workspaceRedirectHref("/work?panel=traffic", { panel: ["runs", "deliveries"], country: "JP", tab: "runs" });
  const url = new URL(target, "https://test.invalid");
  assert.deepEqual(url.searchParams.getAll("panel"), ["traffic"]);
  assert.equal(url.searchParams.get("country"), "JP");
});

test("empty redirects have no dangling query; approval deep links preserve the ticket", () => {
  assert.equal(workspaceRedirectHref("/work", { tab: "tasks" }), "/work");
  const url = new URL(workspaceRedirectHref(executionViewRoutes.approvals, { tab: "approvals", approvalId: "approval-v2", country: "ES" }), "https://test.invalid");
  assert.equal(url.pathname, "/approvals");
  assert.equal(url.searchParams.get("approvalId"), "approval-v2");
  assert.equal(url.searchParams.get("country"), "ES");
});

test("task detail uses its recorded week and restores the available list filters", () => {
  const detail = new URL(workTaskHref({ id: "task:es", weekStart: "2026-11-09" },
    new URLSearchParams({ week: "current", site: "flatkey.ai", country: "ES", taskType: "optimization", q: "servidor gpu", range: "custom", rangeStart: "2026-11-16", rangeEnd: "2026-11-20", page: "2" })), "https://test.invalid");
  assert.equal(detail.pathname, "/work/task%3Aes");
  assert.equal(workTaskIdFromRoute("task%3Aes"), "task:es");
  assert.equal(workTaskIdFromRoute("task:es"), "task:es");
  assert.equal(detail.searchParams.get("week"), "2026-11-09");
  const list = workTaskListHref(Object.fromEntries(detail.searchParams));
  assert.equal(list, "/work?country=ES&site=flatkey.ai&taskType=optimization&q=servidor+gpu&range=custom&rangeStart=2026-11-16&rangeEnd=2026-11-20&page=2");
  assert.equal(workTaskHref({ id: "task:es" }, new URLSearchParams({ page: "2" })), "/work/task%3Aes?page=2");
});

test("report task links carry the date range the work list reads", () => {
  const filters = workPlanTaskFilters("2026-11-16");
  assert.equal(workTaskListHref(Object.fromEntries(filters)), "/work?range=custom&rangeStart=2026-11-16&rangeEnd=2026-11-22");
});
