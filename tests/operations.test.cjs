const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name, parent, ...rest) { return resolve.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, parent, ...rest); };
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const mock = (relative, exports) => { const filename = path.join(root, relative); require.cache[filename] = { id: filename, filename, loaded: true, exports }; };
let calls = 0, session = false;
mock("src/lib/auth.ts", { AUTH_COOKIE_NAME: "seo_rank_auth", isAuthEnabled: () => true, isValidAuthToken: async value => value === "valid-session" });
const headersPath = require.resolve("next/headers");
require.cache[headersPath] = { id: headersPath, filename: headersPath, loaded: true, exports: { cookies: async () => ({ get: () => session ? { value: "valid-session" } : undefined }) } };
mock("src/lib/prisma.ts", { prisma: {
  serpMonitorConfig: { findUnique: async () => { calls++; return { paidEnabled: false, nextDueAt: null }; } },
  dataForSeoConnection: { findUnique: async input => { assert.deepEqual(input.select, { scheduleEnabled: true }); return { scheduleEnabled: false }; } },
  schedulerCheck: { findMany: async () => [] },
  serpMonitorRun: { findMany: async () => [{ id: "existing", scope: "SAMPLE", periodKey: "2026-10-2", periodLabel: "2026年10月第2期", status: "COMPLETED", queryCount: 152, startedAt: new Date("2026-10-16T01:00Z"), completedAt: new Date("2026-10-16T02:00Z") }] },
  dataForSeoRun: { findMany: async () => [] }, weeklyTraffic: { findMany: async () => [] },
  collectorRun:{findMany:async()=>[]},
  seoWorkflowRecord:{findMany:async()=>[]},
} });
const { schedulerState, plannedRankingTime, operationStateLabels, configuredAutomationPlans, nextAutomationTime, deployedSeoSchedulerConfigured } = require("../src/lib/operations.ts");
const automationConfig = require("../src/lib/data/seo-automation-config.json");
const observedNext = (id, whenEnabled) => automationConfig.tasks.find(task => task.id === id).status === "ACTIVE" ? whenEnabled : null;
const { loadOperationsStatus } = require("../src/lib/services/operations.ts");
mock("src/lib/seo-analytics-access.ts", { analyticsLocalPreview: () => false });
const { GET } = require("../src/app/api/operations/route.ts");
test("configured schedule and unfinished heartbeat cannot masquerade as successful execution", () => {
  const now = new Date("2026-10-19T08:00:00Z");
  assert.equal(schedulerState(null, now), "UNCONFIRMED");
  const last = { startedAt: new Date("2026-10-19T07:45:00Z"), completedAt: null, status: "RUNNING" };
  assert.equal(schedulerState(last, now), "UNCONFIRMED");
  assert.equal(schedulerState({ ...last, completedAt: now, status: "COMPLETED" }, now), "HEALTHY");
  assert.equal(schedulerState({ ...last, startedAt: new Date("2026-10-19T06:00:00Z"), completedAt: now, status: "COMPLETED" }, now), "OVERDUE");
  assert.equal(schedulerState({ ...last, status: "NEEDS_REVIEW" }, now), "ERROR");
  const priorRun = { startedAt: new Date("2026-11-16T15:55:00Z"), completedAt: new Date("2026-11-16T15:56:00Z"), status: "COMPLETED" };
  assert.equal(schedulerState(priorRun, new Date("2026-11-17T02:09:59Z")), "HEALTHY");
  assert.equal(schedulerState(priorRun, new Date("2026-11-18T02:09:59Z")), "OVERDUE");
  assert.equal(schedulerState(priorRun, new Date("2026-11-17T03:31:00Z")), "OVERDUE");
  assert.equal(plannedRankingTime(now, null), "2026-10-20T02:30:00.000Z");
  assert.equal(plannedRankingTime(now, new Date("2026-11-03T02:30:00Z")), "2026-11-05T00:00:00.000Z");
  const due = new Date("2026-10-20T02:30:00Z");
  assert.equal(plannedRankingTime(now, due, ["2026-10-20"]), "2026-11-05T00:00:00.000Z");
  assert.equal(due.toISOString(), "2026-10-20T02:30:00.000Z", "displaying the next slot cannot move the unfinished worker cursor");
  assert.equal(plannedRankingTime(now, new Date("2026-11-03T02:30:00Z"), ["2026-10-20"]), "2026-11-05T00:00:00.000Z");
  assert.equal(operationStateLabels.WAITING_FOR_DISCOVERY, "等待新词发现完成");
});
test("operational view reads metadata only and distinguishes online ranking from external collectors", async t => {
  process.env.DATABASE_URL = "postgresql://unused.invalid/operations";
  delete process.env.DATAFORSEO_SERP_PAID_ENABLED; delete process.env.DATAFORSEO_DISCOVERY_PAID_ENABLED;
  t.mock.method(globalThis, "fetch", async () => { throw new Error("opening plans must never call a provider"); });
  const status = await loadOperationsStatus(new Date("2026-10-19T08:00:00Z"));
  assert.equal(status.scheduler.state, "UNCONFIRMED");
  assert.equal(status.scheduler.configured, false, "a deployed empty cron list remains paused even with API capabilities");
  assert.equal(status.plans[0].state, "自动付费未启用");
  assert.equal(status.plans[0].nextAt, "2026-10-20T02:30:00.000Z");
  const localCollection = status.plans.find(row => row.id === "seo-16-00-ga4-search-console");
  assert.equal(localCollection.cadence, "每日 11:00");
  assert.equal(localCollection.location, "Codex · 本机在线执行");
  assert.ok(!status.plans.some(row => row.id === "10-30-seo"));
  const actualPlan = configuredAutomationPlans(new Date("2026-10-19T08:00:00Z")).find(row => row.id === "automation");
  assert.equal(status.plans.find(row => row.id === "automation").state, actualPlan.state);
  assert.equal(status.plans.find(row => row.id === "automation").nextAt, actualPlan.nextAt);
  assert.equal(status.automationConfigurationVerifiedAt, require("../src/lib/data/seo-automation-config.json").verifiedAt);
  assert.match(status.records[0].name, /第1期/);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  for (const secret of ["encryptedCredentials", "LOGIN_PWD", "CRON_SECRET", "rawResponse", "configJson"]) assert.ok(!JSON.stringify(status).includes(secret));
});
test("actual Codex configuration keeps paused tasks unscheduled and first-weekday rules respect weekends", () => {
  const rules = configuredAutomationPlans(new Date("2026-11-10T00:30:00Z"));
  assert.ok(!rules.some(row => row.id === "10-30-seo"));
  assert.ok(!rules.some(row => row.id === "seo-09-30"));
  assert.equal(rules.find(row => row.id === "seo-16-00-ga4-search-console").nextAt, observedNext("seo-16-00-ga4-search-console", "2026-11-10T03:00:00.000Z"));
  assert.equal(rules.find(row => row.id === "seo-18-00").nextAt, observedNext("seo-18-00", "2026-11-10T10:00:00.000Z"));
  assert.equal(rules.find(row => row.id === "automation").nextAt, observedNext("automation", "2026-11-12T06:20:00.000Z"));
  assert.equal(nextAutomationTime("FREQ=DAILY;BYHOUR=16;BYMINUTE=0", new Date("2026-09-18T09:00Z"), "ACTIVE", true), "2026-09-21T08:00:00.000Z");
  assert.ok(!rules.some(row => row.id === "seo-14-30"));
  const afterFriday = configuredAutomationPlans(new Date("2026-11-20T15:16:00Z"));
  assert.equal(afterFriday.find(row => row.id === "flatkey-5").nextAt, observedNext("flatkey-5", "2026-11-23T02:15:00.000Z"));
  assert.ok(!rules.some(row => row.id === "seo-10-00-2"));
  assert.ok(!rules.some(row => row.id === "seo-3"));
  for (const row of rules.filter(row => row.state === "配置已暂停")) assert.equal(row.nextAt, null);
  assert.equal(nextAutomationTime("FREQ=WEEKLY;BYDAY=FR;BYHOUR=16;BYMINUTE=30", new Date("2026-11-10T08:00:00Z"), "ACTIVE"), "2026-11-13T08:30:00.000Z");
  assert.equal(nextAutomationTime("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1;BYHOUR=15;BYMINUTE=0", new Date("2026-10-31T08:00:00Z"), "ACTIVE"), "2026-11-02T07:00:00.000Z");
  assert.equal(nextAutomationTime("FREQ=DAILY;BYHOUR=18;BYMINUTE=0", new Date(), "PAUSED"), null);
});
test("hosted cron display needs both a real deployed scheduler entry and its authentication capability", () => {
  assert.equal(deployedSeoSchedulerConfigured("existing-auth-capability"), false);
  const ordinary = [{ path: "/api/cron/daily-rankings", schedule: "*/5 3-15 * * *" }];
  assert.equal(deployedSeoSchedulerConfigured("existing-auth-capability", ordinary), true);
  assert.equal(deployedSeoSchedulerConfigured(undefined, ordinary), false);
  assert.equal(deployedSeoSchedulerConfigured(" ", ordinary), false);
  assert.equal(deployedSeoSchedulerConfigured("existing-auth-capability", [{ path: "/api/cron/daily-rankings?window=opening", schedule: "10-59/5 2 * * *" }]), true);
  for (const entry of [{ path: "/api/other", schedule: "* * * * *" }, { path: "/api/cron/daily-rankings", schedule: " " }, { path: "https://external.test/api/cron/daily-rankings", schedule: "* * * * *" }]) assert.equal(deployedSeoSchedulerConfigured("existing-auth-capability", [entry]), false);
});
test("operations API needs a real session; denied reads never touch the database", async () => {
  calls = 0; session = false;
  assert.equal((await GET(new Request("https://platform.example/api/operations"))).status, 401); assert.equal(calls, 0);
  session = true;
  const response = await GET(new Request("https://platform.example/api/operations"));
  assert.equal(response.status, 200); assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.ok((await response.json()).records.length > 0);
});

test("schedule API paginates configuration independently of provider operations", async t => {
  const { prisma } = require("../src/lib/prisma.ts");
  for (const source of [prisma.serpMonitorRun, prisma.dataForSeoRun, prisma.weeklyTraffic, prisma.collectorRun]) {
    t.mock.method(source, "findMany", async () => assert.fail("schedule only needs configuration"));
  }
  t.mock.method(globalThis, "fetch", async () => assert.fail("schedule must not call providers"));
  session = true;
  const url = "https://platform.example/api/operations?view=schedule&page=";
  const [first, second] = await Promise.all([1, 2].map(async page => {
    const response = await GET(new Request(url + page));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    const data = await response.json();
    assert.equal(data.executionEvidence, "available");
    assert.equal(data.page, page);
    assert.equal(data.records, undefined);
    assert.deepEqual(data.receipts, []);
    assert.equal(data.configurationVerifiedAt, automationConfig.verifiedAt);
    assert.equal(data.controls, undefined);
    return data;
  }));
  const rows = [...first.rows, ...second.rows];
  for (let page = 3; page <= first.pageCount; page++) rows.push(...(await (await GET(new Request(url + page))).json()).rows);
  assert.equal(first.rows.length, 10);
  assert.equal(first.total, automationConfig.tasks.length + 2);
  assert.equal(first.total, rows.length);
  assert.equal(new Set(rows.map(row=>row.id)).size, first.total);
  assert.equal(rows.filter(row=>row.name.startsWith("Flatkey 外链")).length, 2);
  assert.equal(rows.find(row => row.id === "rankings").configurationState, "paused");
  assert.equal((await GET(new Request(url + "0"))).status, 400);
  assert.equal((await GET(new Request(url + "1&page=2"))).status, 400);
});

test("the rescheduled DataForSEO metadata displays 16:00 while a paused schedule remains unconfigured", async t => {
  const { prisma } = require("../src/lib/prisma.ts");
  const { readonlyAutomationPlans } = require("../src/lib/seo-automation-schedule.ts");
  const config = { paidEnabled: false, authorizationVersion: 0, nextDueAt: new Date("2026-12-03T02:10:00Z"), maxRunCostMicros: 123000, maxMonthCostMicros: 456000 };
  t.mock.method(prisma.serpMonitorConfig, "findUnique", async () => structuredClone(config));
  t.mock.method(globalThis, "fetch", async () => assert.fail("metadata reads must not call the provider"));
  const status = await loadOperationsStatus(new Date("2026-11-20T02:00:00Z"));
  const ranking = readonlyAutomationPlans(status).find(row => row.id === "rankings");
  assert.equal(ranking.cadence, "隔周周四 16:00");
  assert.equal(ranking.nextAt, "2026-12-03T08:00:00.000Z");
  assert.equal(ranking.configurationState, "paused"); assert.equal(ranking.nextConfiguredAt, null);
  assert.equal(status.controls.enabled, false);
  assert.equal(status.controls.maxRunCostMicros, config.maxRunCostMicros); assert.equal(status.controls.maxMonthCostMicros, config.maxMonthCostMicros);
  assert.equal(config.nextDueAt.toISOString(), "2026-12-03T02:10:00.000Z");
});

test("an advanced unfinished round is separate from the next automatic date", async t => {
  const {prisma} = require("../src/lib/prisma.ts");
  const due = new Date("2026-10-20T02:30:00Z");
  t.mock.method(prisma.serpMonitorConfig, "findUnique", async () => ({paidEnabled:true,authorizationVersion:1,nextDueAt:due}));
  t.mock.method(prisma.dataForSeoConnection, "findUnique", async () => ({scheduleEnabled:true}));
  t.mock.method(prisma.dataForSeoRun, "findMany", async input => {
    assert.equal(input.where.siteDomain, "flatkey.ai");
    return ["US","JP","ES","BR"].map(region => ({requestId:`discovery-2026-10-20-flatkey-ai-${region}`,siteDomain:"flatkey.ai",status:"COMPLETED",createdAt:new Date("2026-10-19T07:00Z"),completedAt:new Date("2026-10-19T07:10Z")}));
  });
  const result = await loadOperationsStatus(new Date("2026-10-19T08:00Z"));
  assert.equal(result.plans[0].nextAt, "2026-11-05T00:00:00.000Z");
  assert.match(result.plans[0].currentExecution, /4\/4 国已完成，实际排名待开始/);
  assert.equal(result.controls.discoveryMaxCostMicros, 528000);
  assert.equal(due.toISOString(), "2026-10-20T02:30:00.000Z");
});

test("local collection metadata displays partial coverage and keeps historical GitHub records", async t => {
 const {prisma}=require("../src/lib/prisma.ts"),{collectionReceipt}=require("../scripts/server-seo-receipt.cjs");
 const {record}=collectionReceipt({runId:"123",sha:"a".repeat(40),startedAt:"2026-11-11T08:00:00Z",completedAt:"2026-11-11T08:10:00Z",result:{imported:20,expected:21,missing:0,failures:0,unavailable:1,windows:[]}});
 const local = { ...record, id: "local-seo-collection-test", owner: "Codex · 本机" };
 t.mock.method(prisma.seoWorkflowRecord,"findMany",async()=>[
  {payload:{...local,version:1,updatedAt:local.completedAt,recordedAt:local.completedAt}},
  {payload:{...record,version:1,updatedAt:record.completedAt,recordedAt:record.completedAt}},
  {payload:null}
 ]);
 const status=await loadOperationsStatus(new Date("2026-11-11T09:00:00Z"));
 assert.equal(status.records.find(row=>row.id===local.id).name,"Codex · 五站本机采集");
 assert.equal(status.records.find(row=>row.id===record.id).name,"GitHub Actions · 五站采集");
 assert.match(status.plans.find(row=>row.id==="seo-16-00-ga4-search-console").currentExecution,/部分完成/);
});

test("backlink submissions and status reviews use separate weekday schedules", () => {
  const plans = configuredAutomationPlans(new Date("2026-12-16T04:00:00Z"));
  const submissions = plans.find(p => p.id === "efc7ab09-9b15-4a7e-869b-a3379227e21d");
  const reviews = plans.find(p => p.id === "dde28eb9-940c-44b7-94aa-e7c9516733f5");
  assert.equal(submissions.name, "Flatkey 外链 · 工作日扫描与免费投稿");
  assert.match(submissions.note, /每周首个工作日.*补查缺口.*仅对本轮开始前用户已批准的具体表单逐条投稿.*新增候选与付费送审.*日常发现单列/);
  assert.equal(submissions.cadence, "工作日 10:35");
  assert.equal(submissions.nextAt, observedNext(submissions.id,"2026-12-17T02:35:00.000Z"));
  assert.equal(reviews.name, "Flatkey 外链 · 工作日状态检查、回访验收与复盘");
  assert.match(reviews.note, /全部来源.*人工终验.*已上线链接.*无变化也记录复盘/);
  assert.equal(reviews.cadence, "工作日 10:50");
  assert.equal(reviews.nextAt, observedNext(reviews.id,"2026-12-17T02:50:00.000Z"));
});

test("displayed slots and predictions stay synchronized across Shanghai weekdays and month ends", () => {
  const { automationCadence } = require("../src/lib/operations.ts");
  const cases = [
    ["FREQ=DAILY;BYHOUR=20,8,16,12,16;BYMINUTE=0;BYSECOND=0", "每日 08:00、12:00、16:00、20:00", "2026-12-16T04:00Z", "2026-12-16T08:00:00.000Z"],
    ["FREQ=DAILY;BYHOUR=8,12,16,20;BYMINUTE=0", "每日 08:00、12:00、16:00、20:00", "2026-12-16T12:00Z", "2026-12-17T00:00:00.000Z"],
    ["FREQ=DAILY;BYHOUR=19;BYMINUTE=30", "每日 19:30", "2026-12-16T11:29:59Z", "2026-12-16T11:30:00.000Z"],
    ["FREQ=WEEKLY;BYDAY=WE;BYHOUR=15;BYMINUTE=0", "周三 15:00", "2026-12-16T07:00:00Z", "2026-12-23T07:00:00.000Z"],
    ["FREQ=WEEKLY;BYDAY=TH;BYHOUR=16,17;BYMINUTE=30", "周四 16:30、17:30", "2026-12-17T08:30Z", "2026-12-17T09:30:00.000Z"],
    ["RRULE:FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=00", "每月 1 日 09:00", "2026-12-31T16:00:00Z", "2027-01-01T01:00:00.000Z"],
    ["FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0", "每月 1 日 09:00", "2027-01-01T01:00:00Z", "2027-02-01T01:00:00.000Z"],
    ["FREQ=MONTHLY;BYMONTHDAY=31;BYHOUR=9;BYMINUTE=0", "每月 31 日 09:00", "2027-01-31T01:00:00Z", "2027-03-31T01:00:00.000Z"],
  ];
  for (const [rule, text, now, expected] of cases) {
    assert.equal(automationCadence(rule), text);
    assert.equal(nextAutomationTime(rule, new Date(now), "ACTIVE"), expected);
    assert.equal(nextAutomationTime(rule, new Date(now), "PAUSED"), null);
  }
  for (const body of ["FREQ=MONTHLY;BYMONTHDAY=32", "FREQ=WEEKLY", "FREQ=DAILY;INTERVAL=2",
    "FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=MO", "FREQ=DAILY;BYSECOND=1", "FREQ=DAILY;BYHOUR=10"]) {
    const rule = body + ";BYHOUR=9;BYMINUTE=0";
    assert.equal(automationCadence(rule), "时段待核实");
    assert.equal(nextAutomationTime(rule, new Date(), "ACTIVE"), null);
  }
});

test("schedule receipts expose validated states only, not workflow text, IDs or guessed successes", async t => {
  const { loadAutomationSchedulePage } = require("../src/lib/services/operations.ts");
  const { prisma } = require("../src/lib/prisma.ts");
  const { record } = require("../scripts/server-seo-receipt.cjs").collectionReceipt({
    runId: "125", sha: "a".repeat(40), startedAt: "2026-12-14T01:00:00Z", completedAt: "2026-12-14T01:01:00Z",
    result: { imported: 20, expected: 20, missing: 0, failures: 0, unavailable: 0, windows: [] },
  });
  t.mock.method(prisma.seoWorkflowRecord, "findMany", async query => {
    assert.deepEqual(query.select, { payload: true });
    assert.equal(query.where.kind, "run");
    return [
      { payload: { ...record, version: 1, nextAction: "PRIVATE_NOTES" } },
      { payload: { ...record, id: "failed", status: "failed", failureReason: "PRIVATE_FAILURE" } },
      { payload: { ...record, id: "partial", status: "partial", coverage: "partial", failureReason: "PRIVATE_FAILURE" } },
      { payload: { ...record, id: "missing", completedAt: null } },
      { payload: { ...record, id: "bad-clock", completedAt: "2026-12-14T00:00:00Z" } },
    ];
  });
  t.mock.method(prisma.schedulerCheck, "findMany", async query => {
    assert.deepEqual(query.select, { startedAt: true, completedAt: true, status: true });
    return [{ startedAt: new Date("2026-12-14T02:59Z"), completedAt: null, status: "COMPLETED" }];
  });
  const data = await loadAutomationSchedulePage(1, new Date("2026-12-16T00:00:00Z"));
  assert.deepEqual(data.receipts.map(row => row.outcome), ["unverified", "completed", "failed", "partial"]);
  assert.equal(data.executionEvidence, "partial");
  assert.match(data.evidenceNote, /未通过校验/);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE_|server-collection-125|github.com|costMicros|project_id|cwds|evidence\W/);
});

test("a failed receipt source preserves independent reads and the actual configuration", async t => {
  const { loadAutomationSchedulePage } = require("../src/lib/services/operations.ts");
  const { prisma } = require("../src/lib/prisma.ts");
  t.mock.method(prisma.seoWorkflowRecord, "findMany", async () => { throw Error("PRIVATE_FAILURE"); });
  const checks = t.mock.method(prisma.schedulerCheck, "findMany", async () => [
    { startedAt: new Date("2026-12-14T01:00Z"), completedAt: null, status: "FAILED" },
  ]);
  const partial = await loadAutomationSchedulePage(1);
  assert.equal(partial.executionEvidence, "partial");
  assert.equal(partial.receipts[0].outcome, "failed");
  assert.doesNotMatch(JSON.stringify(partial), /PRIVATE_FAILURE/);
  checks.mock.mockImplementation(async () => { throw Error("missing"); });
  const unavailable = await loadAutomationSchedulePage(1);
  assert.equal(unavailable.executionEvidence, "unavailable");
  const snapshot = require("../src/lib/data/seo-automation-config.json");
  const local = unavailable.rows.filter(r => snapshot.verificationScope.includes(r.id));
  assert.ok(local.length > 0);
  for (const row of local) {
    const task = snapshot.tasks.find(t => t.id === row.id);
    assert.equal(row.configurationState, task.status === "ACTIVE" ? "enabled" : "paused");
    if (task.status === "PAUSED") assert.equal(row.nextConfiguredAt, null);
  }
  assert.deepEqual(unavailable.receipts, []);
});
