require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { GROWTH_SITES, GROWTH_MARKETS } = require("../src/lib/growth-workspace.ts");
const { confirmedKeywordPage } = require("../src/lib/confirmed-keyword-targets.ts");
const { keywordPageRankKey } = require("../src/lib/keyword-page-ranking.ts");
const scope = { site: "all", country: "all", language: "all", search: "" };
const row = (keyword, patch = {}) => ({
  keyword, site: "flatkey.ai", country: "US", language: "en", topicId: "topic", topicName: "Cloud",
  membership: "formal", publishedUrls: [], plannedUrls: [], taskIds: [], workState: "planned", ...patch,
});
const workspace = targets => ({
  sites: GROWTH_SITES, markets: GROWTH_MARKETS, targets, opportunities: [row("observation")],
  quarter: { targetIds: ["frozen"], keywordCount: 1 }, reconciliation: { sources: [] },
});
const planned = { ...row("planned item"), id: "plan/1", deliveryDate: "2027-01-10" };
test("only admitted sources count, retaining site, market, unscheduled formal targets and the frozen denominator", () => {
  const data = workspace([
    row("research only", { membership: "opportunity", taskIds: ["not-scheduled"] }),
    row("pending review", { membership: "review" }), row("retired", { sourceActive: false }),
    row("placeholder", { topicId: null }), row("confirmed term"), row(" CONFIRMED   TERM "),
    row("confirmed term", { site: "rackrate.org" }), row("confirmed term", { country: "BR", language: "pt-BR" }),
    row("alquiler de GPU", { country: "ES", language: "es-ES" }),
    row("wrong language", { language: "en", wordLanguage: "pt-BR" }),
    row("planned item", { membership: "opportunity", taskIds: ["plan/1"], plannedUrls: ["https://flatkey.ai/planned"] }),
    row("unassigned", {country: null, language: null, plannedUrls: ["https://flatkey.ai/planned"]}),
  ]);
  const formal = confirmedKeywordPage(data, [planned], [], scope, "formal", 1);
  assert.equal(formal.pagination.total, 4);
  assert.deepEqual(formal.rows.map(row => row.language).sort(), ["en", "en", "es-ES","pt-BR"]);
  assert.equal(confirmedKeywordPage(data, [planned], [], { ...scope, language: "pt-BR" }, "formal", 1).pagination.total, 1);
  assert.ok(data.targets.some(item => item.language === "pt-BR"), "source history is preserved");
  const scheduled = confirmedKeywordPage(data, [planned], [], scope, "scheduled", 1);
  assert.deepEqual(scheduled.rows.map(item => item.keyword), ["planned item"]);
  assert.equal(scheduled.rows[0].tasks.length, 1);
  assert.equal(scheduled.rows[0].tasks[0].date, planned.deliveryDate);
  assert.equal(scheduled.rows[0].urls[0], "https://flatkey.ai/planned");
  assert.equal(data.quarter.keywordCount, 1);
});
test("an explicit core target and its original task merge without copying unrelated rank URLs or staging URLs", () => {
  const data = workspace([row("H100 RENTAL", { taskIds: ["plan/1"], rankUrl: "https://flatkey.ai/wrong",
    plannedUrls: ["https://example.org/bad"], publishedUrls: ["https://flatkey.ai/compute/gpus/h100"] })]);
  const core = confirmedKeywordPage(data, [{...planned, keyword: "h100 rental"}], [], {...scope, search: "/compute/gpus/h100"}, "core", 1);
  assert.equal(core.pagination.total, 1);
  assert.deepEqual(core.rows[0].urls, ["https://flatkey.ai/compute/gpus/h100"]);
  assert.deepEqual(core.rows[0].sources, ["core", "scheduled", "formal"]);
  assert.equal(core.rows[0].tasks.length, 1);
  assert.equal(confirmedKeywordPage(data, [], [], {...scope, search: "api de busca do google"}, "core", 1).pagination.total, 0);
  const spanish = [{keyword:"precio", url:"https://flatkey.ai/es/blog/costo"},
    {keyword:"wrong locale", url:"https://flatkey.ai/blog/bad"}, {keyword:"wrong site", url:"https://other.test/es/bad"}];
  const es = confirmedKeywordPage(data, [], spanish, {...scope, country: "ES"}, "backlinks", 1);
  assert.deepEqual(es.rows.map(item => [item.keyword,item.country,item.language]), [["precio","ES","es-ES"]]);
  assert.equal(confirmedKeywordPage(data, [], spanish, scope, "formal", 1).pagination.total, 1);
});

let received, readData, authorized = true, failSources = false;
const url = "https://flatkey.ai/blog/confirmed";
const fake = workspace(Array.from({ length: 11 }, (_, index) => row("confirmed " + index, {
  taskIds: ["task/" + index], publishedUrls: [url], workState: "completed",
})));
const load = Module._load;
Module._load = function(name, parent, ...args) {
  if (name === "./AppLink") return { __esModule:true, default: ({children,...props}) => React.createElement("a",props,children) };
  if (name === "./UiSelect") return {UiSelect: () => null};
  if (name === "./PageHeader" || name === "@/components/PageHeader") return {PageHeader: () => null};
  if (name === "./FeedbackButton") return {FeedbackButton: () => null};
  if (name === "./useSeoAnalytics") return {useSeoRead: path => {received = path;return {data:readData};}};
  if (name.endsWith(".module.css")) return {};
  if (name === "@/lib/seo-analytics-access") return {analyticsLocalPreview: () => true, authorizeAnalyticsRead: () => authorized, privateAnalyticsHeaders: {"Cache-Control":"private, no-store"}};
  if (name === "@/lib/services/ranking-coverage-access") return {authorizeSavedRankingCoverage: () => false};
  if (name === "@/lib/services/growth-workspace") return {loadGrowthDashboardWorkspace: async () => fake};
  if (name === "@/lib/services/growth-strategy") return {loadGrowthStrategy: async () => {if (failSources) throw new Error("offline");return {};}};
  if (name === "@/lib/services/growth-quarter-deliveries") return {};
  if (name === "@/lib/services/backlinks") return {readSpanishKeywordBindings: async () => {if (failSources) throw new Error("offline");return [];}};
  if (name === "@/lib/services/keyword-page-ranking") return {loadKeywordPageRanks: async bindings => {
    if (failSources) throw new Error("offline");
    return {partial:false,ranks:new Map(bindings.map(binding => [keywordPageRankKey(binding), {binding, source:"gsc",position:12.5,checkedAt:"2026-12-11"}]))};
  }};
  if (name === "@/lib/read-profile") return {};
  if (name === "server-only") return {};
  return load.call(this,name,parent,...args);
};
const {GET} = require("../src/app/api/seo/growth/route.ts");
const request = query => GET(new Request("https://example.org/api/seo/growth?view=confirmed-targets" + query));
test("authenticated read paginates before exact page ranking, validates filters and reports partial coverage", async () => {
  authorized = false;
  assert.equal((await request("")).status,401);
  authorized = true;
  for (const query of ["&source=candidate","&page=0","&q=x&q=y","&pool=opportunity"]) assert.equal((await request(query)).status,400);
  const response = await request("&source=formal&page=2");
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const data = await response.json();
  assert.deepEqual(data.pagination,{total:11,page:2,pageCount:2});
  assert.equal(data.rows.length,1);
  assert.equal(data.rows[0].ranking.position,12.5);
  failSources = true;
  const partial = await (await request("&source=formal&page=2")).json();
  failSources = false;
  assert.equal(partial.rankPartial,true);
  assert.equal(partial.rows[0].ranking,null);
  assert.equal(partial.incomplete.length,2);
});
test("default target page separates secondary views, real tasks, GSC average and independent maintenance", async () => {
  const page = require("../src/app/opportunities/page.tsx").default;
  readData = await (await request("&source=formal&page=2")).json();
  const element = await page({searchParams:Promise.resolve({q:"confirmed 10",country:"jp",region:"es",language:"en"})});
  const html = renderToStaticMarkup(element);
  assert.match(received,/view=confirmed-targets/);
  assert.doesNotMatch(received,/[?&](country|region|market)=/);
  assert.match(received,/language=en/);
  assert.doesNotMatch(html,/aria-label="目标市场"/);
  assert.match(html,/GSC 均位 12.5/);
  assert.doesNotMatch(html,/SERP 第|observation|季度新词排期/);
  for (const href of [url,"/work/task%2F10","/results?view=work","/results?view=rankings","/opportunities?tab=quarter","/opportunities?tab=hotspots"]) {
    assert.ok(html.includes('href="' + href + '"'),href);
  }
  for(const tab of ["quarter","hotspots","keywords","published"]) {
    const old = await page({searchParams:Promise.resolve({tab})});
    assert.equal(old.props.initialTab,tab);
  }
});
