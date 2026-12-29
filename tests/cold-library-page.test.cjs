require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const load = Module._load;
let Page, response, state;
try {
  Module._load = function (name, parent, ...args) {
    if (name.endsWith(".module.css")) return {};
    if (parent?.filename.endsWith("/ColdLibrary.tsx")) {
      if (name === "./useSeoAnalytics") return { useSeoRead: url => {
        assert.equal(url, "/api/seo/cold-library");
        return response;
      } };
      if (name === "./PageHeader") return { PageHeader: ({ active }) => React.createElement("header", null, active) };
      if (name === "./AppLink") return { default: ({ href, children, "aria-current": current }) =>
        React.createElement("a", { href, "aria-current": current }, children), __esModule: true };
      if (name === "react") return { ...React, useState: initial => React.useState(
        initial === "all" ? state.filter : initial === "" ? state.search : state.page
      ) };
    }
    return load.call(this, name, parent, ...args);
  };
  Page = require("../src/app/cold-library/page.tsx").default;
} finally { Module._load = load; }

function sample() {
  const hosts = ["flatkey.ai", "rackrate.org", "modelfit.cc", "rougecue.org", "jev-llm.com", "mochichatbot.com"];
  const base = { stage: "unsubmitted", reason: "ledger", holds: [], observedAt: null, submitted: false, quote: null,
    evidenceHash: "a".repeat(64), listingUrl: null };
  const rows = Array.from({ length: 13 }, (_, key) => ({
    ...base, key, name: "Sample " + key, host: "entry-" + key + ".example",
  }));
  Object.assign(rows[0], { stage: "live", listingUrl: "https://www.entry-0.example/item", submitted: true, observedAt: "2025-02-01" });
  Object.assign(rows[1], { stage: "existing" });
  Object.assign(rows[2], { reason: "independent-listing", listingUrl: "https://entry-2.example/item" });
  Object.assign(rows[3], { stage: "review", submitted: true });
  Object.assign(rows[12], { quote: { currency: "GBP", amount: 10.25 }, holds: ["exchange"] });
  const sites = hosts.map((site, index) => ({
    site, policy: index === 0 ? "paid-review" : "free-first-value-review",
    counts: { directories: index === 0 ? 13 : index === 1 ? 1 : null, eligible: null, submitted: index === 0 ? 2 : null,
      existing: index === 0 ? 1 : null, verified: index === 0 ? 2 : index === 1 ? 0 : null,
      submittedLive: index === 0 ? 1 : null, newLive: null },
    verifiedRate: null, submissionRate: null, submittedLiveRate: index === 0 ? 0.5 : null,
    holds: ["vendor-report-pending"],
    rows: index === 0 ? rows : index === 1 ? [{ ...base, key: 0, stage: "pending", reason: "submitted",
      host: "archive.example", name: "Archive", submitted: true }] : [],
  }));
  return { schema: "cold-library-v1", asOf: "2025-02-03T07:59:00Z", digest: "b".repeat(64), sites,
    submitDirs: { plan: "Pro", paidUsd: 200, promised: 60, paidDirectories: 10, freeDirectories: 50,
      verified: null, report: null, deduplicated: false, deliveryRate: null } };
}
async function view({ site, report = sample(), result, filter = "all", search = "", page = 1 } = {}) {
  state = { filter, search, page };
  response = result ?? { data: { record: { report, revision: 4, digest: "c".repeat(64) } } };
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ site, planWeek: "2025-01-31" }) }));
}

test("the read-only page separates submitted, existing, historical and independent listings from paid vendor delivery", async () => {
  const html = await view();
  assert.match(html, /<header>cold-library<\/header>.*<h1>冷启动目录库<\/h1>/);
  assert.match(html, /只读 · 第 4 版 · 洛杉矶时间 .*2025-02-02 23:59/);
  assert.match(html, /历史已上线<\/dt><dd[^>]*>2<.*新增上线 待核/);
  assert.match(html, /已有条目<\/dt><dd[^>]*>1</);
  assert.match(html, /合格目录上线率<\/dt><dd[^>]*>待核</);
  assert.match(html, /50\.00%.*提交且上线 1 \/ 2/);
  assert.match(html, /Flatkey · SubmitDirs Pro.*已付 USD 200.*承诺提交 60 个目录.*付费 10，免费 50.*待核对逐项报告并去重.*交付量待核/);
  assert.match(html, /独立核实/);
  assert.match(html, /data-audit-state="observed"/);
  assert.match(html, /data-audit-state="partial"/);
  assert.match(html, /data-audit-state="unknown"/);
  assert.match(html, /同会话归因待核/);
  assert.doesNotMatch(html, /data-audit-state="estimated"/);
  assert.match(html, /<a [^>]*href="https:\/\/www.entry-0.example\/item"[^>]*rel="[^"]*nofollow[^"]*"/);
  assert.doesNotMatch(html, /<form|type="submit"|交付率 0|[a-f0-9]{64}|\/api\/seo\//);
});

test("the authenticated response displays the valuation exclusively on Flatkey, even without inventory",async()=>{
  const valuation={cutoff:"2026-12-24",observedAt:"2026-12-28T03:00:00Z",periods:[],placements:[],sourceSha256:"b".repeat(64)};
  const result={data:{record:null,valuation}};
  assert.match(await view({site:"flatkey.ai",result}),/Flatkey 冷启动价值评估.*2026-12-24/);
  assert.doesNotMatch(await view({site:"rackrate.org",result}),/Flatkey 冷启动价值评估/);
  result.data.record={report:sample(),revision:4,digest:"c".repeat(64)};
  assert.match(await view({site:"flatkey.ai",result}),/Flatkey 冷启动价值评估.*2026-12-24/);
  assert.doesNotMatch(await view({site:"rackrate.org",result}),/Flatkey 冷启动价值评估/);
});

test("site links retain week and the same read supports nullable inventory, partial submissions and measured zeros", async () => {
  const report = sample();
  for (const entry of report.sites) {
    const html = await view({ report, site: entry.site });
    assert.equal(html.match(/href="\/cold-library\?site=/g).length, 4);
    if(["jev-llm.com","mochichatbot.com"].includes(entry.site))assert.doesNotMatch(html,/冷启动首页/);
    else assert.ok(html.includes('href="/cold-library?site=' + entry.site + '&amp;planWeek=2025-01-31" aria-current="page"'));
    if (entry.site === "flatkey.ai") assert.match(html, /Flatkey · SubmitDirs Pro/);
    else assert.doesNotMatch(html, /Flatkey · SubmitDirs Pro/);
    if (entry.counts.directories === null) {
      assert.match(html, /本站暂无目录清单/);
      assert.doesNotMatch(html, /<table|匹配 0 条|0\.00%|<dd/);
    } else if (entry.site !== "flatkey.ai") {
      assert.match(html, /历史清单只核查了免费渠道/);
      assert.match(html, /历史已上线<\/dt><dd[^>]*>0</);
      assert.match(html, /已提交<\/dt><dd[^>]*>待核</);
      assert.match(html, /已有提交记录/);
      assert.doesNotMatch(html, /Sample 0|独立核实/);
    }
  }
});

test("site totals remain unchanged across search, filter, no matches and pagination", async () => {
  const first = await view();
  assert.match(first, /共 13 条 · 第 1 \/ 2 页/);
  assert.doesNotMatch(first, /Sample 12/);
  assert.match(await view({ page: 2 }), /Sample 12.*GBP 10\.25/);
  const match = await view({ search: " ENTRY-12.EXAMPLE ", filter: "quote" });
  assert.match(match, /目录总数<\/dt><dd[^>]*>13<.*匹配 1 条.*Sample 12.*要求互换资源.*GBP 10\.25/);
  assert.doesNotMatch(match, /Sample 0|上一页|下一页/);
  assert.match(await view({ filter: "submitted" }), /匹配 2 条.*Sample 0.*Sample 3/);
  assert.match(await view({ filter: "existing" }), /匹配 1 条.*Sample 1</);
  assert.match(await view({ filter: "live" }), /匹配 2 条.*Sample 0.*Sample 2/);
  assert.match(await view({ search: "absent" }), /没有符合条件的目录。.*清除筛选/);
});

test("reviewed denominators use their own rates and vendor deduplication preserves unresolved matches", async () => {
  const report = sample();
  const flat = report.sites[0];
  flat.counts.eligible = 4;
  flat.verifiedRate = 0.25;
  flat.submissionRate = 0.5;
  flat.holds = ["vendor-reconciliation"];
  Object.assign(report.submitDirs, { verified: 0, deliveryRate: 0, report: "d".repeat(64) });
  assert.match(await view({ report }), /逐项报告待去重.*交付量待核/);
  report.submitDirs.deduplicated = true;
  const html = await view({ report });
  assert.match(html, /符合条件 4.*合格目录提交率 50\.00%.*合格目录上线率<\/dt><dd[^>]*>25\.00%/);
  assert.match(html, /报告已去重，部分目录待匹配.*已核实提交 0 个 · 交付率 0\.00%/);
  flat.holds = [];
  assert.match(await view({ report }), /逐项报告已核对并去重/);
});

test("only matching public HTTPS listing pages leave the library", async () => {
  const report = sample();
  for (const url of ["javascript:alert(1)", "https://wrong.example/item", "https://x@entry-0.example/item",
    "https://entry-0.example/item?token=private", "http://entry-0.example/item", "bad-url"]) {
    report.sites[0].rows[0].listingUrl = url;
    const html = await view({ report });
    assert.ok(!html.includes(url));
    assert.match(html, /链接待核/);
  }
});

test("loading, missing records and errors are distinct, with no raw error or stale row exposed", async () => {
  assert.match(await view({ result: { loading: true } }), /正在读取冷启动目录/);
  assert.match(await view({ result: { data: { record: null } } }), /尚无已核实的目录记录/);
  const failed = await view({ result: { error: "private details" } });
  assert.match(failed, /role="alert".*重试/);
  assert.doesNotMatch(failed, /private details|<table|SubmitDirs/);
});

test("unknown sites keep the picker but cannot silently show another site's rows or echo arbitrary text", async () => {
  const html = await view({ site: "unknown.example" });
  assert.equal(html.match(/href="\/cold-library\?site=/g).length, 4);
  assert.match(html, /目录库没有这个站点/);
  assert.doesNotMatch(html, /Sample 0|unknown.example|<dd|<table/);
  const report = sample();
  report.sites.pop();
  assert.match(await view({ report }), /无法读取目录/);
});

test("cold-start tabs and target pages come from the shared site registry", async () => {
  const { coldSiteInfo } = require("../src/lib/keyword-library-sites.ts");
  assert.deepEqual(Object.keys(coldSiteInfo), ["flatkey.ai", "rackrate.org", "modelfit.cc", "rougecue.org", "jev-llm.com", "mochichatbot.com"]);
  for (const [domain, config] of Object.entries(coldSiteInfo)) {
    assert.ok(config.label, domain);
    assert.ok(config.targetPages.length > 0, domain);
    assert.equal(config.targetPages[0].path, "/", domain);
    assert.equal(new Set(config.targetPages.map(page => page.path)).size, config.targetPages.length, domain);
  }
  assert.deepEqual(coldSiteInfo["rackrate.org"].targetPages.map(page => page.path), ["/"]);
  assert.deepEqual(coldSiteInfo["modelfit.cc"].targetPages.map(page => page.path), ["/"]);
  assert.deepEqual(coldSiteInfo["rougecue.org"].targetPages.map(page => page.path), ["/"]);
  assert.deepEqual(coldSiteInfo["flatkey.ai"].targetPages.map(page => page.path), ["/"]);
  assert.equal(coldSiteInfo["flatkey.ai"].registrationScope, "flatkey-only");
  assert.equal(coldSiteInfo["rackrate.org"].registrationScope, "none");
  const rack = await view({ site: "rackrate.org" });
  assert.match(rack, /冷启动首页.*https:\/\/rackrate.org\//);
  assert.doesNotMatch(rack, /SubmitDirs|Flatkey 冷启动价值评估/);
});

test("a verified peer review works without the legacy inventory and keeps absent shares unknown", async () => {
  const domain = "rackrate.org";
  const period = {days: 7, period: "current", start: "2026-12-20", end: "2026-12-26",
    total: null, sessions: null, share: null, unassigned: null, state: "unknown"};
  const review = {
    site: domain, cutoff: period.end, state: "partial", periods: [period],
    summary: {discovered:1, submitted:1, live:1, free:null, paid:null, knownFree:0, knownPaid:0, unknownLane:1, missingPrice:null},
    rows: [{key:"a", publisher:"devhunt.org", target:"https://rackrate.org/", status:"live", bound:true,
      listing:"https://devhunt.org/tool/rackrate", lane:"paid", price:"USD 19.99", quoteSource:"https://devhunt.org/pricing",
      priceDecision:"unknown", state:"observed", submissionStatus:"OK", historicalQuote:true, nextCheck:null, sessions:null, share:null}],
  };
  const result = {data:{record:null, reviews:[review]}};
  const html = await view({site:domain, result});
  assert.match(html, /冷启动首页.*已核实绑定 1 条/);
  assert.match(html, /devhunt\.org.*USD 19\.99.*历史报价/);
  assert.match(html, /占全站会话<\/dt><dd>待核/);
  assert.doesNotMatch(html, /0\.00%|SubmitDirs|Flatkey 冷启动价值评估|注册事件|购买次数/);
  const other = await view({site:"modelfit.cc", result});
  assert.doesNotMatch(other, /devhunt\.org|USD 19\.99|已核实绑定 1 条/);
  const combined = await view({site:domain, result:{data:{record:{report: sample(), revision:1}, reviews:[review]}}});
  assert.match(combined, /devhunt\.org.*Archive/);
  review.periods[0] = {...period, total:40, sessions:1, share:0.025, state:"observed"};
  assert.match(await view({site:domain, result}), /占全站会话<\/dt><dd>2\.50%/);
});
