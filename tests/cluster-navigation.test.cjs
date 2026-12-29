const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const React = require("react");
const {renderToStaticMarkup: render} = require("react-dom/server");
require("./register-ui-modules.cjs");
const {buildOverview, overviewPeriod, emptyDay} = require("../src/lib/library-overview.ts");
const {clusterWeek} = require("../src/lib/cluster-week.ts");

test("all six overview rows open the requested cluster site, week and metric", async t => {
  const period = overviewPeriod("2026-12-18", new Date("2026-12-20T04:30:00Z"));
  const week = period.start;
  const primary = {...buildOverview(period,{
    daily:new Map([[week,{...emptyDay(),organicSessions:431,clicks:103,impressions:407,organicRegistrations:12}]]),
    periods:[],positions:new Map([[week,6.4]]),
  }),editorial:{target:75,reserved:68,blocked:3,burst:1}};
  const peers = clusterWeek(period,[]);
  const sources = new Map([
    ["/api/seo/overview-progress?view=native-preview",{preview:null}],
    ["/api/seo/library-overview?planWeek="+week,primary],
    ["/api/seo/cluster-week?planWeek="+week,peers],
  ]);
  let params, selectedWeek, changeWeek;
  const load = Module._load;
  let ClusterSummary, Page;
  try {
    Module._load = function(name,...args) {
      if (name.endsWith(".module.css")) return {};
      if (name==="next/navigation") return {useSearchParams:()=>params,useRouter:()=>({push:url=>{selectedWeek=url;}})};
      if (name==="react") return {...React,useTransition:()=>[false,fn=>fn()]};
      if (name==="./DirectorySelect") return {DirectorySelect:({onChange})=>{changeWeek=onChange;return null;}};
      if (name==="./PageHeader") return {PageHeader:({active})=>React.createElement("nav",null,active)};
      if (name==="./AppLink") return ({href,children})=>React.createElement("a",{href},children);
      if (name==="./useSeoAnalytics") return {useOverviewRead:url=>({data:sources.get(url),pending:!sources.has(url)})};
      return load.call(this,name,...args);
    };
    ({ClusterSummary}=require("../src/components/ClusterDashboard.tsx"));
    Page=require("../src/app/clusters/page.tsx").default;
  } finally {Module._load=load;}

  const overview = render(React.createElement(ClusterSummary,{week,primary}));
  const unified=render(React.createElement(ClusterSummary,{week,primary,unified:true}));
  assert.match(unified,/站点表现.*洛杉矶时间/);
  assert.doesNotMatch(unified,/单日观测|周汇总|统计口径说明/);
  assert.doesNotMatch(unified,/六站 SEO 成果/);
  for(const domain of ["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org","jev-llm.com","mochichatbot.com"]){
    assert.ok(unified.includes("planWeek="+week+"&amp;site="+domain+"&amp;tab=sessions"),domain);
  }
  assert.doesNotMatch(overview,/查看全部|view=plan|\/library|\/work/);
  const links = [...overview.matchAll(/href="([^"]+)"/g)].map(m=>new URL(m[1].replaceAll("&amp;","&"),"https://test.invalid"));
  const sites = [{domain:"flatkey.ai",name:"Flatkey"},...peers.sites];
  const visit = async url => {
    params = url.searchParams;
    return render(await Page({searchParams:Promise.resolve(Object.fromEntries(params))}));
  };
  for (const {domain,name,monitor} of sites) {
    const row = links.filter(url=>url.searchParams.get("site")===domain);
    const legacy = new URL(row[0]);
    legacy.searchParams.set("tab","registrations");
    const legacyHtml = await visit(legacy);
    if(domain==="flatkey.ai"){
      assert.match(legacyHtml,/cluster-tab-registrations" aria-selected="true"/);
    }else{
      assert.match(legacyHtml,/cluster-tab-sessions" aria-selected="true"/);
      assert.doesNotMatch(legacyHtml,/cluster-tab-registrations|缺少区间去重注册|注册率/);
    }
    const tabs = ["sessions","sessions","clicks","impressions","position",...monitor?[]:["plan"],"issues"];
    assert.deepEqual(row.map(url=>url.searchParams.get("tab")),tabs,domain);
    for (const url of row) {
      const tab = url.searchParams.get("tab");
      assert.equal(url.pathname,"/clusters");
      assert.equal(url.searchParams.get("planWeek"),week);
      const html = await visit(url);
      assert.match(html,/<nav>clusters<\/nav>/);
      assert.equal(html.match(/aria-pressed="true"/g)?.length,1);
      assert.ok(html.includes('aria-pressed="true"><b>'+name+'</b>'),domain);
      assert.ok(html.includes('id="cluster-detail" aria-label="'+name+'"'),domain);
      assert.equal(html.match(/aria-selected="true"/g)?.length,1);
      assert.ok(html.includes('id="cluster-tab-'+tab+'" aria-selected="true"'),url.href);
      assert.ok(html.includes('id="cluster-panel-'+tab+'" aria-labelledby="cluster-tab-'+tab+'">'),url.href);
      if (monitor) assert.doesNotMatch(html,/cluster-tab-plan|周排期/);
      if (domain==="flatkey.ai") {
        assert.doesNotMatch(html,/冷启动基线|周计划待核/);
        if (tab==="clicks") assert.match(html,/12-18<\/time><strong>103 /);
        if (tab==="plan") assert.match(html,/配额 75 已占 68/);
      }
      changeWeek("2026-12-11");
      assert.equal(selectedWeek,"/clusters?planWeek=2026-12-11&site="+domain+"&tab="+tab);
    }
    await t.test(domain+" keeps its selection when the other data source arrives first",async()=>{
      const key = "/api/seo/"+(domain==="flatkey.ai"?"library-overview":"cluster-week")+"?planWeek="+week;
      const previous = sources.get(key);
      sources.delete(key);
      assert.doesNotMatch(await visit(row[0]),/id="cluster-detail"|aria-pressed="true"/);
      sources.set(key,previous);
    });
  }
  primary.research={day:period.today,cutoff:peers.interval.current.end,
    daily:[{site:"jev-llm.com",clicks:71,impressions:799,position:3.4}]};
  const pending=render(React.createElement(ClusterSummary,{week,primary}));
  assert.match(pending,/GSC 当日快报.*待核.*JEV.*799/s);
  assert.doesNotMatch(pending.split("<details")[0],/>799</);
  primary.research.cutoff="2026-12-10";
  assert.doesNotMatch(render(React.createElement(ClusterSummary,{week,primary})),/GSC 当日快报/);
  const jev=peers.sites.find(row=>row.domain==="jev-llm.com");
  Object.assign(jev.current,{sessions:153,sessionBasis:"period",sessionProvisional:false});
  Object.assign(jev.previous,{sessions:140,sessionBasis:"daily",sessionProvisional:false});
  const snapshot=primary.browserOverview={cutoff:peers.interval.current.end,status:"preliminary",
    ga4:[],gsc:[{site:jev.domain,clicks:12,impressions:423,position:6}]};
  const withDay=()=>render(React.createElement(ClusterSummary,{week,primary}));
  assert.match(withDay(),/当日快报.*aria-pressed="true">周汇总/s);
  assert.match(withDay(),/153<small>口径不同/);
  assert.doesNotMatch(withDay(),/>423<|\+13</);
  const detail=await visit(new URL("https://test.invalid/clusters?planWeek="+week+"&site=jev-llm.com&tab=clicks"));
  assert.match(detail,/当日快报.*GSC 点击 12.*展示 423.*不计入周汇总/s);
  assert.doesNotMatch(detail,/<strong>423/);
  const other=await visit(new URL("https://test.invalid/clusters?planWeek="+week+"&site=rougecue.org&tab=clicks"));
  assert.doesNotMatch(other,/展示 423/);
  snapshot.cutoff="2026-12-11";
  assert.doesNotMatch(withDay(),/当日快报/);
  delete primary.browserOverview;
  for (const value of ["plan","unknown"]) {
    const html = await visit(new URL("https://test.invalid/clusters?planWeek="+week+"&site=jev-llm.com&tab="+value));
    assert.match(html,/id="cluster-tab-sessions" aria-selected="true"/);
    assert.doesNotMatch(html,/cluster-tab-plan/);
  }
});
