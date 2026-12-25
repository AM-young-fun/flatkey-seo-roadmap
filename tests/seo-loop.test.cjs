const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

let loggedIn, directory, records, origin;
const prisma = {
  seoWorkflowRecord: {
    async findUnique({ where }) {
      const row = records.get(where.key);
      assert.ok(["seo_loop", "seo_loop_rankings"].includes(where.kind));
      return row && structuredClone(row);
    },
    async createMany({ data, skipDuplicates }) {
      assert.ok(skipDuplicates);
      assert.equal(data.kind, "seo_loop");
      assert.equal(data.siteDomain, "flatkey.ai");
      if (records.has(data.key)) return { count: 0 };
      records.set(data.key, structuredClone(data));
      return { count: 1 };
    },
    async updateMany({ where, data }) {
      const row = records.get(where.key);
      assert.equal(where.kind, "seo_loop");
      if (row.version !== where.version) return { count: 0 };
      Object.assign(row, structuredClone(data));
      return { count: 1 };
    },
    async upsert({ where, create, update }) {
      assert.equal(create.kind, "seo_loop_rankings");
      const row = records.get(where.key);
      records.set(where.key, row ? { ...row, ...update } : structuredClone(create));
    },
    async deleteMany({ where }) {
      assert.equal(where.kind, "seo_loop_rankings");
      records.delete(where.key);
    },
    async count({ where }) {
      assert.equal(where.status, "unread");
      const recent = await this.findMany({ where });
      return recent.filter(row => row.status === "unread").length;
    },
    async findMany({ where }) {
      if (where.kind === "seo_loop") {
        return [...records.values()].filter(row => row.kind === where.kind
          && row.recordId >= where.recordId.gte && row.recordId < where.recordId.lt
          && (!where.payload || Object.keys(row.payload.decisions).length > 0));
      }
      assert.equal(where.kind, "task");
      assert.equal(where.siteDomain, "flatkey.ai");
      return where.recordId.in.filter(id => id !== "missing").map(recordId => ({
        recordId, payload: { title: "原任务", deletedAt: recordId === "removed" ? "2026-12-16" : null },
      }));
    },
  },
  async $transaction(fn) { return fn(this); },
  async $queryRaw(strings, kind, site, rankings, limit) {
    assert.equal(kind, "seo_loop");
    assert.equal(site, "flatkey.ai");
    assert.match(strings.join("?"), /LIMIT /);
    assert.equal(limit, rankings ? 1 : 30);
    return [...records.values()].filter(row => row.kind === kind && (!rankings || row.payload.rankingsHash))
      .slice(0, limit).map(row => structuredClone(row));
  },
};
const originalLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "next/headers") return { cookies: async () => ({ get: () => undefined }) };
  if (name === "./auth" || name === "@/lib/auth") return { AUTH_COOKIE_NAME: "test-session", isAuthEnabled: () => true, isValidAuthToken: async () => loggedIn };
  if (name === "@/lib/prisma") return { prisma };
  if (name.startsWith("@/")) return originalLoad.call(this, path.resolve(__dirname, "../src", name.slice(2)) + ".ts", ...args);
  return originalLoad.call(this, name, ...args);
};
require.extensions[".ts"] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);
const { GET, POST } = require("../src/app/api/seo/loop/route.ts");
const { proxy } = require("../src/proxy.ts");
const { NextRequest } = require("next/server");
Module._load = originalLoad;

const keys = ["NODE_ENV", "SEO_PREVIEW_UPSTREAM_TOKEN", "SEO_LOOP_PREVIEW_DIR", "DATABASE_URL", "VERCEL_ENV", "RANKING_IMPORT_SECRET"];
const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
const token = "local-test-collector-only";
const bearer = { authorization: "Bearer " + token };
const site = "https://workspace.invalid";
const local = "http://localhost:3204";
beforeEach(async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-16T08:00:00Z") });
  records = new Map();
  loggedIn = false;
  directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "seo-loop-"));
  origin = local;
  process.env.NODE_ENV = "development";
  process.env.SEO_LOOP_PREVIEW_DIR = directory;
  process.env.SEO_PREVIEW_UPSTREAM_TOKEN = "local-preview";
  process.env.RANKING_IMPORT_SECRET = token;
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL_ENV;
});
afterEach(async () => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await fs.promises.rm(directory, { recursive: true, force: true });
});
function production() {
  process.env.NODE_ENV = "production";
  origin = site;
}
const get = (headers = {}, query = "") => GET(new Request(origin + "/api/seo/loop" + query, { headers }));
const send = (command, headers = { origin }) => POST(new Request(origin + "/api/seo/loop", {
  method: "POST", headers, body: JSON.stringify(command),
}));
const url = "https://flatkey.ai/es/blog/token";
const action = { id: "act-1", title: "核对原页", reason: "CTR 下降", next: "检查搜索摘要", url, kind: "ctr", taskId: null };
const ranking = { keyword: "token", market: "ES", url, rank: null, position: 7.5,
  impressions: 32, clicks: 0, source: "GSC", checkedAt: null, prior: null };
const id = "seo-loop-20261216";
const base = { id, day: "2026-12-16", title: "日报", summary: "流量复核", window: "12/9–12/15",
  sections: [{ title: "观察", body: "保留证据" }], actions: [action] };
const publish = (data = {}) => send({ action: "publish", report: { ...base, ...data } }, bearer);
const decision = { action: "decision", id, version: 1, actionId: action.id, decision: "done", note: "原页已核，回执 qa-1216" };
const read = { action: "read", id, version: 1, read: true };

for (const mode of ["preview", "production"]) {
  test("weekly compare-and-set protects a decision made after preview in " + mode, async () => {
    if (mode === "production") { production(); loggedIn = true; }
    const key = "seo-loop-20261217-weekly-review";
    const report = { ...base, id: key, day: "2026-12-17", window: "2026-12-18 – 2026-12-24" };
    const record = (expectedVersion, body = report) => send({action:"publish", expectedVersion, report:body}, bearer);
    assert.equal((await record(1)).status, 409);
    assert.deepEqual(await (await record(0)).json(), {id:key, version:1, changed:true});
    assert.equal((await record(0)).status, 409);
    assert.equal((await send({...decision,id:key})).status, 200);
    assert.equal((await record(1,{...report,title:"new draft"})).status, 409);
    const old = (await (await get(bearer, "?archive=1&reportId=" + key)).json()).reports[0];
    assert.equal(old.title, report.title);
    assert.equal(old.decisions[action.id].note, decision.note);
    assert.deepEqual(await (await record(2)).json(), {id:key,version:2,changed:false});
    assert.deepEqual(await (await record(2,{...report,title:"rechecked"})).json(), {id:key,version:3,changed:true});
    const next = (await (await get(bearer, "?archive=1&reportId=" + key)).json()).reports[0];
    assert.equal(next.decisions[action.id].note, decision.note);
    assert.equal(next.title,"rechecked");
  });
}

test("only an unambiguous weekly report can use the guarded publish command", async () => {
  const report = { ...base, id: "seo-loop-20261217-weekly",day:"2026-12-17",window:"2026-12-18 – 2026-12-24" };
  const record = (report,expectedVersion=0) => send({action:"publish", expectedVersion, report},bearer);
  for(const value of [-1,1.5,null,"0"]) assert.equal((await record(report,value)).status,400);
  for(const value of [base,{...report,rankings:[ranking]}, {...report,id:report.id+"-part-1"},
    {...report,id:report.id+"-review-copy"}, {...report,day:base.day,id:id+"-weekly"}]) {
    assert.equal((await record(value)).status,400);
  }
  assert.equal((await record({...report,id:report.id+"-part-2"})).status,200);
  assert.equal((await record(report)).status,200);
  assert.equal((await publish()).status,200);
});

test("only one concurrent writer can advance the same weekly version",async()=>{
  production();
  const report = { ...base,id:"seo-loop-20261217-weekly",day:"2026-12-17",window:"2026-12-18 – 2026-12-24" };
  const post = (title,expectedVersion) => send({action:"publish",expectedVersion,report:{...report,title}},bearer);
  assert.equal((await post("first",0)).status,200);
  const pair = await Promise.all([post("a",1),post("b",1)]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  assert.equal(records.size,1);
  assert.equal([...records.values()][0].version,2);
});

test("guard every review part produced by the original 60-action splitter",async()=>{
  production();
  const prefix="seo-loop-20261217-weekly-review-part-";
  const record=n=>send({action:"publish",expectedVersion:0,report:{...base,id:prefix+n,
    day:"2026-12-17",window:"2026-12-17 17:30 · 2026-12-18 – 2026-12-24"}},bearer);
  for(const n of [2,10,100]){
    assert.equal((await record(n)).status,200);
    assert.equal((await record(n)).status,409);
  }
  for(const n of ["0","1","01","2-copy","2-part-3"])assert.equal((await record(n)).status,400);
  assert.equal(records.size,3);
});

test("reject stale, reversed and missing planning intervals before creating a report",async()=>{
  const report={...base,id:"seo-loop-20261231-weekly",day:"2026-12-31"};
  const record=window=>send({action:"publish",expectedVersion:0,report:{...report,window}},bearer);
  for(const interval of ["2026-12-25 – 2026-12-31","2027-01-07 – 2027-01-01","2027-01-01","2027-01-01 – 2027-01-08"])
    assert.equal((await record(interval)).status,400);
  assert.equal((await record("2027-01-01 – 2027-01-07")).status,200);
});

test("a reviewed action cannot be dropped or reassigned even on a matching version",async()=>{
  production();loggedIn=true;
  const key="seo-loop-20261217-weekly-review";
  const report={...base,id:key,day:"2026-12-17",window:"2026-12-18 – 2026-12-24"};
  const record=(actions,expectedVersion)=>send({action:"publish",expectedVersion,report:{...report,actions}},bearer);
  assert.equal((await record([action],0)).status,200);
  assert.equal((await send({...decision,id:key})).status,200);
  for(const actions of [[],[{...action,id:"another"}],[{...action,reason:"different evidence"}]]){
    assert.equal((await record(actions,2)).status,409);
  }
  assert.equal((await record([action,{...action,id:"another"}],2)).status,200);
  const next=(await (await get(bearer,"?archive=1&reportId="+key)).json()).reports[0];
  assert.equal(next.decisions[action.id].note,decision.note);
  assert.equal(next.version,3);
});

test("proxy forwards just the intended loop path to a handler enforcing roles and same origin", async () => {
  production();
  for (const method of ["GET", "POST"]) {
    const response = await proxy(new NextRequest(site + "/api/seo/loop", { method, headers: bearer }));
    assert.equal(response.headers.get("x-middleware-next"), "1");
  }
  assert.equal((await proxy(new NextRequest(site + "/api/seo/loop/sub", { headers: bearer }))).status, 401);
  assert.equal((await get()).status, 401);
  assert.equal((await get(bearer)).status, 200);
  assert.equal((await get({ ...bearer, origin })).status, 403);
  assert.equal((await send(read, bearer)).status, 403);
  assert.equal((await send(decision, bearer)).status, 403);
  loggedIn = true;
  assert.equal((await get({ authorization: "Bearer invalid" })).status, 403);
  assert.equal((await get({ "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await send(read, {})).status, 403);
  assert.equal((await send(read, { origin: "https://other.invalid" })).status, 403);
  assert.equal((await send({ action: "publish", report: base })).status, 403);
  process.env.VERCEL_ENV = "preview";
  assert.equal((await publish()).status, 403);
  assert.equal(records.size, 0);
});

test("preview collector reads back identical data without touching DB, preserving manual decisions on retries", async () => {
  assert.deepEqual(await (await publish()).json(), { id, version: 1, changed: true });
  const response = await get(bearer);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { unread: 1, reports: [{ ...base, read: false, version: 1, decisions: {} }] });
  assert.equal((await send({ ...decision, actionId: "no-such-id" })).status, 404);
  for (const status of ["follow", "observe", "done"]) {
    assert.equal((await send({ ...decision, decision: status, note: "  " })).status, 400);
  }
  const done = { [action.id]: { decision: "done", note: decision.note } };
  assert.deepEqual((await (await send(decision)).json()).reports[0].decisions, done);
  assert.equal((await send(read)).status, 409);
  assert.equal((await (await send({ ...read, version: 2 })).json()).unread, 0);
  assert.deepEqual(await (await publish()).json(), { id, version: 3, changed: false });
  assert.deepEqual(await (await get({}, "?count=1")).json(), { unread: 0 });
  assert.equal((await publish({ summary: "修正对比窗口" })).status, 200);
  const updated = await (await get()).json();
  assert.deepEqual(updated.reports[0].decisions, done);
  assert.equal(updated.reports[0].read, false);
  assert.equal(updated.reports[0].version, 4);
  assert.equal((await publish({ actions: [{ ...action, reason: "观察目标变更" }] })).status, 200);
  assert.deepEqual((await (await get()).json()).reports[0].decisions, {});
  assert.equal(records.size, 0);
  const file = path.join(directory, "reports.json");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8"))[0].version, 5);
  fs.writeFileSync(file, "{");
  assert.equal((await publish()).status, 503);
  assert.equal(fs.readFileSync(file, "utf8"), "{");
});

test("database guard checks original task IDs, optimistic locking, count and role separation", async () => {
  production();
  loggedIn = true;
  for (const taskId of ["missing", "removed"]) {
    assert.equal((await publish({ actions: [{ ...action, taskId }] })).status, 400);
  }
  assert.equal(records.size, 0);
  const change = { actions: [{ ...action, taskId: "task-original" }] };
  assert.equal((await publish(change)).status, 200);
  const concurrent = await Promise.all([send(read), send(decision)]);
  assert.deepEqual(concurrent.map(value => value.status).sort(), [200, 409]);
  assert.deepEqual(await (await publish(change)).json(), { id, version: 2, changed: false });
  const result = await (await get(bearer)).json();
  assert.equal(result.reports[0].version, 2);
  assert.deepEqual(await (await get(bearer, "?count=1")).json(), { unread: result.unread });
  assert.equal(records.size, 1);
});

test("accepts full-sized ranking list and multiple issues but returns only latest available ranking in last 30", async () => {
  const rankings = Array.from({ length: 13912 }, (_, i) => ({ ...ranking, keyword: "token " + i }));
  for (let i = 1; i < 30; i++) {
    const day = "2026-11-" + String(i).padStart(2, "0");
    const update = { id: "seo-loop-" + day.replaceAll("-", ""), day };
    if (i === 28) update.rankings = [ranking];
    assert.equal((await publish(update)).status, 200);
  }
  assert.equal((await publish({ id: id + "-weekly", rankings })).status, 200);
  assert.equal((await publish({ id: id + "-alert-1" })).status, 200);
  assert.equal((await publish({ id: id + "-alert-2" })).status, 200);
  const result = await (await get()).json();
  assert.equal(result.unread, 32);
  assert.equal(result.reports.length, 30);
  assert.equal(result.reports.filter(report => "rankings" in report).length, 1);
  assert.deepEqual(result.reports.find(report => report.id === id + "-weekly").rankings, rankings.slice(0, 1500));
  const full = await (await get(bearer, "?rankings=1")).json();
  assert.equal(full.reports.length, 1);
  assert.equal(full.unread, 32);
  assert.deepEqual(full.reports[0].rankings, rankings);
  assert.ok(fs.statSync(path.join(directory, "reports.json")).size < 65536);
  assert.equal(result.reports.at(-1).day, "2026-11-03");
  assert.deepEqual(await (await get(bearer, "?count=1")).json(), { unread: 32 });
  const archive = await (await get({}, "?archive=1")).json();
  assert.equal(archive.reports.length, 32);
  assert.equal(archive.unread, 32);
  assert.ok(archive.reports.every(report => !("rankings" in report)));
});

test("rejects invalid dates, lengths, URLs, payloads and duplicate action IDs", async () => {
  for (const data of [
    { day: "2026-12-15" }, { id: "seo-loop-20261216/a" }, { summary: "a".repeat(501) },
    { sections: Array(21).fill(base.sections[0]) }, { sections: [{ title: "X", body: "a".repeat(1001) }] },
    { actions: [action, action] }, { actions: [{ ...action, id: "__proto__" }] }, { read: true },
    { actions: Array.from({ length: 61 }, (_, i) => ({ ...action, id: String(i) })) },
    { rankings: [{ ...ranking, rank: 0 }] },
    { rankings: [{ ...ranking, url: "https://flatkey.ai@evil.invalid/" }] },
    ...["http://flatkey.ai/", "https://flatkey.ai.evil.invalid/path", "javascript:alert(1)", url + "\\x"]
      .map(url => ({ actions: [{ ...action, url }] })),
  ]) assert.equal((await publish(data)).status, 400);
  const { seoLoopRankingsSchema } = require("../src/lib/seo-loop.ts");
  assert.equal(seoLoopRankingsSchema.safeParse(Array(20001).fill(ranking)).success, false);
  assert.equal((await publish({ summary: "x".repeat(3800000) })).status, 413);
  assert.deepEqual(await (await get()).json(), { unread: 0, reports: [] });
});

test("separate ranking records are not included in counts or rewritten by human decisions", async () => {
  production();
  loggedIn = true;
  const rankings = Array(1600).fill(ranking);
  assert.equal((await publish({ rankings })).status, 200);
  const key = "seo_loop_rankings:" + id;
  assert.equal(records.size, 2);
  assert.equal(records.get("seo_loop:" + id).payload.report.rankings, undefined);
  assert.equal(records.get(key).payload.length, rankings.length);
  assert.equal((await (await get()).json()).reports[0].rankings.length, 1500);
  assert.deepEqual((await (await get(bearer, "?rankings=1")).json()).reports[0].rankings, rankings);
  assert.deepEqual(await (await get({}, "?count=1")).json(), { unread: 1 });
  assert.equal((await send(decision)).status, 200);
  assert.equal(records.get(key).version, 1);
  assert.deepEqual(await (await publish({ rankings })).json(), { id, version: 2, changed: false });
  assert.equal((await publish({ rankings: [{ ...ranking, rank: 8 }] })).status, 200);
  assert.equal(records.get(key).version, 3);
  const updated = await (await get(bearer, "?rankings=1")).json();
  assert.equal(updated.reports[0].decisions[action.id].decision, "done");
  assert.equal(updated.reports[0].rankings[0].rank, 8);
  assert.equal((await publish()).status, 200);
  assert.equal(records.has(key), false);
  assert.deepEqual(await (await get(bearer, "?rankings=1")).json(), { unread: 1, reports: [] });
});

for (const mode of ["preview", "database"]) {
  test(mode + " archive and carry-over respect issue identity, evidence changes and explicit resets", async () => {
    if (mode === "database") { production(); loggedIn = true; }
    const issue = day => ({ id: "seo-loop-" + day.replaceAll("-", ""), day });
    const older = issue("2026-08-18");
    const inRange = issue("2026-08-19");
    await publish(older);
    await publish(inRange);
    const first = issue("2026-12-13");
    const second = issue("2026-12-14");
    const third = issue("2026-12-15");
    const actions = [action, { ...action, id: "act-2" }, { ...action, id: "act-3" }, { ...action, id: "act-4" }];
    assert.equal((await publish({ ...first, actions })).status, 200);
    for (const [i, status] of ["follow", "observe", "done", "done"].entries()) {
      assert.equal((await send({ ...decision, id: first.id, version: i + 1, actionId: actions[i].id, decision: status })).status, 200);
    }
    assert.equal((await send({ ...read, id: first.id, version: 5 })).status, 200);
    const changed = actions.map((item, index) => index === 3 ? item : { ...item, reason: "新一期证据" });
    assert.equal((await publish({ ...second, actions: changed })).status, 200);
    const history = await (await get({}, "?archive=1")).json();
    assert.deepEqual(history.reports.map(report => report.id), [second.id, first.id, inRange.id]);
    assert.equal(history.unread, 2);
    // Older follow-up work remains actionable without polluting the inbox.
    const selected = await (await get({}, "?archive=1&reportId="+older.id)).json();
    assert.deepEqual(selected.reports.map(report=>report.id), [older.id]);
    assert.equal(selected.unread,2);
    assert.equal((await get({}, "?archive=1&reportId=invalid")).status,400);
    const [latest, prior] = history.reports;
    assert.equal(prior.read, true);
    assert.equal(latest.read, false);
    assert.equal(latest.decisions["act-1"].decision, "follow");
    assert.equal(latest.decisions["act-2"].decision, "observe");
    assert.equal(latest.decisions["act-3"], undefined);
    assert.equal(latest.decisions["act-4"].decision, "done");
    assert.equal((await send({ ...decision, id: second.id, decision: "pending", note: "" })).status, 200);
    const scoped = changed.map((item, index) => index === 1 ? { ...item, url: url + "-new" } : item);
    assert.equal((await publish({ ...third, actions: scoped })).status, 200);
    const archive = await (await get(bearer, "?archive=1")).json();
    assert.deepEqual(Object.keys(archive.reports[0].decisions), ["act-4"]);
    assert.equal(archive.unread, 3);
  });
}

for (const mode of ["preview", "production"]) {
  test("guarded internal reports retain reviewed actions and reject stale writes in " + mode, async () => {
    if (mode === "production") { production(); loggedIn = true; }
    const entry = { ...base, id: id + "-growth" };
    const post = (expectedReportVersion, changes = {}) =>
      send({ action: "publish", expectedReportVersion, report: { ...entry, ...changes } }, bearer);
    assert.equal((await post(0)).status, 200);
    assert.equal((await post(0)).status, 409);
    assert.equal((await send({ ...decision, id: entry.id })).status, 200);
    assert.equal((await post(1, { title: "stale" })).status, 409);
    assert.equal((await post(2, { actions: [] })).status, 409);
    assert.equal((await post(2, { actions: [{ ...action, reason: "changed" }] })).status, 409);
    assert.deepEqual(await (await post(2, { title: "updated" })).json(), {id: entry.id, version: 3, changed: true});
    const saved = (await (await get(bearer, "?archive=1&reportId=" + entry.id)).json()).reports[0];
    assert.equal(saved.title, "updated");
    assert.equal(saved.decisions[action.id].note, decision.note);
  });

  test("exact archived daily rank proof is verified from stored rows in " + mode, async () => {
    if (mode === "production") production();
    const post = (expectedReportVersion, changes = {}) =>
      send({ action: "publish", expectedReportVersion, report: { ...base, ...changes } }, bearer);
    const ranks = [ranking, { ...ranking, keyword: "token price", rank: 8 }];
    assert.equal((await post(0, {rankings:ranks})).status, 200);
    assert.equal((await post(1)).status, 409);
    assert.equal((await post(1, {rankings:[]})).status, 409);
    assert.equal((await post(0, {rankings:ranks})).status, 409);
    assert.equal((await post(0, {id:id+"-monthly-review"})).status, 200);
    const archive = await (await get(bearer, "?archive=1&reportId=" + id)).json();
    assert.equal(archive.reports.length, 1);
    assert.equal(archive.reports[0].rankings, undefined);
    assert.equal(archive.rankingsProof.count, 2);
    assert.equal(archive.rankingsProof.id, id);
    assert.equal(archive.rankingsProof.version, 1);
    assert.match(archive.rankingsProof.sha256, /^[a-f0-9]{64}$/);
    assert.equal((await (await get(bearer, "?archive=1")).json()).rankingsProof, undefined);
    if (mode === "production") records.get("seo_loop_rankings:" + id).payload.reverse();
    else await fs.promises.writeFile(path.join(directory, archive.rankingsProof.sha256 + ".json"), "[]");
    assert.equal((await get(bearer, "?archive=1&reportId=" + id)).status, 409);
  });
}

test("report version guards cannot be used on planning reports or other IDs and rankings cannot move to a shard",async()=>{
  const guarded = {action:"publish",expectedReportVersion:0};
  for (const label of ["weekly","weekly-review","weekly-part-2","weekly-review-part-3","other","movements-1","growth-part-01"]) {
    assert.equal((await send({...guarded,report:{...base,id:id+"-"+label}},bearer)).status,400);
  }
  for (const label of ["movements-2","monthly-review-part-2","growth","models","delivery-check","hotspot-10","locales-2","backlink-check"]) {
    const report={...base,id:id+"-"+label,actions:[]};
    assert.equal((await send({...guarded,report:{...report,rankings:[ranking]}},bearer)).status,400);
    assert.equal((await send({...guarded,report},bearer)).status,200);
  }
  assert.equal((await send({...guarded,report:base,expectedVersion:0},bearer)).status,400);
  for (const v of [-1,1.5,null,"0"]) assert.equal((await send({...guarded,report:base,expectedReportVersion:v},bearer)).status,400);
});

test("two guarded non-planning report writers cannot both advance a snapshot", async () => {
  production();
  const post = title => send({action:"publish",expectedReportVersion:0,report:{...base,title,actions:[]}},bearer);
  assert.deepEqual((await Promise.all([post("a"),post("b")])).map(r=>r.status).sort(),[200,409]);
});
