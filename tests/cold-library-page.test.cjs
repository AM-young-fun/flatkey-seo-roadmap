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
async function view({ site, report = sample(), result, filter = "all", search = "", page = 1, submitDirs } = {}) {
  state = { filter, search, page };
  response = result ?? { data: { record: { report, revision: 4, digest: "c".repeat(64) } } };
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ site, submitDirs, planWeek: "2025-01-31" }) }));
}

test("SubmitDirs visibility follows the selected site without copying submission evidence", async () => {
  const host = "fazier.com";
  const report = sample();
  report.sites[0].rows[0].host = host;
  const flatkey = await view({ report, search:host });
  assert.match(flatkey, /不包含 SubmitDirs<span>13/);
  assert.doesNotMatch(flatkey, /<bdi>Sample 0/);
  const expanded = await view({ report, search:host, submitDirs:"include" });
  assert.match(expanded, /<bdi>Sample 0/);
  for (const site of ["rackrate.org", "modelfit.cc", "rougecue.org"]) {
    const html = await view({ site, report, search:host, submitDirs:"include" });
    assert.match(html, /<bdi>fazier.com.*候选.*https:\/\/fazier.com\//);
    assert.doesNotMatch(html, /有提交记录|查看上线页/);
  }
});

test("the read-only homepage list shows submission state and safe listing links without evaluations", async () => {
  const html = await view();
  assert.match(html, /<header>cold-library<\/header>.*<h1>冷启动目录库<\/h1>/);
  assert.match(html, /https:\/\/flatkey.ai\/.*目录名称.*提交状态.*Sample 0.*待核实.*有提交记录/);
  assert.match(html, /独立核实/);
  assert.match(html, /Sample 3.*审核中.*有提交记录/);
  assert.doesNotMatch(html, /href="https:\/\/www.entry-0.example\/item"/);
  assert.doesNotMatch(html, /<form|type="submit"|同会话|历史报价|价格判断|价值评估|[a-f0-9]{64}|\/api\/seo\//);
});

test("valuation is hidden with or without an inventory", async()=>{
  const valuation={cutoff:"2026-12-24",observedAt:"2026-12-28T03:00:00Z",periods:[],placements:[],sourceSha256:"b".repeat(64)};
  for(const record of [null,{report:sample(),revision:4,digest:"c".repeat(64)}]) {
    const html=await view({result:{data:{record,valuation}}});
    assert.doesNotMatch(html,/价值评估|2026-12-24|同会话|历史内页/);
    assert.equal(html.match(/href="\/cold-library\?site=[^"]+"[^>]*>(?:Flatkey|RackRate|ModelFit|RougeCue)/g).length,4);
  }
});

test("site links retain week and the same read supports nullable inventory, partial submissions and measured zeros", async () => {
  const report = sample();
  for (const entry of report.sites) {
    const html = await view({ report, site: entry.site });
    assert.equal(html.match(/href="\/cold-library\?site=[^"]+"[^>]*>(?:Flatkey|RackRate|ModelFit|RougeCue)/g).length, 4);
    if(["jev-llm.com","mochichatbot.com"].includes(entry.site))assert.doesNotMatch(html,/冷启动首页/);
    else assert.ok(html.includes('href="/cold-library?site=' + entry.site + '&amp;planWeek=2025-01-31" aria-current="page"'));
    assert.doesNotMatch(html, /价值评估/);
    if (["jev-llm.com","mochichatbot.com"].includes(entry.site)) {
      assert.match(html, /目录库没有这个站点/);
    } else if (entry.counts.directories === null) {
      assert.match(html, /目录 14 条.*候选/);
      assert.doesNotMatch(html, /有提交记录|已上线|0\.00%|<dd/);
    } else if (entry.site !== "flatkey.ai") {
      assert.match(html, /目标待核 1 条/);
      assert.match(html, /有提交记录/);
      assert.doesNotMatch(html, /Sample 0|独立核实/);
    }
  }
});

test("site totals remain unchanged across search, filter, no matches and pagination", async () => {
  const first = await view();
  assert.match(first, /共 14 条 · 第 1 \/ 2 页/);
  assert.doesNotMatch(first, /Sample 12/);
  assert.match(await view({ page: 2 }), /Sample 12.*要求互换资源/);
  const match = await view({ search: " ENTRY-12.EXAMPLE ", filter: "all" });
  assert.match(match, /匹配 1 条.*Sample 12.*要求互换资源/);
  assert.doesNotMatch(match, /Sample 0|上一页|下一页/);
  assert.match(await view({ filter: "submitted" }), /匹配 0 条/);
  assert.match(await view({ filter: "existing" }), /匹配 1 条.*Sample 1</);
  assert.match(await view({ filter: "live" }), /匹配 0 条/);
  assert.match(await view({ search: "absent" }), /没有符合条件的目录。.*清除筛选/);
});

test("historical inner pages never become homepage listings, even when inventory overlaps", async () => {
  const report=sample();
  const review={site:"flatkey.ai",rows:[],history:[{publisher:"entry-0.example",target:"https://flatkey.ai/models"}]};
  const html=await view({result:{data:{record:{report},reviews:[review]}}});
  assert.doesNotMatch(html,/Sample 0|\/models|历史内页|价值评估/);
  assert.match(html,/Sample 1/);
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
  assert.match(await view({ result: { data: { record: null } } }), /本站暂无目录清单/);
  const failed = await view({ result: { error: "private details" } });
  assert.match(failed, /role="alert".*重试/);
  assert.doesNotMatch(failed, /private details|<table|SubmitDirs/);
});

test("unknown sites keep the picker but cannot silently show another site's rows or echo arbitrary text", async () => {
  const html = await view({ site: "unknown.example" });
  assert.equal(html.match(/href="\/cold-library\?site=[^"]+"[^>]*>(?:Flatkey|RackRate|ModelFit|RougeCue)/g).length, 4);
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
  assert.match(rack, /https:\/\/rackrate.org\//);
  assert.doesNotMatch(rack, /Flatkey 冷启动价值评估/);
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
  assert.match(html, /https:\/\/rackrate.org\/.*devhunt\.org.*已上线.*已核实绑定/);
  assert.match(html, /href="https:\/\/devhunt.org\/tool\/rackrate"/);
  assert.doesNotMatch(html, /同会话|历史报价|USD 19\.99|价值评估|注册事件|购买次数/);
  const other = await view({site:"modelfit.cc", result});
  assert.match(other, /devhunt\.org.*候选/);
  assert.doesNotMatch(other, /USD 19\.99|已核实绑定 1 条|查看上线页/);
  const combined = await view({site:domain, result:{data:{record:{report: sample(), revision:1}, reviews:[review]}}});
  assert.match(combined, /devhunt\.org.*Archive/);
  review.periods[0] = {...period, total:40, sessions:1, share:0.025, state:"observed"};
  assert.doesNotMatch(await view({site:domain, result}), /占全站会话|2\.50%/);
});

test("new homepage queue rows remain separate from unknown and historical targets",async()=>{
  const domain="flatkey.ai";
  const home="https://"+domain+"/";
  const reviewed={site:domain,cutoff:"2026-12-24",rows:[
    {publisher:"ready.org",target:home,status:"submitted",submissionStatus:"OK",source:"https://ready.org/"},
    {publisher:"live.org",target:home,status:"live",listing:"https://live.org/item",bound:true,source:"https://live.org/"},
    {publisher:"unverified.org",target:home,status:"live",listing:"https://unverified.org/item",bound:false,source:"https://unverified.org/draft?token=secret"},
    {publisher:"unknown.org",target:null,status:"submitted",submissionStatus:"OK"},
  ],history:[{publisher:"legacy.org",target:home+"gateway"}]};
  const cycle={observedAt:"2026-12-29T07:32:02.724Z",rows:[{site:domain,publisher:"fresh.org",target:home,status:"hold",reasons:["account-required"],
    observedAt:"2026-12-29T07:17:18.479Z",reservation:null,listing:null},
    {site:domain,publisher:"legacy.org",target:home+"gateway",status:"live",historyOnly:true,reasons:[]}]};
  const result={data:{record:{report:{...sample(),cycle}},reviews:[reviewed]}};
  const html=await view({result});
  assert.match(html,/截至 2026-12-24 · 已提交 1 · 已上线 1/);
  assert.match(html,/目录 19 条.*目录更新 .*2026-12-29.*目标待核 14 条/);
  assert.match(html,/fresh.org.*暂缓.*需验证账号.*2026-12-29 15:17 北京时间/);
  assert.doesNotMatch(html,/legacy.org|href="https:\/\/unverified.org/);
  assert.match(html,/href="https:\/\/ready.org\/"/);
  assert.match(html,/href="https:\/\/live.org\/".*href="https:\/\/live.org\/item"/);
  assert.doesNotMatch(html,/token=secret/);
  assert.match(await view({result,filter:"submitted"}),/匹配 1 条/);
  assert.match(await view({result,filter:"live"}),/匹配 1 条/);
  cycle.rows[0]={...cycle.rows[0],status:"live",reservation:"a".repeat(64),evidenceHash:"b".repeat(64),listing:"https://fresh.org/item"};
  const updated=await view({result});
  assert.match(updated,/已提交 2 · 已上线 2/);
  assert.doesNotMatch(updated,/截至 2026-12-24/);
  cycle.rows[0]={...cycle.rows[0],publisher:"ready.org",status:"rejected",listing:null};
  const rejected=await view({result});
  assert.match(rejected,/已提交 1 · 已上线 1/);
  assert.match(rejected,/ready.org.*未通过.*有提交记录/);
  cycle.rows[0]={...cycle.rows[0],publisher:"new.org",confirmedSubmission:true};
  assert.match(await view({result,filter:"submitted"}),/匹配 2 条.*new.org.*未通过.*有提交记录/);
  cycle.rows[0].confirmedSubmission=false;
  assert.match(await view({result,filter:"submitted"}),/匹配 1 条/);
});

test("a site pool puts actionable rows before receipts and counts each publisher once", async () => {
  const site = "rackrate.org";
  const target = "https://" + site + "/";
  const pool = {
    entries: ["done", "hold", "free", "missing", "failed", "paid"].map(name =>
      ({entry: "https://" + name + ".org/submit", sites: [site, "modelfit.cc"]})),
    automationProhibited: [], adultContentExcluded: [],
  };
  const row = (publisher, status, extra = {}) => ({
    publisher: publisher + ".org", site, target, status, reasons: [], observedAt:"2026-12-30T03:00:00Z", ...extra,
  });
  const receipt = {reservation: "a".repeat(64), confirmedSubmission: true};
  const cycle = {day:"2026-12-30", observedAt: "2026-12-30T03:00:00Z", rows: [
    row("done", "submitted", receipt), row("hold", "hold"),
    row("free", "free-ready", {price:{currency:"USD",amount:0,duration:null}}),
    row("failed", "rejected", receipt), row("paid", "paid-review", {price:{currency:"USD",amount:9,duration:"7 days"}}),
  ]};
  const result = {data: {pool, record: {report: {...sample(), cycle}},
    reviews: [{site, cutoff: "2026-12-24", rows: [{publisher:"done.org",target,status:"submitted",submissionStatus:"OK"}]}]}};
  const html = await view({result, site});
  assert.match(html, /固定目录池<\/dt><dd>6.*合格目录数<\/dt><dd>待核.*已提交<\/dt><dd>2.*待审核<\/dt><dd>1/);
  assert.match(html, /可操作<\/dt><dd>2.*暂缓<\/dt><dd>1.*资格待核<\/dt><dd>2.*凭证不全/);
  assert.match(html, /范围核实率<\/dt><dd>66\.7% \(4\/6\).*提交覆盖率<\/dt><dd>25\.0% \(1\/4\).*实际上线率<\/dt><dd>0\.0% \(0\/4\)/);
  assert.match(html, /free\.org.*missing\.org.*hold\.org.*paid\.org/);
  assert.match(html, /href="https:\/\/missing.org\/submit"/);
  assert.equal((await view({result, site, filter:"submitted"})).match(/<bdi>done\.org<\/bdi>/g).length, 1);
  assert.match(await view({result, site, filter: "actionable"}), /匹配 2 条.*free\.org.*paid\.org.*USD 9 7 days/);
  assert.match(await view({result, site, filter: "review"}), /匹配 1 条.*done\.org/);
  assert.match(await view({result, site, filter: "submitted"}), /匹配 2 条.*failed\.org.*有提交记录/);
  const peer = await view({result, site: "modelfit.cc"});
  assert.match(peer, /固定目录池<\/dt><dd>6.*已提交<\/dt><dd>待核.*资格待核<\/dt><dd>6/);
  assert.doesNotMatch(peer, /等待站方审核|USD 9|全部合格项已处理/);
  cycle.rows = [row("done", "submitted", receipt)];
  pool.entries = pool.entries.slice(0, 1);
  assert.doesNotMatch(await view({result, site}), /全部合格项已处理/);
  cycle.day = "2026-12-30";
  cycle.rows = [row("done", "live", {...receipt, observedAt:cycle.observedAt, evidenceHash:"a".repeat(64),
    listing:"https://done.org/item"})];
  assert.match(await view({result, site}), /合格目录数<\/dt><dd>1.*全部合格项已处理/);
  cycle.rows[0].observedAt = "2026-12-29T16:02:00Z";
  assert.match(await view({result, site}), /实际上线率<\/dt><dd>100\.0% \(1\/1\)/);
  cycle.rows[0].observedAt = "2026-12-29T15:59:00Z";
  pool.entries.push({entry:"https://missing.org/submit", sites:[site]});
  const stale = await view({result, site});
  assert.match(stale, /实际上线率<\/dt><dd>0\.0% \(0\/1\)/);
  assert.match(stale, /missing\.org/);
  assert.doesNotMatch(stale, /截至 2026-12-24 · 已提交/);
  result.data.reviews[0].rows[0] = {publisher:"done.org", target, status:"live", bound:true,
    listing:"https://done.org/old", submissionStatus:"OK"};
  cycle.rows[0] = row("done", "submitted", receipt);
  assert.match(await view({result, site, filter:"review"}), /匹配 1 条.*done\.org/);
});

function queue(rows, extras = {}) {
  const site = "flatkey.ai", target = "https://flatkey.ai/";
  const observedAt = "2026-12-30T03:00:00Z";
  const cycle = {day:"2026-12-30", observedAt, rows:rows.map(([publisher,status,changes]) => ({
    key:publisher, site,target,publisher, observedAt,status,reasons:[], entry:"https://"+publisher+"/submit",
    price:{amount:0,currency:"USD",duration:null}, ...changes,
  }))};
  const pool = {entries:cycle.rows.map(r=>({entry:r.entry,sites:[site,"rackrate.org"]})),
    automationProhibited:[],adultContentExcluded:[]};
  return {data:{record:{report:{...sample(),cycle}},pool,...extras}};
}

test("the free queue explains actual holds and separates search misses, paid review and missing receipts",async()=>{
  const result = queue([
    ["material.org","hold",{reasons:["material-version"]}],
    ["manual.org","hold",{reasons:["account-required"]}],
    ["limit.org","hold",{reasons:["site-daily-cap"]}],
    ["unknown.org","uncertain",{reservation:"a".repeat(64)}],
    ["confirm.org","confirmation-pending",{reservation:"b".repeat(64)}],
    ["priced.org","paid-review",{price:{amount:19,currency:"EUR",duration:"30 days"}}],
    ["done.org","submitted",{reservation:"c".repeat(64)}],
  ]);
  const html = await view({result,filter:"free"});
  assert.match(html,/待核对表单 0.*素材不符要求 1.*需验证账号 1.*当日提交已达上限 1/);
  assert.match(html,/结果待核 1.*待确认 1.*待审核报价 1.*等待站方审核 1.*先核对原记录，不重复发送/);
  assert.match(html,/该金额仅为报价参考，不代表已确认合作或付款。.*匹配 0 条/);
  assert.doesNotMatch(html,/全部合格项已处理|没有符合条件的目录。|<form/);
  assert.match(await view({result,filter:"uncertain"}),/匹配 1 条.*unknown\.org/);
  assert.match(await view({result,filter:"actionable"}),/匹配 1 条.*priced\.org.*EUR 19 30 days/);
  assert.match(await view({result,filter:"free",search:"absent"}),/没有符合条件的目录。.*清除筛选/);
  const peer=await view({result,filter:"free",site:"rackrate.org"});
  assert.match(peer,/待核对表单 待核.*匹配 0 条.*凭证不全/);
  assert.doesNotMatch(peer,/EUR 19|全部合格项已处理|当日提交已达上限/);
});

test("a shared contact blocks only that pair, leaves eligibility intact and never turns an upsell into a second submission",async()=>{
  const site="flatkey.ai", target="https://flatkey.ai/";
  const result=queue([
    ["hold.org","free-ready"],["other.org","free-ready"],
    ["done.org","paid-review",{price:{currency:"USD",amount:40,duration:"monthly"}}],
  ],{holds:{"hold.org":"uncertain"},reviews:[{site,rows:[
    {publisher:"done.org",target,status:"submitted",submissionStatus:"OK"},
  ]}]});
  const free=await view({result,filter:"free"});
  assert.match(free,/合格目录数<\/dt><dd>3.*已提交<\/dt><dd>1.*可操作<\/dt><dd>1.*匹配 1 条.*other\.org/);
  assert.doesNotMatch(free,/USD 40|hold\.org/);
  assert.match(await view({result,filter:"hold"}),/匹配 1 条.*hold\.org.*外链建设 · 结果待核/);
  const price=await view({result,filter:"price"});
  assert.match(price,/匹配 1 条.*done\.org.*已提交.*待审核报价.*USD 40 monthly/);
  assert.match(await view({result,filter:"submitted"}),/匹配 1 条.*done\.org/);
  assert.doesNotMatch(price,/全部合格项已处理|<form|type="submit"/);
});

test("contradictory prices, stale evidence, material gates, history and restricted directories are never free leads", async()=>{
  const result=queue([
    ["positive.org","free-ready",{price:{currency:"USD",amount:99,duration:null}}],
    ["missing.org","free-ready",{price:null}],
    ["stale.org","free-ready",{observedAt:"2026-12-29T15:59:59Z"}],
    ["material.org","free-ready",{reasons:["material-fields"]}],
    ["locked.org","free-ready"],
    ["history.org","free-ready"],
  ],{reviews:[{site:"flatkey.ai",rows:[],history:[{publisher:"history.org",target:"https://flatkey.ai/models"}]}]});
  result.data.pool.automationProhibited.push("locked.org");
  const html=await view({result,filter:"free"});
  assert.match(html,/待核对表单 0.*匹配 0 条/);
  assert.doesNotMatch(html,/全部合格项已处理|href="https:\/\/history\.org/);
  assert.match(await view({result,filter:"hold"}),/匹配 4 条/);
  assert.match(await view({result,filter:"excluded"}),/匹配 1 条.*locked.org.*站方禁用自动化/);
});

test("a hidden SubmitDirs row remains a filter choice, not a completed pool",async()=>{
  const result=queue([["fazier.com","free-ready"]]);
  assert.match(await view({result,filter:"free"}),/匹配 0 条.*包含 SubmitDirs/);
  assert.match(await view({result,filter:"free",submitDirs:"include"}),/匹配 1 条.*fazier\.com/);
});

test("a site's exclusion takes precedence over a ready flag and a listing alone does not establish submission",async()=>{
  const result=queue([["excluded.org","free-ready"],["visible.org","live",{
    reservation:"a".repeat(64),evidenceHash:"b".repeat(64),listing:"https://visible.org/listing",confirmedSubmission:false,
  }]]);
  result.data.record.report.sites[0].rows.push({host:"excluded.org",stage:"excluded",name:"Excluded",
    reason:"product",submitted:false,holds:["ineligible"],listingUrl:null});
  const html=await view({result});
  assert.match(html,/合格目录数<\/dt><dd>1.*已提交<\/dt><dd>0.*已上线<\/dt><dd>1/);
  assert.match(html,/提交覆盖率<\/dt><dd>0\.0% \(0\/1\).*实际上线率<\/dt><dd>100\.0% \(1\/1\)/);
  assert.match(html,/待核对表单 0.*不符合本站条件 1/);
  assert.doesNotMatch(html,/全部合格项已处理/);
  const live=result.data.record.report.cycle.rows[1];
  live.observedAt="2026-12-29T15:59:59Z";
  assert.match(await view({result,filter:"live"}),/匹配 0 条/);
  assert.match(await view({result,filter:"expired"}),/匹配 1 条.*visible.org.*待核实公开链接/);
});
