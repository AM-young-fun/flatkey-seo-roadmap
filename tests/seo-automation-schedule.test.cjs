const assert = require("node:assert/strict"), { test } = require("node:test");
const fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");
const root = path.resolve(__dirname, ".."), originalLoad = Module._load;
let response = { data: null, error: null, retry() {} };
Module._load = function (name, parent, ...rest) {
  if (name === "./useSeoAnalytics") return { useSeoRead: url => { assert.equal(url, "/api/operations?view=schedule&page=1"); return response; } };
  // Paid review panels have independent data hooks and their own component tests.
  if (name === "./ApprovedKeywordReview") return { ApprovedKeywordReview: () => null };
  if (name === "./ApprovedOtherKeywordReview") return { ApprovedOtherKeywordReview: () => null };
  if (name.endsWith(".module.css")) return new Proxy({}, { get: (_, property) => property === "__esModule" ? false : String(property) });
  return originalLoad.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, parent, ...rest);
};
for (const extension of [".ts", ".tsx"]) require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, file);
const React = require("react"), { renderToStaticMarkup } = require("react-dom/server");
const { automationSchedulePage, readonlyAutomationPlans, automationDate } = require("../src/lib/seo-automation-schedule.ts");
const config = require("../src/lib/data/seo-automation-config.json");
const { configuredAutomationPlans, nextAutomationTime } = require("../src/lib/operations.ts");
const { SeoAutomationSchedule } = require("../src/components/SeoAutomationSchedule.tsx");
const makeStatus = () => ({
  checkedAt: "2026-11-10T08:10:00Z", automationConfigurationVerifiedAt: config.verifiedAt, executionEvidence: "available",
  controls: { enabled: false, emergencyStopped: false, maxRunCostMicros: 0, maxMonthCostMicros: 0, discoveryMaxCostMicros: 0 },
  scheduler: { configured: true, cadence: "每5分钟检查及续跑任务", state: "UNCONFIRMED", lastStartedAt: null, lastCompletedAt: null },
  plans: [
    { id: "rankings", name: "DataForSEO 新词与排名", location: "项目服务器 · Vercel", cadence: "隔周周四 08:00", state: "自动付费未启用", nextAt: "2026-12-03T00:00:00Z", note: "仅按已分配国家查询。" },
    { id: "traffic", name: "五站 GA4 / GSC 与页面台账", location: "GitHub Actions · 服务器采集", cadence: "每日 10:30", state: "服务器定时 · 成功待回执", nextAt: "2026-11-11T02:30:00Z", note: "记录来源日期。" },
    ...configuredAutomationPlans(new Date("2026-11-10T08:10:00Z")),
  ], records: [],
});
const render = () => renderToStaticMarkup(React.createElement(SeoAutomationSchedule));

test("retired executors stay out of current plans while protected automations keep their configured status", () => {
  const plans = configuredAutomationPlans(new Date("2026-11-23T06:00:00Z"));
  const retired = ["seo-09-30", "seo-13-30", "seo-14-30", "seo-15-00", "seo-16-00", "seo-09-00-github-traffic", "seo-09-10-flatkey", "seo-10-00", "seo-10-00-2", "seo-14-00", "seo-16-25", "seo-17-30", "seo-2"];
  for (const id of retired) {
    assert.ok(!config.tasks.some(task => task.id === id), `${id} must not return to the snapshot`);
    assert.ok(!plans.some(plan => plan.id === id));
    assert.ok(!config.verificationScope.includes(id));
  }
  assert.ok(config.tasks.every(task => task.kind === "cron"));
  assert.equal(plans.length, config.tasks.length);
  assert.equal(new Set(plans.map(row => row.id)).size, plans.length);
  for (const id of ["automation-2", "flatkey-5"]) {
    const status = config.tasks.find(task => task.id === id).status;
    assert.ok(["ACTIVE", "PAUSED"].includes(status));
    assert.equal(plans.find(plan => plan.id === id).state.startsWith("配置已启用"), status === "ACTIVE");
  }
  assert.deepEqual(new Set(config.verificationScope), new Set(config.tasks.map(task => task.id)));
});

test("Beijing schedules keep the original slots and show that production and collection can overlap", () => {
  const plans = configuredAutomationPlans(new Date("2026-11-21T00:30:00Z")); // Saturday in Beijing.
  for (const id of ["seo-16-00-ga4-search-console", "seo-18-00", "seo"]) {
    const task = config.tasks.find(task => task.id === id);
    const plan = plans.find(plan => plan.id === id);
    assert.equal(task.workdaysOnly, false);
    assert.match(plan.cadence, task.workdaysOnly ? /^工作日 / : /^每日 /);
    assert.match(plan.note, /\d{2}:\d{2}/);
    assert.doesNotMatch(plan.note, /真实DST/);
    assert.ok(nextAutomationTime(task.rrule, new Date("2026-11-21T00:30:00Z"), "ACTIVE", task.workdaysOnly).startsWith(task.workdaysOnly ? "2026-11-23" : "2026-11-21"), "candidate wakeups are not proof that business work may run");
    assert.equal(plan.nextAt !== null, task.status === "ACTIVE");
  }
  assert.ok(!config.tasks.some(task => task.id === "seo-09-00-github-traffic"));
  assert.equal(config.tasks.find(task => task.id === "flatkey-5").workdaysOnly, true);
  assert.equal(plans.find(plan => plan.id === "flatkey-5").cadence, "工作日 10:15、14:15");
  assert.match(plans.find(plan => plan.id === "flatkey-5").note, /独立页面可并行.*逐项.*结租/);
  assert.match(plans.find(plan => plan.id === "seo-16-00-ga4-search-console").note, /热点由独立任务扫描/);
  assert.match(plans.find(plan => plan.id === "seo-16-00-ga4-search-console").note, /11:00 独立采集/);
  assert.doesNotMatch(plans.find(plan => plan.id === "seo-16-00-ga4-search-console").dependencies.join(" "), /制作/);
  assert.match(plans.find(plan => plan.id === "seo-18-00").dependencies.join(" "), /前序终态回执/);
});

test("Thursday growth review checks the existing quarterly plan without replacing it", () => {
  const plans = configuredAutomationPlans(new Date("2026-11-25T06:00:00Z"));
  const finalization = plans.find(plan => plan.id === "automation");
  const weekly = plans.find(plan => plan.id === "seo-09-30-2");
  for (const [plan, date] of [[finalization, "2026-11-26T06:20:00.000Z"], [weekly, "2026-11-26T08:30:00.000Z"]]) {
    const task = config.tasks.find(task => task.id === plan.id);
    assert.equal(nextAutomationTime(task.rrule, new Date("2026-11-25T06:00:00Z"), "ACTIVE", task.workdaysOnly), date);
    assert.equal(plan.nextAt, task.status === "ACTIVE" ? date : null);
  }
  assert.match(finalization.note, /14:20 增长复盘.*季度计划只核对/);
  assert.doesNotMatch(finalization.dependencies.join(" "), /制作批次交接/);
  assert.match(weekly.note, /排期及采集巡检均有结果后/);
  assert.ok(weekly.dependencies.includes("下周正式计划或明确缺口"));
  assert.doesNotMatch(finalization.name, /周五/);
  assert.match(finalization.dependencies.join(" "), /冻结季度原词/);
});

test("paused paid queries have no advertised next execution; resumed and emergency-stopped states stay separate", () => {
  const status = makeStatus();
  let plans = readonlyAutomationPlans(status);
  assert.equal(plans[0].configurationState, "paused"); assert.equal(plans[0].nextConfiguredAt, null);
  assert.equal(plans[1].executionLocation, "server"); assert.equal(plans[1].configurationState, "unknown");
  assert.equal(plans.filter(plan => plan.executionLocation === "computer").length, require("../src/lib/data/seo-automation-config.json").tasks.length);
  status.controls.enabled = true;
  assert.equal(readonlyAutomationPlans(status)[0].nextConfiguredAt, "2026-12-03T00:00:00Z");
  status.controls.emergencyStopped = true;
  assert.equal(readonlyAutomationPlans(status)[0].nextConfiguredAt, null);
  status.plans.push({ id: "future-source", name: "未知计划", location: "未知", cadence: "未知", state: "未知", nextAt: "invalid", note: "" });
  plans = readonlyAutomationPlans(status);
  assert.equal(plans.at(-1).executionLocation, "unknown"); assert.equal(plans.at(-1).nextConfiguredAt, null);
  assert.equal(automationDate(null), "未核实"); assert.equal(automationDate("invalid"), "未核实");
});

test("schedule renders only the requested page and preserves arrangement groups across pages", () => {
  const status = makeStatus();
  status.plans = status.plans.slice(0, 10);
  for (let i = 1; i <= 4; i++) status.plans.push({ ...status.plans[2], id: `local-${i}`, name: `额外测试任务 ${i}` });
  const first = automationSchedulePage(status, 1), second = automationSchedulePage(status, 2);
  assert.equal(first.rows.length, 10);
  assert.equal(second.rows.length, status.plans.length + 1 - first.rows.length);
  assert.equal(first.total, status.plans.length + 1);
  assert.deepEqual(automationSchedulePage(status, 99), second);
  assert.ok(first.rows.every(row => row.executionLocation === "computer"));
  const rows = [...first.rows, ...second.rows];
  assert.equal(new Set(rows.map(row => row.id)).size, first.total);
  assert.ok(rows.every(row => row.id !== "seo-10-00-2"));
  assert.deepEqual(Object.keys(first.rows[0]).sort(), ["cadence", "configurationState", "executionLocation", "id", "name", "nextConfiguredAt", "note"]);
  response = { ...response, data: first, error: null };
  const firstHtml = render();
  assert.match(firstHtml, /Codex 定时任务/);
  assert.doesNotMatch(firstHtml, /服务器定时任务/);
  assert.match(firstHtml, /第 1 \/ 2 页/);
  assert.match(firstHtml, /任务名称/); assert.match(firstHtml, /频率/); assert.match(firstHtml, /洛杉矶时间/); assert.doesNotMatch(firstHtml,/北京时间/); assert.match(firstHtml, /启停/);
  response = { ...response, data: second, error: null };
  const secondHtml = render();
  assert.match(secondHtml, /第 2 \/ 2 页/);
  assert.match(secondHtml, /Codex 定时任务/); assert.match(secondHtml, /服务器定时任务/);
  assert.match(secondHtml, /隔周周三/); assert.match(secondHtml, /服务器调度检查与续跑/);
  for (const html of [firstHtml, secondHtml]) {
    assert.match(html, /<details[^>]*><summary>洛杉矶时间 · 日期与来源说明<\/summary>/);
    assert.equal(html.match(/<details/g)?.length, 1);
    assert.doesNotMatch(html, /查看费用|查看回执|开启并执行|暂停新的付费提交|采集与调度回执|最近开始|最近完成|<form|role="switch"/);
    assert.doesNotMatch(html, /周五11:30 钉钉周报/);
    assert.equal((html.match(/<button/g) ?? []).length, 3);
  }
});

test("collection state is read-only and contains no continuation entry", () => {
  const data = makeStatus(); data.plans = [data.plans[0]]; data.controls.enabled = true;
  response = { ...response, data: automationSchedulePage(data, 1), error: null };
  assert.equal(response.data.rows.find(row => row.id === "rankings").configurationState, "enabled");
  assert.match(render(), /已启用/);
  assert.doesNotMatch(render(), /付费|费用|暂停新的付费提交|查看本期/);
  data.controls.emergencyStopped = true;
  response = { ...response, data: automationSchedulePage(data, 1), error: null };
  assert.equal(response.data.rows.find(row => row.id === "rankings").configurationState, "paused");
  assert.doesNotMatch(render(), /付费|费用|暂停新的付费提交|查看本期/);
});

test("failed reads do not invent enabled arrangements or zero runs", () => {
  response = { ...response, data: null, error: "数据源暂不可用" };
  const html = render();
  assert.match(html, /任务安排暂时无法读取/);
  assert.doesNotMatch(html, /已启用|服务器定时|已完成 0|0 项|0 次/);
});

test("configuration, verified runs and missing receipts are separate", () => {
  const data = makeStatus();
  data.scheduler.state = "HEALTHY";
  data.records = [{ id: "check:1", name: "线上调度检查", state: "已完成", detail: "付费提交 0 批" }];
  response = { ...response, data: automationSchedulePage(data, 1), error: null };
  assert.match(render(), /本次未读到执行回执/);
  assert.doesNotMatch(render(), /最近一次调度检查已完成|付费提交 0 批|data-state="completed"/);
  data.receipts = ["failed", "partial", "completed", "blocked", "running"].map(outcome => ({
    name: "数据采集", outcome, startedAt: "2026-11-10T07:59:00Z",
    completedAt: outcome === "running" ? null : "2026-11-10T08:00:00Z",
  }));
  response.data = automationSchedulePage(data, 1);
  const html = render();
  assert.match(html, /配置核对/);
  assert.match(html, /下次计划/);
  assert.match(html, /最近执行回执/);
  assert.match(html, /2026-11-09 23:59/);
  assert.match(html, /失败[\s\S]+部分完成[\s\S]+已完成[\s\S]+受阻[\s\S]+执行中/);
  const { configurationOnlyOperationsStatus } = require("../src/lib/operations.ts");
  response.data = automationSchedulePage(configurationOnlyOperationsStatus(new Date("2026-12-16T00:00:00Z")), 1);
  assert.match(render(), /执行记录暂不可读取/);
  assert.doesNotMatch(render(), /已完成 0|data-state="completed"|本次未读到执行回执/);
});

test("the maintenance snapshot preserves the original 11 triggers without scheduling a run", () => {
  const registry = require("../src/lib/data/seo-cycle-registry.json");
  const managed = registry.jobs.map(job => config.tasks.find(t => t.id === job.id));
  assert.equal(new Set(managed).size, 11);
  assert.equal(config.tasks.length, 14);
  assert.ok(config.tasks.every(t => t.status === "PAUSED"));
  assert.equal(managed.filter(t => t.name.startsWith("Flatkey 外链")).length, 2);
  for(const t of managed){
    const daily = ["automation-2", "seo-16-00-ga4-search-console"].includes(t.id);
    assert.equal(t.workdaysOnly,!daily);
    if(daily) assert.match(t.rrule,/^FREQ=DAILY;/);
    else assert.match(t.rrule,/BYDAY=(MO|TU|WE|TH|FR)(,(MO|TU|WE|TH|FR))*(;|$)/);
    const minute=Number(t.rrule.match(/BYMINUTE=(\d+)/)[1]);
    for(const hour of t.rrule.match(/BYHOUR=([\d,]+)/)[1].split(","))assert.ok(Number(hour)*60+minute>=615,t.name);
    const now = new Date("2026-12-31T15:59Z");
    assert.equal(nextAutomationTime(t.rrule,now,t.status,t.workdaysOnly),null);
    const next=nextAutomationTime(t.rrule,now,"ACTIVE",t.workdaysOnly);
    if (daily) assert.ok(next.startsWith("2027-01-01"),t.name);
    else assert.ok(next>="2027-01-04T02:15:00.000Z", t.name);
  }
});

test("cycle directory reconciles every scheduled owner, handoff and shared input once", () => {
  const registry = require("../src/lib/data/seo-cycle-registry.json");
  const { cycleEntries, cycleSummary, cycleDetail } = require("../src/lib/seo-cycles.ts");
  const { SeoCycleDirectory } = require("../src/components/SeoCycleDirectory.tsx");
  const entries = cycleEntries();
  const summary = cycleSummary(entries);
  assert.equal(summary.total,15);
  assert.equal(summary.paused,15);
  assert.equal(summary.unknown,0);
  assert.equal(summary.enabled,0);
  assert.deepEqual(summary.external.map(e => [e.code,e.state]), [["X01","paused"]]);
  assert.equal(new Set(entries.map(e => e.code)).size,16);
  const cycles = new Set(registry.cycles.map(s => s.code));
  assert.equal(cycles.size,12);
  assert.equal(new Set(registry.common.map(r=>r.code)).size,8);
  assert.ok(registry.common.every(r=>r.usage && r.example && r.boundary));
  assert.equal(new Set(registry.handoffs.map(h=>h.code)).size,9);
  assert.equal(new Set(registry.sources.map(s=>s.id)).size,32);
  const jobs = new Set(registry.jobs.map(j=>j.key));
  for (const s of registry.sources) assert.ok(jobs.has(s.job),s.id);
  for (const edge of registry.handoffs)
    for (const code of [...edge.senders,...edge.receivers]) assert.ok(cycles.has(code),code);
  for (const e of entries) if(e.owner) assert.ok(cycles.has(e.owner));
  for (const code of cycles) {
    const detail = cycleDetail(code,entries);
    assert.equal(new Set(detail.entries.map(e=>e.code)).size,detail.entries.length);
    assert.ok(!detail.entries.some(e=>e.code==="X01"));
    if(detail.href.startsWith("/")) assert.ok(fs.existsSync(path.join(root,"src/app",detail.href.split("?")[0],"page.tsx")));
  }
  assert.equal(cycleDetail("unregistered",entries),null);
  const html=renderToStaticMarkup(React.createElement(SeoCycleDirectory,{entries}));
  assert.match(html,/已暂停 15 \/ 15/);
  assert.match(html,/X01 素材导入已暂停/);
  assert.match(html,/博客制作与旧文优化/);
  assert.doesNotMatch(html,/undefined|Invalid Date/);
  const primary = config.tasks.find(t=>t.id===registry.jobs[0].id);
  for (const replacements of [[],[primary,primary],[{...primary,status:"INVALID"}]]) {
    const local={...config,tasks:config.tasks.filter(t=>t!==primary).concat(replacements)};
    assert.equal(cycleSummary(cycleEntries(local)).unknown,1);
  }
});
