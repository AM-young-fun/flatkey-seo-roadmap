require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const Module = require("node:module");
const { outreachStats } = require("../src/lib/outreach-stats.ts");
const hash = s => createHash("sha256").update(s).digest("hex");
const now = new Date("2026-12-25T03:05:00Z");
const at = now.toISOString();

function seed() {
  const items = Array.from({ length: 10 }, (_, i) => ({
    id: String(i), name: "Publisher " + i, category: "other", channel: "editorial", market: "US", keyword: "API",
    sourceUrl: "https://pub" + i + ".example/post", contact: "secret" + i + "@example.org",
    targetUrl: "https://flatkey.ai/" + (i === 0 ? "models/model-1" : "blog/pricing"),
    stage: "contacted", expenses: [], flow: { lastContact: at, conversation: hash("thread" + i) },
    history: [{ at, label: "已联系", note: "", observedAt: at, flowProof: hash("proof" + i),
      messageKey: hash("message" + i), flowDigest: hash("digest" + i) }],
  }));
  items[0].stage = "replied";
  items[0].history.unshift({ at, label: "已回复", note: "", receipt: {
    kind: "human", receivedAt: at, proof: hash("receipt"), excerpt: "Thanks" } });
  items[1].expenses.push({ id: "invoice", state: "paid", month: "2026-12", evidence: "SECRET quote",
    receipt: "SECRET payment", amountCents: 1050, extraCents: 25 });
  return { items };
}

let data, query, reads = 0;
const load = Module._load;
let directory, ledger, WorkDirectory, BacklinkWorkspace, BacklinkStats;
try {
  Module._load = function(name, parent, ...args) {
    if (name === "server-only") return {};
    if (name === "@/lib/prisma") return { prisma: { seoWorkflowRecord: {
      async findUnique() { reads++; return { version: 7, payload: seed() }; },
    } } };
    if (name === "./backlink-targets") return { loadBacklinkTargets: async () => ({ targets: [] }) };
    if (name === "@/lib/seo-workflow-http") return {
      authorizeWorkflow: async () => ({ actor: "human", localPreview: false }),
      workflowErrorResponse: e => new Response(null, { status: e.status || 503 }),
      workflowHeaders: { "Cache-Control": "private, no-store" },
    };
    if (["@/lib/services/platform-panels", "@/lib/services/seo-workflow", "@/lib/services/growth-hotspots"].includes(name)) return {};
    if (name === "next/navigation") return { useSearchParams: () => new URLSearchParams(query) };
    if (name === "react" && /\/(WorkDirectory|BacklinkWorkspace)\.tsx$/.test(parent?.filename)) {
      return { ...React, useState: initial => {
        if (data && initial == null) {
          const current = data;
          data = null;
          return React.useState(current);
        }
        return React.useState(initial);
      } };
    }
    if (name.endsWith(".module.css")) return { __esModule: true, default: {} };
    if (name === "./PageHeader") return { PageHeader: () => null };
    if (name === "./UiSelect") return { UiSelect: () => null };
    if (name === "./BacklinkDetail") return {};
    if (name === "./SeoAnchor") return { SeoAnchor: "a" };
    if (name === "antd") return { Drawer: () => null, Modal: () => null, Input: () => null };
    return load.call(this, name, parent, ...args);
  };
  directory = require("../src/app/api/seo/work-directory/route.ts").GET;
  ledger = require("../src/app/api/seo/backlinks/route.ts").GET;
  ({ BacklinkStats } = require("../src/components/BacklinkStats.tsx"));
  ({ WorkDirectory } = require("../src/components/WorkDirectory.tsx"));
  ({ BacklinkWorkspace } = require("../src/components/BacklinkWorkspace.tsx"));
} finally { Module._load = load; }

function render(component, props) {
  return renderToStaticMarkup(React.createElement(component, props));
}

test("both authenticated surfaces include the complete cohort with a single existing ledger read", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: +now });
  const old = { NODE_ENV: process.env.NODE_ENV, DATABASE_URL: process.env.DATABASE_URL };
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = "mock-only";
  const cases = [
    [directory, "work-directory?view=backlinks&planWeek=2026-12-18", WorkDirectory, { view: "backlinks" }],
    [ledger, "backlinks?compact=1", BacklinkWorkspace, { taskId: "" }],
  ];
  for (const [get, path, component, props] of cases) {
    const url = "https://test.invalid/api/seo/" + path;
    const before = reads;
    assert.equal((await get(new Request(url, { headers: { authorization: "Bearer test" } }))).status, 403);
    assert.equal(reads, before);
    const response = await get(new Request(url));
    assert.equal(response.status, 200);
    assert.equal(reads, before + 1);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    data = await response.json();
    if (get === directory) {
      assert.equal(data.total, 0);
      assert.doesNotMatch(JSON.stringify(data), /secret|@|quote evidence/i);
    }
    assert.deepEqual(data.outreach, outreachStats(get===directory?{items:[]}:seed(), now));
    query = "planWeek=2026-12-18&stage=live&view=all";
    const html = render(component, props);
    assert.match(html, /外链成效/);
    if(get===directory){
      assert.match(html,/共 0 家发布方/);
      assert.match(html,/暂无送达凭证/);
      assert.doesNotMatch(html,/选词与范围|管理台账|竞品分析|1 \/ 10 家/);
      continue;
    }
    assert.match(html, /共 10 家发布方/);
    assert.match(html, /人工回复率目标高于 10% · 未达标/);
    assert.match(html, /1 \/ 10 家/);
    assert.match(html, /0 \/ 10 家/);
    assert.match(html, /\$10\.75/);
    for (const label of ["模型详情页", "博客文章", "其他目标页", "目标页待核"]) assert.ok(html.includes(label));
    assert.deepEqual([...html.matchAll(/data-queue="(\w+)"[^>]*>[^<]+ <span>/g)].map(m => m[1]),
      ["all", "contact", "waiting", "quote", "returned", "live"]);
  }
});

test("a missing cohort or missing source is visually distinct from a measured zero", () => {
  const html = render(BacklinkStats, { outreach: outreachStats({ items: [] }, now) });
  assert.match(html, /暂无送达凭证/);
  assert.match(html, /暂无凭证/);
  assert.doesNotMatch(html, /<dd>0%|0 \/ 0|已达标|未达标|\$0/);
  assert.match(render(BacklinkStats, { outreach: null }), /暂时无法核实/);
  const { items } = seed();
  const passed = render(BacklinkStats, { outreach: outreachStats({ items: items.slice(0, 9) }, now) });
  assert.match(passed, /11.11%/);
  assert.match(passed, /已达标/);
  assert.doesNotMatch(passed, /secret|@|https:\/\//i);
});
