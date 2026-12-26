"use strict";
require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { renderToStaticMarkup } = require("react-dom/server");
const { createElement } = require("react");
const { retrospectiveSchema, retrospectiveRecord } = require("../src/lib/seo-retrospective.ts");
const { getAuthToken } = require("../src/lib/auth.ts");
const report = {
  period: "weekly", start: "2025-02-21", end: "2025-02-27", asOf: "2025-02-24",
  title: "测试周报", summary: "本期工作摘要",
  decisions: [{ title: "复查选择", reason: "样本仍少", action: "继续跟踪",
    tasks: [{ id: "task:sample", title: "继续检查" }, { title: "待关联", reference: "action-1" }] }],
  sections: [{ title: "工作记录", items: [{ date: "2025-02-22", title: "示例页",
    detail: "已完成核查", url: "https://flatkey.ai/blog/example", reference: "receipt-1",
    tasks: [{ id: "task:missing", title: "原任务" }] }] }],
};
const monthly = { ...report, period: "monthly", start: "2025-02-01", end: "2025-02-28", title: "测试月报" };
const rows = [];
let cookie, calls = 0, error = "";
const db = {
  seoReportVersion: {
    async findFirst({ where }) {
      calls++;
      if (error === "archive") throw Error("private database detail");
      return rows.filter(r => r.kind === where.kind && r.siteDomain === where.siteDomain &&
        +r.periodStart === +where.periodStart && (!where.id || r.id === where.id)).at(-1) ?? null;
    },
    async findMany({ where }) {
      calls++;
      if (error === "archive") throw Error("private database detail");
      return rows.filter(r => r.kind === where.kind && r.siteDomain === where.siteDomain).reverse();
    },
    async createMany({ data: [row] }) {
      if (rows.some(r => r.id === row.id)) return { count: 0 };
      rows.push(structuredClone(row));
      return { count: 1 };
    },
  },
  seoWorkflowRecord: {
    async findMany({ where }) {
      if (error === "tasks") throw Error("private task detail");
      assert.equal(where.kind, "task");
      return [{ key: "task:task:sample", recordId: "task:sample", payload: { id: "task:sample" } },
        { key: "action:task:missing", recordId: "task:missing", payload: { id: "task:missing" } }];
    },
  },
};
let POST, Page, storage;
const load = Module._load;
try {
  Module._load = function(name, ...args) {
    if (name === "server-only" || name.endsWith(".module.css")) return {};
    if (name === "../prisma") return { prisma: db };
    if (name === "@/lib/services/import-tokens") return { authenticateImportToken: req =>
      req.headers.get("authorization") === "Bearer fixture" };
    if (name === "@/lib/seo-workflow-http") return { readWorkflowBody: req => req.json(),
      workflowHeaders: { "cache-control": "private, no-store" }, workflowErrorResponse: e => { throw e; } };
    if (name === "next/headers") return { cookies: async () => ({ get: () => ({ value: cookie }) }) };
    if (name === "next/navigation") return { redirect: location => { throw Object.assign(Error("redirect"), { location }); } };
    if (name === "@/components/AppLink") return { __esModule: true, default: ({ href, children, "aria-current": current }) =>
      createElement("a", { href, "aria-current": current }, children) };
    if (name === "@/components/WorkspaceFrame") return { WorkspaceFrame: ({ children }) => createElement("main", null, children) };
    return load.call(this, name, ...args);
  };
  storage = require("../src/lib/services/seo-retrospective.ts");
  POST = require("../src/app/api/seo/mcp/route.ts").POST;
  Page = require("../src/app/retrospectives/page.tsx").default;
} finally { Module._load = load; }

const read = { period: report.period, start: report.start };
const write = { report, expectedRevision: 0 };
const page = async (params = {}) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
const call = async (name, args, headers = {}) => {
  const req = new Request("https://example.test/api/seo/mcp", { method: "POST",
    headers: { authorization: "Bearer fixture", "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const res = await POST(req);
  assert.match(res.headers.get("cache-control"), /no-store/);
  return res.status === 200 ? (await res.json()).result : { status: res.status };
};

test("report boundaries, link ownership and private inputs are checked before storage", () => {
  assert.equal(retrospectiveSchema.safeParse(report).success, true);
  assert.equal(retrospectiveSchema.safeParse(monthly).success, true);
  for (const url of ["https://github.com/example/repository/pull/1", "https://www.youtube.com/watch?v=abcdefghijk"]) {
    assert.equal(retrospectiveSchema.safeParse({ ...report, sections: [{ title: "test", items: [{ title: "x", detail: "y", url }] }] }).success, true);
  }
  for (const invalid of [
    { start: "2025-02-20" }, { end: "2025-02-28" }, { asOf: "2025-03-01" },
    { summary: "a".repeat(4001) }, { summary: "Bearer value" }, { summary: ".local/file" },
    { summary: "someone@example.test" }, { raw: "data" },
    ...["javascript:alert(1)", "http://flatkey.ai", "https://flatkey.ai.example.test/", "https://flatkey.ai/?token=secret",
      "https://www.youtube.com/watch?v=abcdefghijk&token=secret", "https://github.com/example/repository/pull/1?token=secret",
      "https://user@flatkey.ai/", "invalid"].map(url => ({ sections: [{ title: "test", items: [{ title: "x", detail: "y", url }] }] })),
  ]) assert.equal(retrospectiveSchema.safeParse({ ...report, ...invalid }).success, false);
  assert.equal(retrospectiveRecord({ ...report, title: " 测试周报 " }, 1).digest,
    retrospectiveRecord(report, 1).digest);
});

test("MCP preview and confirmation bind the exact report and preserve each revision", async t => {
  const old = { ...process.env };
  t.after(() => { process.env = old; rows.length = 0; });
  const save = "seo_retrospective_record", lookup = "seo_retrospective_read";
  process.env.DATABASE_URL = "fixture";
  process.env.VERCEL_ENV = "preview";
  assert.equal((await call(save, write)).isError, true);
  process.env.VERCEL_ENV = "production";
  delete process.env.SEO_PLATFORM_SNAPSHOT_DIR;
  assert.equal((await call(lookup, read, { authorization: "Bearer other" })).status, 403);
  assert.equal((await call(save, write, { origin: "https://example.test" })).status, 403);
  assert.equal((await call(lookup, read)).structuredContent.record, null);
  const preview = (await call(save, write)).structuredContent;
  assert.equal(preview.write, false);
  assert.equal(preview.previousRevision, 0);
  assert.equal(rows.length, 0);
  const commit = { ...write, commit: true, confirmDigest: preview.digest };
  assert.equal((await call(save, { ...commit, report: monthly })).isError, true);
  assert.equal((await call(save, { ...commit, confirmDigest: undefined })).isError, true);
  assert.equal(rows.length, 0);
  assert.equal((await call(save, commit)).structuredContent.write, true);
  assert.equal((await call(save, commit)).structuredContent.write, false);
  assert.equal(rows.length, 1);
  const first = (await call(lookup, read)).structuredContent.record;
  assert.deepEqual(first, { report, revision: 1, digest: preview.digest });
  const next = { report: { ...report, summary: "修订" }, expectedRevision: 1, expectedDigest: first.digest };
  assert.equal((await call(save, { ...next, expectedDigest: "b".repeat(64) })).isError, true);
  const a = await storage.saveRetrospective(next);
  const changed = { ...next, report: { ...report, summary: "不同记录" } };
  const b = await storage.saveRetrospective(changed);
  const pending = await Promise.allSettled([
    storage.saveRetrospective({ ...next, commit: true, confirmDigest: a.digest }),
    storage.saveRetrospective({ ...changed, commit: true, confirmDigest: b.digest }),
  ]);
  assert.equal(pending.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(rows.length, 2);
  assert.deepEqual((await call(lookup, { ...read, revision: 1 })).structuredContent.record, first);
  assert.equal((await call(lookup, read)).structuredContent.record.revision, 2);
  rows.at(-1).payload.report.summary = "篡改";
  assert.equal((await call(lookup, read)).isError, true);
});

test("reader respects login, pinned periods, unlinked actions and partial availability", async t => {
  const old = process.env.LOGIN_PWD;
  t.after(() => {
    if (old === undefined) delete process.env.LOGIN_PWD;
    else process.env.LOGIN_PWD = old;
    rows.length = 0; error = ""; cookie = undefined;
  });
  const before = calls;
  delete process.env.LOGIN_PWD;
  await assert.rejects(page(read), /redirect/);
  process.env.LOGIN_PWD = "fixture";
  await assert.rejects(page(read), /redirect/);
  assert.equal(calls, before);
  cookie = await getAuthToken();
  assert.match(await page(), /暂无周报/);
  for (const entry of [report, monthly]) {
    const args = { report: entry, expectedRevision: 0 };
    const preview = await storage.saveRetrospective(args);
    await storage.saveRetrospective({ ...args, commit: true, confirmDigest: preview.digest });
  }
  const weekly = await page();
  assert.match(weekly, /测试周报.*本期工作摘要.*决策与跟进.*继续跟踪.*工作记录/s);
  assert.match(weekly, /href="\/work\/task%3Asample"/);
  assert.doesNotMatch(weekly, /href="\/work\/(task%3Amissing|action-1)"/);
  assert.match(weekly, /待关联任务.*任务详情暂不可用/s);
  assert.match(weekly, /href="https:\/\/flatkey.ai\/blog\/example".*nofollow/);
  assert.match(weekly, /截至.*2025-02-24.*北京时间/s);
  assert.match(await page({ period: "monthly" }), /测试月报/);
  assert.match(await page({ ...read, revision: "1" }), /测试周报/);
  assert.doesNotMatch(await page({ ...read, revision: ["1"] }), /本期工作摘要/);
  assert.doesNotMatch(await page({ ...read, start: "2025-02-14" }), /本期工作摘要/);
  error = "tasks";
  assert.match(await page(), /任务关联暂时无法核对.*测试周报/s);
  error = "archive";
  const failed = await page();
  assert.match(failed, /暂时无法读取/);
  assert.doesNotMatch(failed, /private database/);
});
