const assert = require("node:assert/strict"), { test } = require("node:test");
const fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");
const root = path.resolve(__dirname, ".."), originalLoad = Module._load;
const React = require("react"), { renderToStaticMarkup: render } = require("react-dom/server");
const fixtures = new Map();
const overviewReads = new Map();
const overviewRange = { start: "2026-11-17", end: "2026-11-23" };
let rangeReady = true, automaticRange = true;
let activeRange = overviewRange;
let listQuery = "";
let listRead;
let _lastTrafficUrl;
let overviewTrafficPeriod = "week";
let applyListRange;
let nextWeekClick;
let catalogRequests;
Module._load = function(name, parent, ...rest) {
  if (parent?.filename.endsWith("/services/seo-closeout-overview.ts")) {
    if (name === "server-only" || name === "../prisma" || name === "./growth-workspace" || name === "./keyword-page-ranking") return {};
  }
  if (name === "react" && parent?.filename.endsWith("/SeoTrafficPeriods.tsx")) {
    const react = originalLoad.call(this, name, parent, ...rest);
    return { ...react, useState: initial => react.useState(initial === "week" ? overviewTrafficPeriod : typeof initial === "function" ? "2026-11-18" : initial) };
  }
  if (name === "react/jsx-runtime" && parent?.filename.endsWith("/SeoWorkWorkspace.tsx")) {
    const runtime = originalLoad.call(this, name, parent, ...rest);
    return { ...runtime, jsx(type, props, key) {
      if (type === "button" && props.children === "下周排期") nextWeekClick = props.onClick;
      return runtime.jsx(type, props, key);
    } };
  }
  if (name === "./AppLink" || name === "@/components/AppLink") return { __esModule:true, default:({ children,prefetch:_prefetch,...props }) => React.createElement("a",props,children) };
  if (name === "./PageHeader" || name === "./UiSelect" || name === "./FeedbackButton") return { PageHeader:()=>React.createElement("nav",{ "aria-label":"主导航" }), UiSelect:props=>React.createElement("select",{"aria-label":props["aria-label"]}), FeedbackButton:()=>null };
  if (name === "./SeoDateControl") return { listDateParamKeys:["range","rangeStart","rangeEnd"], useSeoRange:()=>({ range:activeRange, comparison:null, ready:rangeReady, isDefault:automaticRange }),
    SeoDateControl:({pending,value,cutoffOnly})=>React.createElement("button",{"aria-label":cutoffOnly ? "选择统计截止日期" : "选择时间", "aria-busy":pending||undefined},
      cutoffOnly ? "统计截至 " + value.range.end : value.range.start + " — " + value.range.end),
    useSeoListDateRange:()=>({ preset:new URLSearchParams(listQuery).get("range") ?? "week", range:activeRange, apply:applyListRange }),
    SeoListDateControl:({pending})=>React.createElement("button",{"aria-label":"筛选日期", "aria-busy":pending||undefined}) };
  if (name === "next/navigation") return { useSearchParams:()=>new URLSearchParams(listQuery) };
  if (name === "next/link") return { useLinkStatus:()=>({pending:false}) };
  if (name === "./useFeedbackRouter") return { useFeedbackRouter:()=>({}) };
  if (name === "./RankingTrend") return { RankingTrend:({ chartsOnly, overview }) => overview && chartsOnly ? React.createElement("h2", null, "上榜关键词数趋势") : null };
  if (name === "./useSeoAnalytics") return { useSeoRead:(url,_options) => {
    if (url && /\/(SeoPageCatalog|SeoBusinessAnalytics)\.tsx$/.test(parent?.filename)) catalogRequests?.push(url);
    if (parent?.filename.endsWith("/TrafficRegistrationSummary.tsx") ) _lastTrafficUrl=url;
    return { data:fixtures.get(url) ?? null, error:null, loading:false, retry() {}, ...(url?.includes("workList=1") ? listRead : overviewReads.get(url)) };
  }, useOverviewRead:url => ({ data:null, error:null, loading:false, retry() {}, ...overviewReads.get(url) }), numberText:String, shanghaiStamp:String, analyticsUrl:(range,urls,country) => `/api/seo/analytics?start=${range.start}&end=${range.end}${country!=="all"?`&country=${country}`:""}` };
  if (name.endsWith(".module.css")) return new Proxy({}, {get:(_,key)=>key === "__esModule"?false:String(key)});
  return originalLoad.call(this,name.startsWith("@/")?path.join(root,"src",name.slice(2)):name,parent,...rest);
};
for(const extension of [".ts",".tsx"]) require.extensions[extension]=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,file);
const { keywordCircleLayout } = require("../src/components/growth-network-layout.ts");
const { acquisitionComparisonRanges } = require("../src/lib/seo-date-range.ts");
const { seoAcquisitionSites } = require("../src/lib/seo-earned-acquisition.ts");
const { GoalPlot, LinePlot } = require("../src/components/OverviewCharts.tsx");
const { OverviewGoalCharts, OverviewKeywordProgress } = require("../src/components/OverviewGrowthCharts.tsx");
const { GrowthTopicWorkspace } = require("../src/components/GrowthTopicWorkspace.tsx");
const { SeoTrafficPeriods } = require("../src/components/SeoTrafficPeriods.tsx");
const { SeoOverview } = require("../src/components/SeoOverview.tsx");
const { NativeSessions } = require("../src/components/NativeSessions.tsx");

test("the native card displays four independent sites and keeps absent, empty and measured zero separate",t=>{
  const url="/api/seo/overview-progress?view=native-preview";
  t.after(()=>overviewReads.delete(url));
  const view=()=>render(React.createElement(NativeSessions,{week:"2026-12-25"}));
  overviewReads.set(url,{pending:true});
  assert.match(view(),/正在读取/);
  overviewReads.set(url,{data:{preview:null}});
  assert.equal(view().match(/aria-expanded="false"/g).length,4);
  assert.match(view(),/aria-controls="source-rackrate.org".*rackrate.org · 来源/);
  assert.match(view(),/GA4 · 0\/2 · Search Console · 0\/1/);
  assert.doesNotMatch(view(),/覆盖率 100%|>0<\/td>/);
  overviewReads.set(url,{error:"unavailable"});
  assert.match(view(),/role="alert".*重新加载/);
  const observedAt="2026-12-28T03:20:45Z";
  const row={metric:"totalSessions",sessions:0,quality:"observed",observedAt};
  const search={status:"partial",clicks:0,impressions:8,position:3.125,observedAt};
  const flat={site:"flatkey.ai",ga4Timezone:"America/Los_Angeles",rows:[row],search};
  const sites=[flat,...["rackrate.org","modelfit.cc","rougecue.org"].map(site=>({...flat,site,rows:[],search:undefined}))];
  const preview={sites,date:"2026-12-27",pendingDate:"2026-12-28",timezone:flat.ga4Timezone};
  overviewReads.set(url,{data:{preview}});
  const partial=view();
  assert.match(partial,/GA4 · 1\/2 · Search Console · 1\/1/);
  assert.match(partial,/GSC 部分数据.*>0<\/td>.*待核.*>0%<\/td>.*3\.125/);
  assert.equal(partial.match(/<time /g).length,1);
  assert.match(partial,/planWeek=2026-12-25&amp;tab=issues/);
  flat.rows.push({...row,metric:"organicSessions",quality:"empty",sessions:null,observedAt:"2026-12-28T03:41:01Z"});
  const empty=view();
  assert.match(empty,/没有数据/);
  assert.equal(empty.match(/<time /g).length,2);
  assert.doesNotMatch(empty,/GA4 原生报告已核实/);
  const source="a".repeat(64),digest="f".repeat(64);
  const proof={site:"flatkey.ai",totalSessions:{source},organicSessions:{source},search:{source}};
  overviewReads.set(url,{data:{preview,evidence:{revision:1,digest,sites:[proof]}}});
  const details=view();
  assert.equal(details.split(source).length,2);
  assert.match(details,/全站会话数 \/ 自然搜索会话数 \/ Search Console/);
  assert.match(details,/<details><summary>来源哈希 · SHA-256<\/summary>/);
  assert.doesNotMatch(details,/ · {2}· /);
  assert.match(details,new RegExp(digest));
});
const { SeoWorkWorkspace } = require("../src/components/SeoWorkWorkspace.tsx");
const { PageHeader } = require("../src/components/PageHeader.tsx");
const { PreviewModeProvider } = require("../src/components/PreviewMode.tsx");

test("each primary destination highlights one item in the shared navigation",()=>{
  const entries=[["overview","/","总览"],["portfolio","/portfolio","项目地图"],["automations","/automations","自循环"],["opportunities","/library","总词库"],["backlinks","/backlinks","外链库"],["cold-library","/cold-library","冷启动库"],["model-details","/model-details","模型详情"],["retirements","/retirements","废弃页面"],["knowledge","/knowledge","SEO 研究与运营"]];
  for (const [active,path] of entries) {
    const html=render(React.createElement(PageHeader,{active}));
    const nav=html.match(/<nav[^>]+aria-label="主导航"[^>]*>[\s\S]*?<\/nav>/)[0];
    const links=[...nav.matchAll(/<a ([^>]+)>[\s\S]*?<span>([^<]+)<\/span><\/a>/g)];
    assert.deepEqual(links.map(([,attrs,label])=>[attrs.match(/href="([^"]*)"/)[1],label]), entries.map(([,href,label])=>[href,label]));
    assert.doesNotMatch(nav,/优化效果|关键词建设|外链建设|定时任务|关键词目标/);
    assert.equal(nav.match(/aria-current="page"/g)?.length,1);
    assert.ok(links.find(([,attrs])=>attrs.includes('aria-current="page"'))[1].includes('href="'+path+'"'));
  }
});

test("legacy competitor and daily routes highlight the unified research destination",()=>{
  for(const active of ["competitors","daily-seo-work-items"]){
    const html=render(React.createElement(PageHeader,{active}));
    assert.match(html, /href="\/knowledge"[^>]*aria-current="page"/);
    assert.doesNotMatch(html, /href="\/(?:competitors|daily-seo-work-items)"/);
  }
});

test("result notifications are separate from the nine main links",()=>{
  const html = render(React.createElement(PageHeader, { active: "results" }));
  const nav = html.match(/<nav[^>]+aria-label="主导航"[^>]*>[\s\S]*?<\/nav>/)[0];
  assert.equal(nav.match(/<a /g)?.length, 9);
  assert.doesNotMatch(nav, /href="\/results"|aria-current/);
  assert.match(html, /href="\/results"[^>]*aria-current="page"[^>]*aria-label="消息中心"/);
  assert.match(html, /src="\/flatkey-mark.svg"/);
  assert.doesNotMatch(html, /<select|全部国家/);
  assert.match(html, /aria-controls="workspace-navigation" aria-expanded="false"/);
});

test("retired credential controls remain hidden and logout is an independent action",()=>{
  const html=render(React.createElement(PageHeader,{active:"credentials"}));
  const nav=html.match(/<nav[^>]+aria-label="主导航"[^>]*>[\s\S]*?<\/nav>/)[0];
  assert.doesNotMatch(nav,/定时任务|接入凭证/);
  assert.doesNotMatch(html,/href="\/credentials"|接入凭证/);
  assert.doesNotMatch(nav,/退出登录/);
  assert.match(html,/<form[^>]+action="\/api\/auth\/logout"[^>]*>[\s\S]*?退出登录/);
  assert.doesNotMatch(html,/GA4 全渠道实时报告|数据基础|<details/);
  const preview=render(React.createElement(PreviewModeProvider,{enabled:true},React.createElement(PageHeader,{active:"overview"})));
  assert.doesNotMatch(preview,/退出登录|<select|全部国家/);
});

test("traffic reads stay in their own panel and goal failures have independent retry",()=> {
  const strategyUrl="/api/seo/growth/strategy?view=overview-goal";
  const trafficUrl="/api/seo/analytics?view=traffic-overview";
  overviewReads.set(strategyUrl,{loading:true});
  try {
    const rankingPending=render(React.createElement(SeoOverview));
    assert.doesNotMatch(rankingPending,/data-page-loading|\sinert=/);
    assert.match(rankingPending,/正在读取季度流量目标/);
    overviewReads.set(trafficUrl,{loading:true});
    const pending=render(React.createElement(SeoOverview));
    assert.doesNotMatch(pending,/data-page-loading|\sinert=/);
    assert.match(pending,/正在读取流量与注册归档/);
    assert.match(pending,/加载关系图/);
    overviewReads.delete(trafficUrl);
    overviewReads.set(strategyUrl,{error:"数据读取超时，请重试"});
    const settled=render(React.createElement(SeoOverview));
    assert.doesNotMatch(settled,/data-page-loading|\sinert=/);
    assert.match(settled,/role="alert"><span>数据读取超时，请重试<\/span><button[^>]*>重新加载/);
  } finally {
    overviewReads.clear();
  }
});

test("rolling panels keep a fixed LA cutoff while unrelated archive reads load",()=>{
 try {
  rangeReady=true; activeRange={start:"2026-11-21",end:"2026-11-27"};
  const html=render(React.createElement(SeoTrafficPeriods,{overview:{...overviewRange,modules:{complete:false,sessions:{}},moduleDays:[],daily:[]}}));
  assert.match(html,/近 7 天/);assert.match(html,/近 30 天/);
  assert.doesNotMatch(html,/完整自然月|周度环比|六站周流量趋势/);
 } finally {rangeReady=true;automaticRange=true;activeRange=overviewRange;overviewReads.clear();}
});

test("overview places the latest delivery card after goals and before traffic", () => {
  const url = "/api/seo/overview-progress?view=weekly-delivery";
  overviewReads.set(url, { data: { weeks: [
    { start: "2026-12-11", end: "2026-12-17", inProgress: true, blog: 297, landing: 9 },
    { start: "2026-12-04", end: "2026-12-10", inProgress: false, blog: 300, landing: 8 },
  ] } });
  try {
    const html = render(React.createElement(SeoOverview));
    assert.match(html, /收官季目标进度[\s\S]*最近一周博客与落地页交付[\s\S]*SEO 总成果流量趋势[\s\S]*上榜关键词数趋势/);
    assert.match(html, /2026-12-17[\s\S]*本周进行中[\s\S]*<dt>博客<\/dt><dd>297<\/dd>[\s\S]*<dt>落地页<\/dt><dd>9<\/dd>/);
    assert.doesNotMatch(html, /datetime="2026-12-04"|集群站点流量趋势/);
  } finally {
    overviewReads.delete(url);
  }
});

test("work date filtering keeps the filters interactive and only retains stale rows while the list loads",()=>{
  listQuery="range=custom";
  listRead={hasSettled:true,pending:true,loading:true,previousUrl:"/api/seo/workflow?range=week",previousData:{storage:"database",pagination:{page:1,pageSize:10,total:1,pageCount:1},tasks:[{id:"original-task",title:"原任务标题",siteDomain:"flatkey.ai",displayStatus:"scheduled",owner:"Codex"}]}};
  try {
    const html=render(React.createElement(SeoWorkWorkspace));
    assert.match(html,/aria-label="筛选日期" aria-busy="true"/);
    assert.match(html,/<div inert="">[\s\S]*?原任务标题/);
    assert.doesNotMatch(html,/data-page-loading|正在读取工作任务/);
    assert.match(html,/每页 10 项/);
  } finally {listQuery="";listRead=undefined;}
});

test("the work board shortcut applies next week through the date control", () => {
  const calls = [];
  applyListRange = (...args) => calls.push(args);
  try {
    const html = render(React.createElement(SeoWorkWorkspace));
    assert.match(html, /<button type="button"[^>]*>下周排期<\/button>/);
    nextWeekClick();
    assert.deepEqual(calls, [["nextWeek"]]);
    listQuery = "range=nextWeek";
    assert.doesNotMatch(render(React.createElement(SeoWorkWorkspace)), /<button[^>]*>下周排期<\/button>/);
  } finally { applyListRange = undefined; nextWeekClick = undefined; listQuery = ""; }
});

test("work board shows the saved business-week plan without counting language gaps twice", () => {
  listRead = { data: { storage: "database", pagination: { page: 1, pageSize: 10, total: 0, pageCount: 1 }, tasks: [],
    workBoardPlan: { range: { start: "2026-11-27", end: "2026-12-03" }, plan: { id: "original-plan", version: 1, taskIds: ["friday", "thursday"],
      gaps: [{ category: "optimizedPages", count: 10 }, { category: "clusterLanding", count: 7 }, { category: "blogEn", count: 3 }],
      notes: "11/30 核对旧文\n12/01 核对 <待定> 落地页", datedGaps: [
        { date: "2026-11-30", gaps: [{ category: "optimizedPages", count: 2, siteDomain: "flatkey.ai" }] },
      ] } } } };
  try {
    const html = render(React.createElement(SeoWorkWorkspace));
    assert.match(html, /aria-label="业务周正式排期"[\s\S]*?2026-11-27 — 2026-12-03[\s\S]*?已排 (?:<!-- -->)?2(?:<!-- -->)? 项[\s\S]*?17(?:<!-- -->)? 项交付缺口/);
    assert.match(html, /aria-label="排期缺口"[\s\S]*?Flatkey 常规优化[\s\S]*?RackRate／ModelFit 落地页[\s\S]*?英文源文/);
    assert.match(html, /<details[^>]*><summary>每日交付缺口<\/summary>/);
    assert.match(html, /aria-label="按日登记的排期缺口"[\s\S]*?<time dateTime="2026-11-30">2026-11-30<\/time>[\s\S]*?Flatkey 常规优化 2/);
    assert.doesNotMatch(html, /<time dateTime="2026-12-01">|核对旧文|核对 &lt;待定&gt;/);
  } finally { listRead = undefined; }
});
test("1600-word graph is complete, deterministic across reorder/rank updates, and bounded by one circle",()=>{
  const topics=Array.from({length:64},(_,i)=>({id:`topic:${i}`,site:"flatkey.ai",topicId:`t${i}`,name:`Topic ${i}`}));
  const targets=Array.from({length:1600},(_,i)=>({id:`w${i}`,keyword:`keyword ${i}`,site:"flatkey.ai",topicId:`t${i%64}`,rank:i%100+1}));
  const first=keywordCircleLayout([...targets,{...targets[4],id:"zz-alias",keyword:"KEYWORD 4"}],topics);
  const second=keywordCircleLayout([...targets].reverse().map(row=>({...row,rank:null})),[...topics].reverse());
  assert.equal(first.points.length,1600);assert.equal(first.clusters.length,64);
  assert.deepEqual(first.points.map(p=>[p.target.id,p.x,p.y]),second.points.map(p=>[p.target.id,p.x,p.y]));
  assert.ok(first.points.every(p=>Math.hypot(p.x-300,p.y-300)+p.radius<285));
  for(const p of first.points){const cluster=first.clusters.find(c=>c.id===p.clusterId);assert.ok(Math.hypot(p.x-cluster.x,p.y-cluster.y)<cluster.radius);}
});
test("goal cards omit scale-zero captions while preserving a verified zero",()=>{
  const missing=render(React.createElement(GoalPlot,{label:"流量",value:null,goal:3000,unit:"次"}));
  assert.match(missing,/暂缺有效数值/);
  assert.doesNotMatch(missing,/fill="#4285dc"|>0 次<|<strong>—<small>/);
  const zero=render(React.createElement(GoalPlot,{label:"流量",value:0,goal:3000,unit:"次"}));
  assert.match(zero,/<strong>0<small>次<\/small><\/strong>/);
  assert.doesNotMatch(zero,/>0 次</);
});
test("the closeout shows six-site rolling seven total and rolling thirty daily average",()=>{
  const traffic={mode:"rolling",daysRemaining:71,period:{start:"2026-11-19",end:"2026-11-25"},sessions:1669,sources:{organic:1600,referrals:69},
    monthly:{start:"2026-10-27",end:"2026-11-25",dailySessions:7137/30},fallback:null};
  const html=render(React.createElement(OverviewGoalCharts,{traffic}));
  assert.match(html,/流量截至 11月25日/);
  assert.match(html,/六站 SEO 成果会话/);
  assert.match(html,/<dt>最近 7 日合计<\/dt><dd[^>]*>1,669 <small>次<\/small>/);
  assert.match(html,/<dt>近 30 日日均<\/dt><dd[^>]*>237\.9 <small>次\/天<\/small><\/dd><p>10月27日–11月25日<\/p>/);
  assert.match(html,/自然搜索 1,600 次 · 非广告外链 69 次/);
  assert.match(html,/<dt>季度日均目标<\/dt><dd>1,075 <small>次\/天<\/small>/);
  assert.doesNotMatch(html,/本周日均目标|最后一周日均目标/);
  assert.match(html,/季度目标达成率 <b>22\.1%<\/b>（按近 30 日日均）/);
  assert.match(html,/距目标 837\.1 次\/天/);
  assert.doesNotMatch(html,/预估周目标与实际|各周日均流量目标与实际|核心关键词排名目标|核心关键词明细|全部关键词前100覆盖|已获排名关键词中前50|>0 %</);
});

test("core rankings use the latest exact saved capture for the bound page and market", () => {
  const { closeoutCoreRead } = require("../src/lib/services/seo-closeout-overview.ts");
  const hit = { keyword: "api gemini preço", country: "BR", language: "pt-BR", site: "flatkey.ai",
    url: "https://flatkey.ai/pt/blog/gemini-api-pricing", rank: 7, source: "serp", exact: true, complete: true,
    checkedAt: "2026-12-09T16:00:00.000Z", captureState: "ranked" };
  const read = rows => closeoutCoreRead({ targets: [] }, new Map(), new Map(), new Map(), null, rows)
    .find(row => row.keyword === hit.keyword && row.country === "BR");
  const otherBindings = [{ ...hit, site: "rackrate.org" }, { ...hit, country: "US", language: "en" },
    { ...hit, url: "https://flatkey.ai/pt" }, { ...hit, exact: false }];
  assert.equal(read(otherBindings).rank, null);
  assert.equal(read([...otherBindings, hit, { ...hit, rank: 16 }]).rank, 7);
  assert.equal(read([hit]).rankObservedAt, hit.checkedAt);
  const newerMiss = { ...hit, rank: null, url: null, complete: false, captureState: "incomplete",
    checkedAt: "2026-12-10T10:00:00.000Z" };
  assert.equal(read([hit, newerMiss]).rank, null);
  const { resolveKeywordPageRank } = require("../src/lib/keyword-page-ranking.ts");
  const binding = { keyword: hit.keyword, site: hit.site, country: hit.country, language: hit.language, url: hit.url };
  const metric = { position: 7.49, impressions: 37, clicks: 1, start: "2026-11-10", end: "2026-12-07", ctr: 100 / 37 };
  assert.equal(resolveKeywordPageRank(binding, [hit], metric).source, "serp");
  assert.equal(resolveKeywordPageRank(binding, [hit, newerMiss], metric).position, 7.49);
  for (const other of [{ url: "https://flatkey.ai/pt/another" }, { country: "US" }, { language: "en" },
    { keyword: "similar keyword" }, { url: hit.url + "?version=alternate" }]) {
    assert.equal(resolveKeywordPageRank({ ...binding, ...other }, [hit]), null);
  }
  assert.equal(resolveKeywordPageRank({ ...binding, url: hit.url + "/" }, [hit]).position, 7);
  assert.equal(resolveKeywordPageRank(binding, [], { ...metric, impressions: 0 }), null);
});

test("the overview reads reviewed Spanish bindings, reports gaps and retains the English plan", () => {
  const { overviewMarketBindings, closeoutMarketKeywordRead } = require("../src/lib/services/seo-closeout-overview.ts");
  const word = { keyword: "precios de Gemini API", url: "https://flatkey.ai/es/blog/gemini-api-pricing" };
  const { marketWords, marketKeywordNote } = overviewMarketBindings([word, word]);
  assert.equal(marketKeywordNote, undefined);
  assert.deepEqual([...new Set(marketWords.map(row => row.language))], ["en", "es-ES"]);
  assert.equal(marketWords.filter(row => row.keyword === word.keyword).length, 1);
  const measured = closeoutMarketKeywordRead({}, new Map(), [], marketWords);
  assert.equal(measured.find(row => row.keyword === word.keyword).url, word.url);
  for (const url of ["https://domain.example/es/test", "https://flatkey.ai/pt/blog/test", "not-an-address"]) {
    const result = overviewMarketBindings([{ ...word, url }]);
    assert.match(result.marketKeywordNote, /待核实/);
    assert.ok(result.marketWords.every(row => row.language === "en"));
  }
  const partial = overviewMarketBindings(null);
  assert.match(partial.marketKeywordNote, /读取失败/);
  const warning = render(React.createElement(OverviewKeywordProgress, { growth: { data: partial } }));
  assert.match(warning, /西语核心词绑定读取失败/);
  assert.doesNotMatch(warning, /api gemini preço|日本 · 日语|新加坡 · 简中/);
});

test("English and Spanish share a single keyword table with separate SERP and GSC positions for each page", () => {
  const growth = { data: { core: [
    { country: "BR", language: "pt-BR", keyword: "api gemini preço", url: "https://flatkey.ai/pt/blog/gemini-api-pricing" },
    { country: "US", language: "en", keyword: "gpu rental prices", url: "https://flatkey.ai/blog/gpu-rental-prices-guide",
      rank: 5, metrics: { impressions: 38, clicks: 1, ctr: 100 / 38, position: 7.5, end: "2026-12-05" }, otherPages: [] },
    { country: "US", language: "en", keyword: "gemini api pricing", url: "https://flatkey.ai/blog/gemini-api-pricing",
      rank: 10, metrics: { impressions: 1, clicks: 0, ctr: 0, end: "2026-12-05" }, otherPages: [] },
    { country: "ES", language: "es-ES", keyword: "precios api claude", url: "https://flatkey.ai/es/blog/claude-api-pricing-explained",
      rank: null, ranking: { source: "gsc", position: 12, checkedAt: "2026-12-05", binding: { country: "ES", url: "https://flatkey.ai/es/blog/claude-api-pricing-explained" } },
      metrics: { impressions: 7, clicks: 1, ctr: 100 / 7, position: 12, end: "2026-12-05" }, otherPages: [] },
    { country: "ES", language: "es-ES", keyword: "precio de tokens", url: "https://flatkey.ai/es/pricing",
      rank: 6, ranking: { source: "serp", position: 6, checkedAt: "2026-12-02", binding: { country: "ES", url: "https://flatkey.ai/es/pricing" } },
      metrics: { impressions: 2, clicks: 1, ctr: 50, position: 8.9, end: "2026-12-05" }, otherPages: [] },
    { country: "US", language: "en", keyword: "h100 rental", url: "https://flatkey.ai/compute",
      rank: 78, metrics: { impressions: 987, clicks: 21, ctr: 2.1, end: "2026-12-05" }, otherPages: [] },
  ], marketKeywords: [
    { country: "BR", language: "pt-BR", keyword: "seedance 2.5 api", url: "https://flatkey.ai/pt/models/seedance-2.5", rank: 2 },
    { country: "ES", language: "es-ES", keyword: "seedance 2.5 api", url: "https://flatkey.ai/es/models/seedance-2.5", rank: 4 },
    { country: "US", language: "en", keyword: "h100 rental", url: "https://flatkey.ai/compute/gpus/h100",
      rank: 14, metrics: { impressions: 53, clicks: 5, ctr: 9.4, end: "2026-12-05" } },
  ] } };
  const renderKeywords = (read = growth) => render(React.createElement(OverviewKeywordProgress, { growth: read }));
  const getRow = (html, word) => [...html.matchAll(/<tr>.*?<\/tr>/g)].map(row => row[0]).find(row => row.includes(">" + word + "</th>"));
  const loading = renderKeywords({ loading: true, data: null });
  assert.match(loading, /aria-label="英语与西语核心关键词" aria-busy="true"/);
  assert.match(getRow(loading, "gpu rental prices"), />读取中</);
  assert.doesNotMatch(loading, /没有排名|未取得排名/);

  const failed = renderKeywords({ error: "数据读取超时，请重试", data: null, retry() {} });
  assert.match(failed, /role="alert".*重新加载/);
  assert.match(getRow(failed, "gpu rental prices"), />读取失败</);
  assert.doesNotMatch(failed, /没有排名|未取得排名/);

  const html = renderKeywords();
  assert.doesNotMatch(html, /读取中|读取失败|aria-busy="true"|role="tab|核心关键词市场|没有排名/);
  assert.equal(html.match(/<table /g)?.length, 1);
  assert.match(html, /role="region" aria-label="英语与西语关键词明细"/);
  assert.match(html, /<thead>.*关键词.*国家与语言.*优先级.*预估声量.*SERP 自然名次.*GSC 平均位置.*绑定页面.*展示.*点击.*CTR/);
  assert.equal(html.match(/>gpu rental prices<\/th>/g)?.length, 1);
  assert.match(getRow(html, "gpu rental prices"), /美国 · 英语.*重点突破.*200.*>5<.*>7.5<.*截至 2026-12-05.*\/blog\/gpu-rental-prices-guide.*>38<.*>1<.*>2.6%/);
  assert.match(getRow(html, "gemini api pricing"), />0<.*>0%/);
  assert.match(getRow(html, "precios api claude"), />未取得排名<.*GSC 近 28 个完整日平均位置.*>12<.*>7<.*>1<.*>14.3%/);
  assert.match(getRow(html, "b200 rental"), />未取得排名</);
  assert.doesNotMatch(html, /巴西 · 葡语|api gemini preço|\/pt\/models|日本 · 日语|新加坡 · 简中/);
  assert.match(getRow(html, "precio de tokens"), /西班牙 · 西语.*>6<.*>8.9<.*\/es\/pricing/);
  const rows = [...html.matchAll(/<tr>.*?<\/tr>/g)].map(row => row[0]);
  const seedance = rows.filter(row => row.includes(">seedance 2.5 api</th>"));
  assert.equal(seedance.length, 2);
  assert.match(seedance[1], /西班牙 · 西语.*>4<.*\/es\/models\/seedance-2.5/);
  assert.match(seedance[0], /美国 · 英语.*flatkey.ai\/models\/seedance-2.5/);
  const h100 = rows.filter(row => row.includes(">h100 rental</th>"));
  assert.equal(h100.length, 2);
  assert.match(h100[0], />14<.*\/compute\/gpus\/h100.*>53<.*>5<.*>9.4%/);
  assert.doesNotMatch(h100[0], />78<|>987</);
  assert.match(h100[1], /季度目标.*>78<.*\/compute".*>987</);
  assert.doesNotMatch(h100[1], /\/gpus\/h100|>53</);
});

test("the overview keeps the ranking trend, topic network and indexing without the retired panels", () => {
  const html = render(React.createElement(SeoOverview));
  for (const id of ["flatkey-traffic-registration", "core-keywords", "topic-network"]) {
    assert.match(html, new RegExp(`href="#${id}"`));
    assert.equal(html.split(`id="${id}"`).length, 2);
  }
  assert.match(html, /上榜关键词数趋势[\s\S]*?核心关键词明细[\s\S]*?话题关系图[\s\S]*?GSC 404 修复进度/);
  assert.doesNotMatch(html, /历史目标词监控趋势|排名页面模块|近七天任务完成进度|近七天任务逐日进度|近期优化效果|查看全部优化效果/);
});
test("overview prioritizes comparable effects over newer pages awaiting data", () => {
  const { overviewRecentEffects } = require("../src/lib/seo-overview-progress.ts");
  const pages = Array.from({ length: 8 }, (_, index) => ({
    url: `https://flatkey.ai/blog/new-${index}`, day: "2026-12-02", before: null, latest: null,
  }));
  const search = { url: "https://flatkey.ai/blog/search", day: "2026-11-26",
    before: { clicks: 0, impressions: 4 }, latest: { clicks: 1, impressions: 10 } };
  const sessions = { url: "https://flatkey.ai/blog/sessions", day: "2026-11-25",
    beforeVisits: { visits: 0 }, latestVisits: { visits: 3 } };
  const effects = overviewRecentEffects([...pages, sessions, search], "2026-11-03", "2026-12-02");
  assert.deepEqual([effects.total, effects.comparable, effects.comparableVisits], [10, 1, 1]);
  assert.deepEqual(effects.pages.slice(0, 2), [search, sessions]);
  assert.equal(effects.pages.length, 8);

  const searchOnly = pages.map(page => ({ ...page, before: search.before, latest: search.latest }));
  const withBoth = { ...sessions, url: "https://flatkey.ai/blog/both", before: search.before, latest: search.latest };
  assert.equal(overviewRecentEffects([...searchOnly, sessions], "2026-11-03", "2026-12-02").pages.at(-1), sessions);
  assert.equal(overviewRecentEffects([...searchOnly, withBoth], "2026-11-03", "2026-12-02").pages[0], withBoth);
});

test("coverage counts the union of published, quarter and core words", () => {
  const { catalogPublishedCoverage } = require("../src/lib/growth-keyword-catalog.ts");
  const workspace = { topics: [], generatedAt: "2026-12-04T00:00:00Z", targets: [
    { keyword: "API pricing", site: "flatkey.ai", country: "US", language: "en", pageState: "published", publishedUrls: ["https://flatkey.ai/blog/api-pricing"] },
    { keyword: "draft only", site: "flatkey.ai", country: "US", language: "en", pageState: "planned", publishedUrls: [] },
  ] };
  const quarter = { rows: [{ keyword: "api pricing" }, { keyword: "quarter only" }],
    satellite: { rows: [{ keyword: "cluster only" }] }, scheduled: [{ keyword: "scheduled word", site: "flatkey.ai" }] };
  const core = [{ keyword: " ＡＰＩ  PRICING ", hasPublishedPage: true }, { keyword: "core with evidence", hasPublishedPage: true },
    { keyword: "core uncovered", hasPublishedPage: false }];
  const ranked = [{ keyword: "existing only", country: "US", language: "en", pages: [{ url: "https://flatkey.ai/blog/existing" }] }];
  assert.deepEqual(catalogPublishedCoverage(quarter, workspace, ranked, core), { total: 7, published: 3, planned: 4, core: 3 });
});

test("seven-day task progress counts unique due production tasks and uses the verified delivery status",()=>{
  const { overviewTaskProgress } = require("../src/lib/seo-overview-progress.ts");
  const task=(id,kind,status,dueAt)=>({id,kind,status,dueAt,siteDomain:"flatkey.ai",contentVersion:"v1"});
  const tasks=[
    task("approved-blog","blog","ready","2026-11-23T10:45:00+08:00"),
    task("blocked-rewrite","optimization","blocked","2026-11-24T10:45:00+08:00"),
    task("research","research","verified","2026-11-25T10:45:00+08:00"),
    task("unscheduled","blog","verified","2026-11-26T10:45:00+08:00"),
    task("future","landing","ready","2026-11-27T18:00:00+08:00"),
    task("old","blog","verified","2026-11-20T10:45:00+08:00"),
  ];
  const plans=[{status:"scheduled",taskIds:tasks.filter(row=>row.id!=="unscheduled").map(row=>row.id)},
    {status:"reviewed",taskIds:["approved-blog"]},{status:"draft",taskIds:["unscheduled"]}];
  const publications=[{taskId:"approved-blog",kind:"new",status:"verified",contentVersion:"v1"}];
  const result=overviewTaskProgress({tasks,approvals:[],publications},plans,new Date("2026-11-27T17:00:00+08:00"));
  assert.deepEqual([result.start,result.end,result.rows.length,result.due,result.complete,result.blocked],["2026-11-21","2026-11-27",7,2,1,1]);
});
test("the overview displays the verified prior whole window while the latest window is pending",()=>{
  const traffic={mode:"rolling",daysRemaining:70,period:{start:"2026-11-19",end:"2026-11-25"},sessions:null,
    fallback:{start:"2026-11-18",end:"2026-11-24",sessions:1603,sources:{organic:1550,referrals:53}}};
  const overview=()=>render(React.createElement(OverviewGoalCharts,{traffic}));
  const initial=overview();
  assert.match(initial,/流量截至 11月24日/);
  assert.match(initial,/1,603 <small>次<\/small>/);
  assert.match(initial,/<dt>近 30 日日均<\/dt><dd[^>]*><small>待采集<\/small>/);
  assert.doesNotMatch(initial,/季度目标达成率/);
  assert.match(initial,/自然搜索 1,550 次 · 非广告外链 53 次/);
  assert.match(initial,/洛杉矶 11月25日 截止窗口待采，当前显示 11月18日–11月24日 合计/);
  traffic.fallback.sessions=0;
  traffic.fallback.sources={organic:0,referrals:0};
  assert.match(overview(),/<dt>上次归档 7 日合计<\/dt><dd[^>]*>0 <small>次/);
  traffic.monthly={start:"2026-10-01",end:"2026-10-31",dailySessions:0};
  assert.match(overview(),/<dt>近 30 日日均<\/dt><dd[^>]*>0 <small>次\/天/);
  assert.match(overview(),/<progress[^>]*value="0"/);
  traffic.fallback=null;
  assert.match(overview(),/窗口待采/);
  assert.doesNotMatch(overview(),/流量截至 11月24日/);
  traffic.mode="final";
  assert.doesNotMatch(overview(),/窗口待采/);
});
test("daily chart preserves missing-day gaps rather than joining through or filling zero",()=>{
  const html=render(React.createElement(LinePlot,{unit:"次会话",rows:[{label:"11-01",value:8},{label:"11-02",value:null},{label:"11-03",value:12}]}));
  assert.equal((html.match(/<circle /g)||[]).length,2);assert.match(html,/d="M42,[^ ]+ {2}M558,/);assert.match(html,/缺失日期保留断点/);
  const empty=render(React.createElement(LinePlot,{unit:"人",rows:[{label:"11-01",value:null}]}));
  assert.match(empty,/缺口未记为0/);assert.doesNotMatch(empty,/<circle /);
});
test("hotspot topics open the saved original terms, evidence and task links without the quarter review editor",()=>{
  const base={version:"growth-hotspots-v9",generatedAt:"2026-11-24T00:00:00Z",businessWeek:{start:"2026-11-20",end:"2026-11-26"}};
  const topic={key:"flatkey.ai:topic:gpu",topicId:"gpu",title:"已保存 GPU 话题",site:"flatkey.ai",keywordCount:1,taskCount:1,latestEventAt:"2026-11-24T00:00:00Z"};
  const item={id:"hot-1",title:"官方新模型",keyword:"new model gpu",site:"flatkey.ai",country:"US",language:"en",topicId:"gpu",stage:"scheduled",directionId:"direction1",taskIds:["original-id"],officialEvidence:[{reference:"https://example.com/launch",supports:"官方发布时间"}],demandEvidence:[{reference:"https://example.com/demand"}],tasks:[{id:"original-id",title:"原热点博客",status:"planned",dueAt:"2026-11-25T08:00:00Z"}],admission:{status:"scheduled",reason:"已追加原当周计划"}};
  fixtures.set("/api/seo/growth/hotspots?view=topics&page=1",{...base,kind:"topics",topics:[topic],pagination:{page:1,total:12,pageCount:2}});
  fixtures.set("/api/seo/growth/hotspots?view=topics&page=1&topic=flatkey.ai%3Atopic%3Agpu",{...base,kind:"keywords",topic,items:[item],pagination:{page:1,total:1,pageCount:1}});
  try {
    const list=render(React.createElement(GrowthTopicWorkspace,{initialTab:"hotspots"}));
    assert.match(list,/季度关键词/);assert.match(list,/近期热点词/);assert.match(list,/第 1 \/ 2 页/);
    assert.match(list,/href="\/opportunities\?tab=hotspots&amp;hotspotTopic=flatkey.ai%3Atopic%3Agpu"[^>]*>已保存 GPU 话题/);
    assert.doesNotMatch(list,/new model gpu|\/work\/original-id|查看季度审核与方向决定|业务词库关系图/);
    const detail=render(React.createElement(GrowthTopicWorkspace,{initialTab:"hotspots",hotspotTopic:topic.key}));
    assert.match(detail,/href="\/opportunities\?tab=hotspots"[^>]*>.*返回热点话题/);
    assert.match(detail,/new model gpu/);assert.match(detail,/href="https:\/\/example.com\/launch"/);
    assert.match(detail,/href="\/work\/original-id"/);assert.match(detail,/原交付日.*2026-11-25/);
    assert.doesNotMatch(detail,/查看季度审核与方向决定|业务词库关系图|规划外机会/);
  } finally { fixtures.clear(); }
});

test("rolling tabs use exact six-site scalar archives, one current date range and missing-site gaps", () => {
 const ranges={week:{start:"2026-11-12",end:"2026-11-18"},month:{start:"2026-10-20",end:"2026-11-18"}};
 try {
  for(const key of ["week","month"]){
   overviewTrafficPeriod=key;const range=ranges[key];
   const sites=seoAcquisitionSites.map(site=>({site:site.domain,organic:10,external:2,owned:1,organicRegistrations:7,sourceTimezone:site.ga4TimeZone,observedAt:"2026-11-19T12:00:00Z",daily:Array.from({length:key==="week"?7:30},(_,i)=>({date:require("../src/lib/seo-date-range.ts").shiftDay(range.start,i),organic:1,external:1,owned:0}))}));
   overviewReads.set("/api/seo/acquisition-period?"+new URLSearchParams(range),{data:{sites,total:{sessions:78,organic:60,external:12,owned:6},missingSites:[]}});
   const html=render(React.createElement(SeoTrafficPeriods,{overview:{...overviewRange,modules:{complete:false,sessions:{}},moduleDays:[],daily:[]}}));
   assert.match(html,/SEO 成果会话 <strong>78<\/strong> 次/);
   assert.match(html,new RegExp(range.start+" — "+range.end));
   assert.match(html,/class="periodCharts"><section[^>]*><h3>Flatkey 页面模块入口会话占比[\s\S]*?<\/section><section[^>]*aria-label="全站点 SEO 成果"/);
   assert.doesNotMatch(html,/自然搜索获客后成功注册的整段去重人数|2026-11-19T12:00:00Z/);
   assert.match(html,/跨日会话使逐日和可能不同于整段 GA4/);
   assert.doesNotMatch(html,/完整自然月|自然注册率与外链每日明细/);
   overviewReads.set("/api/seo/acquisition-period?"+new URLSearchParams(range),{data:{sites:sites.slice(1),total:null,missingSites:["flatkey.ai"]}});
   assert.match(render(React.createElement(SeoTrafficPeriods,{overview:{...overviewRange,modules:{complete:false,sessions:{}},moduleDays:[],daily:[]}})),/本期六站同窗来源待齐：flatkey.ai/);
  }
 } finally {overviewTrafficPeriod="week";overviewReads.clear();}
});

test("acquisition comparisons use full Thursday-to-Wednesday weeks and natural months", () => {
  assert.deepEqual(acquisitionComparisonRanges("2026-12-02"), {
    week: { current: { start: "2026-11-26", end: "2026-12-02" }, previous: { start: "2026-11-19", end: "2026-11-25" } },
    month: { current: { start: "2026-11-01", end: "2026-11-30" }, previous: { start: "2026-10-01", end: "2026-10-31" } },
  });
  const leap = acquisitionComparisonRanges("2024-02-29");
  assert.deepEqual(leap.week.current, { start: "2024-02-22", end: "2024-02-28" });
  assert.deepEqual(leap.month.current, { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(acquisitionComparisonRanges("2026-01-01").month.current, { start: "2025-12-01", end: "2025-12-31" });
});

test("selected cutoff remains visible while the older module archive loads",()=>{
 const { TrafficRegistrationSummary }=require("../src/components/TrafficRegistrationSummary.tsx");
 const selected={...overviewRange,end:"2026-11-27"};
 const html=render(React.createElement(TrafficRegistrationSummary,{dates:{range:selected,isDefault:false},read:{data:{...overviewRange,automatic:true,completeWeekEnd:overviewRange.end,modules:{complete:false,sessions:{}},moduleDays:[]},pending:true,hasSettled:true}}));
 assert.match(html,/统计截至 2026-11-27/);
 assert.match(html,/2026-11-21 — 2026-11-27/);
 assert.doesNotMatch(html,/统计截至 2026-11-23/);
});

test("automatic traffic panels use the newest six-site archive and preserve an explicit unarchived date", () => {
 const { TrafficRegistrationSummary } = require("../src/components/TrafficRegistrationSummary.tsx");
 const cutoff = { start: "2026-12-03", end: "2026-12-09" };
 const archive = { start: "2026-12-02", end: "2026-12-08" };
 const read = { data: { ...archive, automatic: true, acquisitionCutoff: archive.end, latestClosedEnd: cutoff.end,
  modules: { complete: false, sessions: {} }, moduleDays: [] }, hasSettled: true };
 const overview = automatic => render(React.createElement(TrafficRegistrationSummary, {
  dates: { range: cutoff, isDefault: automatic }, read,
 }));
 assert.match(overview(true), /统计截至 2026-12-08/);
 assert.match(overview(true), /2026-12-02 — 2026-12-08/);
 assert.match(overview(true), /洛杉矶 2026-12-09 截止窗口待归档/);
 assert.match(overview(false), /统计截至 2026-12-09/);
 assert.match(overview(false), /2026-12-03 — 2026-12-09/);
 assert.doesNotMatch(overview(false), /当前展示截至/);

 const goal = render(React.createElement(OverviewGoalCharts, { traffic: {
  mode: "rolling", period: archive, latestClosedEnd: cutoff.end, sessions: 1860, daysRemaining: 58,
  monthly: { start: "2026-11-09", end: archive.end, dailySessions: 256.6 }, fallback: null,
 }}));
 assert.match(goal, /1,860/);
 assert.match(goal, /256/);
 assert.match(goal, /11月9日–12月8日/);
 assert.match(goal, /洛杉矶 12月9日 截止窗口待归档/);
});


test("weekly delivery follows Beijing business weeks and deduplicates verified canonical pages", () => {
  const { weeklyDelivery } = require("../src/lib/seo-overview-progress.ts");
  const pub = (kind, pageUrl, publishedAt, taskId) => ({
    kind, pageUrl, siteDomain: "flatkey.ai", publishedAt, taskId, status: "verified",
    verifiedAt: publishedAt, liveCheck: {},
  });
  const first = pub("source_blog", "https://flatkey.ai/blog/example", "2026-12-10T15:55:00Z");
  const next = { ...first, kind: "optimization", publishedAt: "2026-12-11T04:00:00Z" };
  const publications = [first, next, { ...next }, pub("landing", "https://flatkey.ai/api", next.publishedAt),
    { ...pub("landing", "https://flatkey.ai/gpu", next.publishedAt), status: "published" }];
  const weeks = weeklyDelivery({ tasks: [], publications }, new Date("2026-12-13T08:00:00Z"));
  assert.deepEqual(weeks.slice(0, 2), [
    { start: "2026-12-11", end: "2026-12-17", inProgress: true, blog: 1, landing: 1 },
    { start: "2026-12-04", end: "2026-12-10", inProgress: false, blog: 1, landing: 0 },
  ]);
});

test("page-group weekly diagnosis compares like dates and retains incomplete keyword coverage", () => {
  const { pageGroupChanges } = require("../src/lib/seo-page-group-changes.ts");
  const { rangeDays } = require("../src/lib/seo-analytics.ts");
  const url = "https://flatkey.ai/models/gpt-6";
  const page = { kind: "ga4-pages", property: "541304395", sessionsComplete: true };
  const search = { kind: "gsc-page-queries", property: "sc-domain:flatkey.ai", complete: true };
  const days = rangeDays({ start: "2026-11-29", end: "2026-12-12" });
  const observations = days.flatMap((date, index) => [
    { ...page, date, rows: [{ path: "/models/gpt-6", hostname: "flatkey.ai", sessions: index < 7 ? 1 : 0, registrations: null }] },
    { ...search, date, rows: [{ url, query: "gpt 6 api", clicks: index < 7 ? 2 : 1, impressions: 10, position: index < 7 ? 5 : 8 }] },
  ]);
  const current = { start: "2026-12-06", end: "2026-12-12" };
  const proof = pageGroupChanges(current, observations, []);
  const model = proof.groups.find(row => row.key === "modelDetail");
  assert.deepEqual(model.pages.map(row => [row.previous, row.current]), [[7, 0]]);
  assert.deepEqual(model.queries.map(row => [row.query, row.previous, row.current]), [["gpt 6 api", 14, 7]]);
  assert.match(model.queries[0].focus, /排名/);
  const partial = pageGroupChanges(current, observations.slice(0, -1), []);
  assert.equal(partial.coverage.current.searchPartial, true);
  assert.deepEqual(partial.groups[0].queries, []);
});


test("model detail item rows merge locale prefixes, while article rows keep their own URL", () => {
  const { weeklyTrafficItems } = require("../src/lib/seo-weekly-traffic-items.ts");
  const daily = Array.from({ length: 14 }, (_, index) => {
    const modelDetail = index < 7 ? [["/models/gpt-6", 2, 1]] : [["/ja/models/gpt-6", 3, 1], ["/models/gpt-6", 4, 2]];
    const blogArticle = [["/blog/guides", 1, 1], ["/ja/blog/guides", 2, 1]];
    return {
      modules: { modelDetail: { totalSessions: index < 7 ? 2 : 7, organicSessions: index < 7 ? 1 : 3 },
        blogArticle: { totalSessions: 3, organicSessions: 2 } }, pages: { modelDetail, blogArticle },
      pageReportTotals: { modelDetail: index < 7 ? 2 : 7, blogArticle: 3 },
    };
  });
  assert.deepEqual(weeklyTrafficItems("modelDetail", daily), {
    coverage: { previous: 7, current: 7 },
    rows: [{ label: "gpt-6", path: "/models/gpt-6", previous: { total: 14, organic: 7 }, current: { total: 49, organic: 21 } }],
  });
  assert.deepEqual(weeklyTrafficItems("blogArticle", daily).rows.map(row => row.path), ["/ja/blog/guides", "/blog/guides"]);
  daily[7].pageReportTotals.modelDetail = 3;
  assert.equal(weeklyTrafficItems("modelDetail", daily).coverage.current, 6);
});

test("page traffic defaults to one model table with its total and keeps article and diagnosis panels closed", () => {
  const { OverviewPageGroupTraffic } = require("../src/components/OverviewPageGroupTraffic.tsx");
  const query = "/api/seo/traffic-summary?view=page-group-detail&start=2026-11-29&end=2026-12-12";
  fixtures.set(query, { daily: Array.from({ length: 14 }, () => ({
    modules: { modelDetail: { totalSessions: 2, organicSessions: 1 }, blogArticle: { totalSessions: 3, organicSessions: 2 } },
    pages: { modelDetail: [["/models/gpt", 2, 1]], blogArticle: [["/blog/guide", 3, 2]] },
    pageReportTotals: { modelDetail: 2, blogArticle: 3 },
  })) });
  try {
    const html = render(React.createElement(OverviewPageGroupTraffic, { cutoff: "2026-12-12" }));
    assert.equal([...html.matchAll(/<table\b/g)].length, 1);
    assert.match(html, /role="tab"[^>]+aria-selected="true"[^>]*>模型详情<\/button>/);
    assert.match(html, /role="tab"[^>]+aria-selected="false"[^>]*>博客文章<\/button>/);
    assert.match(html.replace(/<[^>]+>/g, ""), /合计[\s\S]*14 → 14/);
    assert.match(html, /<button[^>]*aria-expanded="false"[^>]*>查看涨跌原因/);
    assert.doesNotMatch(html, /\/blog\/guide|逐日趋势/);
  } finally {
    fixtures.delete(query);
  }
});

test("the workspace keeps navigation, heading and inline rows while a route is suspended",()=>{
  const { WorkspaceFrame } = require("../src/components/WorkspaceFrame.tsx");
  const Deferred = () => { throw new Promise(()=>{}); };
  for(const [active,title] of [["work","工作任务"],["deliveries","发布记录"],["optimization-effects","优化效果"],["results","消息中心"]]){
    const html=render(React.createElement(WorkspaceFrame,{active,title},React.createElement(Deferred)));
    assert.match(html,/<main[^>]*><nav aria-label="主导航"/);
    assert.ok(html.includes(">"+title+"</h1>"));
    assert.match(html,/data-page-loading="local" role="status"/);
  }
});

test("a retry after a settled empty read still shows the work list loading state",()=>{
  listRead={hasSettled:true,pending:true,loading:true};
  try {
    const html=render(React.createElement(SeoWorkWorkspace,{framed:true}));
    assert.match(html,/aria-label="搜索工作任务"/);
    assert.match(html,/data-page-loading="local" role="status" aria-label="正在读取工作任务"/);
    assert.doesNotMatch(html,/<main|<nav aria-label="主导航"/);
  } finally {listRead=undefined;}
});

test("effects table consistently distinguishes missing bindings and rank evidence",()=>{
  const { OptimizationEffects }=require("../src/components/OptimizationEffects.tsx");
  const rows=["ja","zh","es"].map((lang,i)=>{
    const url="https://flatkey.ai/"+lang+"/blog/example";
    const binding=i===1?null:{keyword:"AI API",site:"flatkey.ai",country:i?"ES":"JP",language:lang,url};
    return {page:{site:"flatkey.ai",url,title:"Example"},version:{id:String(i),date:"2026-12-10"},binding,
      ranking:i===2?{binding,position:13.2,source:"gsc",checkedAt:"2026-12-12"}:null};
  });
  const key="/api/seo/optimized-pages?start="+activeRange.start+"&end="+activeRange.end;
  fixtures.set(key,{view:"list",rows,total:3,page:1,pageCount:1,partial:false});
  try {
    const html=render(React.createElement(OptimizationEffects));
    assert.equal((html.match(/<th scope="col"/g)??[]).length,6);
    assert.equal((html.match(/<td /g)??[]).length,18);
    for(const text of ["日语","中文","西班牙语","未绑定","暂无数据","均位 13.2","GSC"]) assert.ok(html.includes(text),text);
  } finally {fixtures.delete(key);}
});

test("overview disables a local retry while its request is running", () => {
  const url = "/api/seo/growth/strategy?view=overview-goal";
  overviewReads.set(url, { error: "流量读取超时", pending: true });
  try {
    const html = render(React.createElement(SeoOverview));
    assert.match(html, /流量读取超时<\/span><button[^>]*disabled=""[^>]*aria-busy="true"[^>]*>正在读取…/);
    assert.match(html, /核心关键词明细/);
  } finally { overviewReads.delete(url); }
});

test("the catalog starts the shared lists immediately but waits for URL dates before requesting analytics", t => {
  const { SeoWorkspace } = require("../src/components/SeoWorkspace.tsx");
  t.after(() => { catalogRequests = undefined; rangeReady = true; });
  catalogRequests = [];
  rangeReady = false;
  render(React.createElement(SeoWorkspace));
  assert.deepEqual(catalogRequests, ["/api/seo/worklist", "/api/seo/pages"]);
  rangeReady = true;
  catalogRequests = [];
  render(React.createElement(SeoWorkspace));
  const dated = catalogRequests.filter(url => url.includes("start="));
  assert.equal(dated.length, 2);
  assert.ok(dated.some(url => url.endsWith("&pages=all&landingDaily=1")));
  assert.ok(dated.some(url => url.startsWith("/api/seo/business?")));
  assert.ok(dated.every(url => url.includes(new URLSearchParams(activeRange).toString())));
});

test("page catalog distinguishes failed reads, partial results and an empty list", () => {
  const { PageCatalog } = require("../src/components/SeoPageCatalog.tsx");
  const renderList = () => render(React.createElement(PageCatalog, {
    category: "all", categoryLabel: "全部页面", range: overviewRange, comparison: null,
  }));
  try {
    overviewReads.set("/api/seo/pages", { error: "站点地图读取失败" });
    overviewReads.set("/api/seo/worklist", { error: "任务读取失败" });
    const failed = renderList();
    assert.match(failed, /role="alert"[^>]*><span>工作清单 · 任务读取失败；Sitemap 清单 · 站点地图读取失败/);
    assert.doesNotMatch(failed, /没有匹配的页面|0 个页面|第 1 \/ 1 页/);
    overviewReads.set("/api/seo/worklist", { data: { sites: [{ domain: "flatkey.ai", keywords: [
      { keyword: "gpu", targetUrls: ["https://flatkey.ai/compute"] },
    ] }] } });
    const partial = renderList();
    assert.match(partial, /站点地图读取失败/);
    assert.match(partial, /data-page-url="https:\/\/flatkey.ai\/compute"/);
    overviewReads.set("/api/seo/worklist", { data: { sites: [] } });
    overviewReads.set("/api/seo/pages", { data: { pages: [] } });
    assert.match(renderList(), /没有匹配的页面/);
  } finally { overviewReads.clear(); }
});
