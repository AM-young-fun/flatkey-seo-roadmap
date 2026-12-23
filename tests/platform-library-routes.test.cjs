require("./register-ui-modules.cjs");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

// Route dispatch is exercised without starting Next, the collectors or a live database.
const original = Module._load;
let overview, opportunities, library, work, backlinks;
try {
  Module._load = function(name, parent, ...args) {
    if (name === "next/navigation") return { redirect(location) {throw Object.assign(Error("redirect"), {location});} };
    if (name.endsWith(".module.css")) return {};
    if (/^@\/components\/[A-Z]/.test(name)) {
      const component = name.split("/").at(-1);
      return {[component]: component};
    }
    return original.call(this, name, parent, ...args);
  };
  overview = require("../src/app/page.tsx").default;
  opportunities = require("../src/app/opportunities/page.tsx").default;
  library = require("../src/app/library/page.tsx").default;
  work = require("../src/app/work/page.tsx").default;
  backlinks = require("../src/app/backlinks/page.tsx").default;
} finally { Module._load = original; }

const open = (page, params = {}) => page({searchParams:Promise.resolve(params)});
const {workWeekDateRange,seoToday}=require("../src/lib/seo-date-range.ts");
const planWeek = "2026-12-11";
test("overview and directories are default routes, including an archived Friday", async () => {
  for (const params of [{}, {planWeek}]) {
    const dashboard = await open(overview, params);
    assert.equal(dashboard.type, "LibraryOverview");
    assert.equal(dashboard.props.initialWeek, params.planWeek ?? require("../src/lib/library-overview.ts").overviewPeriod().start);
    const keywords = await open(library, params);
    assert.equal(keywords.type, "KeywordLibrary");
    assert.equal(keywords.props.planWeek, params.planWeek);
    for (const [page, view] of [[work,"work"], [backlinks,"backlinks"]]) {
      const board = await open(page, params);
      assert.equal(board.type, "WorkDirectory");
      assert.equal(board.props.view, view);
      assert.equal(board.props.planWeek, params.planWeek??(view==='work'?workWeekDateRange(seoToday()).start:undefined));
    }
  }
});

test("legacy library redirects keep the exact search and market on the standalone library", async () => {
  await assert.rejects(open(opportunities), {location:"/library"});
  await assert.rejects(open(opportunities, {planWeek}), {location:"/library?planWeek="+planWeek});
  const params = {country:"BR", q:"Gemini  preço? + API", planWeek, stage:"pending"};
  let target;
  await assert.rejects(open(opportunities, {view:"library", ...params}), error => {
    target = new URL(error.location, "https://seo.example");
    return true;
  });
  assert.equal(target.origin, "https://seo.example");
  assert.equal(target.pathname, "/library");
  assert.deepEqual(Object.fromEntries(target.searchParams), params);
  const page = await open(library, Object.fromEntries(target.searchParams));
  assert.deepEqual(Object.fromEntries(new URLSearchParams(page.props.initial)), params);
});

test("explicit analysis and keyword records, work filters, notifications and the link ledger remain accessible", async () => {
  for (const params of [{view:"analysis"}, {start:"2026-12-01"}, {end:"2026-12-10"}, {module:"growth"}]) {
    assert.equal((await open(overview, params)).type, "SeoOverview");
  }
  assert.equal((await open(opportunities, {view:"new"})).type, "KeywordGoals");
  assert.equal((await open(opportunities, {details:"keywords"})).type, "KeywordOpportunities");
  assert.equal((await open(opportunities, {keyword:"gemini"})).type, "KeywordDetails");
  assert.equal((await open(opportunities, {tab:"hotspots"})).type, "GrowthTopicWorkspace");
  const oldTasks = await open(work, {taskType:"growth", range:"all"});
  assert.equal(oldTasks.type, "WorkspaceFrame");
  assert.equal(oldTasks.props.children.type, "SeoWorkWorkspace");
  await assert.rejects(open(work, {view:"followups"}), {location:"/results?view=work"});
  await assert.rejects(open(work, {panel:"approvals"}), {location:"/approvals"});
  const record = await open(backlinks, {view:"all", taskId:"original-source"});
  assert.equal(record.type, "BacklinkWorkspace");
  assert.equal(record.props.taskId, "original-source");
  assert.equal((await open(backlinks, {view:"all"})).type, "BacklinkWorkspace");
  assert.equal((await open(backlinks, {section:"unplanned"})).props.initialSection, "unplanned");
});
