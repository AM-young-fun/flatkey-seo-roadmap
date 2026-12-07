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
let lastTrafficUrl;
let overviewTrafficPeriod = "week";
let overviewMarket = "br";
let selectEnglish;
let applyListRange;
let nextWeekClick;
Module._load = function(name, parent, ...rest) {
  if (name === "react" && parent?.filename.endsWith("/OverviewMarketKeywordPlan.tsx")) {
    const react = originalLoad.call(this, name, parent, ...rest);
    return { ...react, useState: () => [react.useState(overviewMarket)[0], value => { overviewMarket = value; }] };
  }
  if (name === "react/jsx-runtime" && parent?.filename.endsWith("/OverviewMarketKeywordPlan.tsx")) {
    const runtime = originalLoad.call(this, name, parent, ...rest);
    return { ...runtime, jsxs(type, props, key) {
      if (type === "button" && key === "us") selectEnglish = props.onClick;
      return runtime.jsxs(type, props, key);
    } };
  }
  if (name === "react" && parent?.filename.endsWith("/SeoTrafficPeriods.tsx")) {
    const react = originalLoad.call(this, name, parent, ...rest);
    return { ...react, useState: initial => react.useState(initial === "week" ? overviewTrafficPeriod : initial) };
  }
  if (name === "react/jsx-runtime" && parent?.filename.endsWith("/SeoWorkWorkspace.tsx")) {
    const runtime = originalLoad.call(this, name, parent, ...rest);
    return { ...runtime, jsx(type, props, key) {
      if (type === "button" && props.children === "下周排期") nextWeekClick = props.onClick;
      return runtime.jsx(type, props, key);
    } };
  }
  if (name === "./AppLink" || name === "@/components/AppLink") return { __esModule:true, default:({ children,prefetch,...props }) => React.createElement("a",props,children) };
  if (name === "./PageHeader" || name === "./UiSelect" || name === "./FeedbackButton") return { PageHeader:()=>React.createElement("nav",{ "aria-label":"主导航" }), UiSelect:()=>null, FeedbackButton:()=>null };
  if (name === "./SeoDateControl") return { useSeoRange:()=>({ range:activeRange, comparison:null, ready:rangeReady, isDefault:automaticRange }),
    SeoDateControl:({pending,value,cutoffOnly})=>React.createElement("button",{"aria-label":cutoffOnly ? "选择统计截止日期" : "选择时间", "aria-busy":pending||undefined},
      cutoffOnly ? "统计截至 " + value.range.end : value.range.start + " — " + value.range.end),
    useSeoListDateRange:()=>({ preset:new URLSearchParams(listQuery).get("range") ?? "week", range:activeRange, apply:applyListRange }),
    SeoListDateControl:({pending})=>React.createElement("button",{"aria-label":"筛选日期", "aria-busy":pending||undefined}) };
  if (name === "next/navigation") return { useSearchParams:()=>new URLSearchParams(listQuery) };
  if (name === "next/link") return { useLinkStatus:()=>({pending:false}) };
  if (name === "./useFeedbackRouter") return { useFeedbackRouter:()=>({}) };
  if (name === "./useSeoCountry") return { useSeoCountry:()=>["all"] };
  if (name === "./RankingTrend") return { RankingTrend:({ chartsOnly, overview }) => overview && chartsOnly ? React.createElement("h2", null, "上榜关键词数趋势") : null };
  if (name === "./useSeoAnalytics") return { useSeoRead:(url,_options) => {
    if (parent?.filename.endsWith("/TrafficRegistrationSummary.tsx") ) lastTrafficUrl=url;
    return { data:fixtures.get(url) ?? null, error:null, loading:false, retry() {}, ...(url?.includes("workList=1") ? listRead : overviewReads.get(url)) };
  }, useOverviewRead:url => ({ data:null, error:null, loading:false, retry() {}, ...overviewReads.get(url) }), numberText:String, shanghaiStamp:String, analyticsUrl:(range,urls,country) => `/api/seo/analytics?start=${range.start}&end=${range.end}${country!=="all"?`&country=${country}`:""}` };
  if (name.endsWith(".module.css")) return new Proxy({}, {get:(_,key)=>key === "__esModule"?false:String(key)});
  return originalLoad.call(this,name.startsWith("@/")?path.join(root,"src",name.slice(2)):name,parent,...rest);
};
for(const extension of [".ts",".tsx"]) require.extensions[extension]=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,file);
const { keywordCircleLayout } = require("../src/components/growth-network-layout.ts");
const { acquisitionComparisonPeriod, acquisitionTrend, clusterAcquisitionDays, completeAcquisitionTotal } = require("../src/lib/seo-acquisition-overview.ts");
const { acquisitionComparisonRanges } = require("../src/lib/seo-date-range.ts");
const { seoAcquisitionSites } = require("../src/lib/seo-earned-acquisition.ts");
const { GoalPlot, LinePlot } = require("../src/components/OverviewCharts.tsx");
const { OverviewGoalCharts, OverviewKeywordProgress } = require("../src/components/OverviewGrowthCharts.tsx");
const { GrowthTopicWorkspace } = require("../src/components/GrowthTopicWorkspace.tsx");
const { SeoOverview } = require("../src/components/SeoOverview.tsx");
const { SeoWorkWorkspace } = require("../src/components/SeoWorkWorkspace.tsx");
const { PageHeader } = require("../src/components/PageHeader.tsx");
const { PreviewModeProvider } = require("../src/components/PreviewMode.tsx");

test("credentials follow schedule in the main menu and logout is an independent sidebar action",()=>{
  const html=render(React.createElement(PageHeader,{active:"credentials",marketControl:false}));
  const nav=html.match(/<nav[^>]+aria-label="主导航"[^>]*>[\s\S]*?<\/nav>/)[0];
  assert.match(nav,/定时任务[\s\S]*?aria-label="工具与设置"[\s\S]*?href="\/credentials"[\s\S]*?接入凭证/);
  assert.doesNotMatch(nav,/退出登录/);
  assert.match(html,/<form[^>]+action="\/api\/auth\/logout"[^>]*>[\s\S]*?退出登录/);
  assert.doesNotMatch(html,/GA4 全渠道实时报告|数据基础|<details/);
  const preview=render(React.createElement(PreviewModeProvider,{enabled:true},React.createElement(PageHeader,{active:"overview"})));
  assert.doesNotMatch(preview,/退出登录/);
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

test("the selected comparison period follows the date cutoff without showing stale data under a new date",()=>{
  rangeReady=false;
  try {
    const initial=render(React.createElement(SeoOverview));
    assert.equal(lastTrafficUrl,null);
    assert.doesNotMatch(initial,/data-page-loading|\sinert=/);
    assert.match(initial,/正在读取流量与注册归档/);
    rangeReady=true;
    automaticRange=false;
    activeRange={start:"2026-11-21",end:"2026-11-27"};
    const previous={...overviewRange,automatic:true,completeWeekEnd:overviewRange.end,
      daily:[{date:"2026-11-23",site:{totalSessions:1094,organicSessions:317,totalRegistrations:70,organicRegistrations:20}}],
      modules:{sessions:{blog:40,models:60},complete:true},moduleDays:[{date:"2026-11-23",sessions:{blog:40,models:60}}]};
    const currentUrl=`/api/seo/analytics?view=traffic-overview&start=${activeRange.start}&end=${activeRange.end}`;
    overviewReads.set(currentUrl,{previousData:previous,loading:true,pending:true,hasSettled:true});
    overviewReads.set("/api/seo/analytics?view=traffic-overview&start=2026-11-12&end=2026-11-18",{data:previous});
    const pending=render(React.createElement(SeoOverview));
    assert.doesNotMatch(pending,/data-page-loading|\sinert=/);
    assert.match(pending,/aria-label="选择统计截止日期" aria-busy="true">统计截至 2026-11-23/);
    assert.equal((pending.match(/本期 2026-11-12—2026-11-18/g)||[]).length,1);
    for (const title of ["SEO 总成果流量趋势","SEO 成果会话","自然注册率","周环比","月环比"]) assert.ok(pending.includes(title));
    assert.match(pending,/博客[\s\S]*?40\.0%/);
    assert.doesNotMatch(pending,/100\.0%|2026-11-19—2026-11-25/);
    overviewReads.set(currentUrl,{data:{...previous,...activeRange,automatic:false,
      daily:[{date:"2026-11-19",site:{totalSessions:null,organicSessions:null,totalRegistrations:null,organicRegistrations:null}}],
      modules:{sessions:{blog:35},complete:false},moduleDays:[]}});
    const partial=render(React.createElement(SeoOverview));
    assert.equal((partial.match(/本期 2026-11-19—2026-11-25/g)||[]).length,1);
    assert.match(partial,/所选周期暂无已归档的有效数据/);
    assert.match(partial,/页面入口数据尚未归档齐全/);
    assert.doesNotMatch(partial,/40\.0%|100\.0%/);
    assert.equal(lastTrafficUrl,currentUrl);
  } finally {rangeReady=true;automaticRange=true;activeRange=overviewRange;overviewReads.clear();}
});

test("overview omits the standalone cluster breakdown", () => {
  const html = render(React.createElement(SeoOverview));
  assert.match(html, /SEO 总成果流量趋势[\s\S]*上榜关键词数趋势/);
  assert.doesNotMatch(html, /集群站点流量趋势/);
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
test("the closeout shows seven-day total and the latest full month daily average",()=>{
  const traffic={mode:"rolling",daysRemaining:71,period:{start:"2026-11-19",end:"2026-11-25"},sessions:1669,sources:{organic:1600,referrals:69},
    monthly:{start:"2026-10-01",end:"2026-10-31",dailySessions:7137/31},fallback:null};
  const html=render(React.createElement(OverviewGoalCharts,{traffic}));
  assert.match(html,/流量截至 11月25日/);
  assert.match(html,/Flatkey SEO成果会话/);
  assert.match(html,/<dt>最近 7 日合计<\/dt><dd[^>]*>1,669 <small>次<\/small>/);
  assert.match(html,/<dt>月度日均<\/dt><dd[^>]*>230\.2 <small>次\/天<\/small><\/dd><p>10月1日–10月31日<\/p>/);
  assert.match(html,/自然搜索 1,600 次 · 非广告外链 69 次/);
  assert.match(html,/<dt>季度日均目标<\/dt><dd>1,075 <small>次\/天<\/small>/);
  assert.doesNotMatch(html,/本周日均目标|最后一周日均目标/);
  assert.match(html,/季度目标达成率 <b>21\.4%<\/b>（按月度日均）/);
  assert.match(html,/距目标 844\.8 次\/天/);
  assert.doesNotMatch(html,/预估周目标与实际|各周日均流量目标与实际|核心关键词排名目标|核心关键词明细|全部关键词前100覆盖|已获排名关键词中前50|>0 %</);
});

test("market tabs combine plan and measured keywords by exact market, original term and page", () => {
  const growth = { data: { core: [
    { country: "BR", language: "pt-BR", keyword: "api gemini preço", url: "https://flatkey.ai/pt/blog/gemini-api-pricing",
      rank: 5, metrics: { impressions: 38, clicks: 1, ctr: 100 / 38, end: "2026-12-05" }, otherPages: [] },
    { country: "BR", language: "pt-BR", keyword: "aluguel gpu", url: "https://flatkey.ai/pt/compute",
      rank: 10, metrics: { impressions: 1, clicks: 0, ctr: 0, end: "2026-12-05" }, otherPages: [] },
    { country: "US", language: "en", keyword: "h100 rental", url: "https://flatkey.ai/compute",
      rank: 78, metrics: { impressions: 987, clicks: 21, ctr: 2.1, end: "2026-12-05" }, otherPages: [] },
  ], marketKeywords: [
    { country: "US", language: "en", keyword: "h100 rental", url: "https://flatkey.ai/compute/gpus/h100",
      rank: 14, metrics: { impressions: 53, clicks: 5, ctr: 9.4, end: "2026-12-05" } },
  ] } };
  const renderKeywords = () => render(React.createElement(OverviewKeywordProgress, { growth }));
  const getRow = (html, word) => [...html.matchAll(/<tr>.*?<\/tr>/g)].map(row => row[0]).find(row => row.includes(">" + word + "</th>"));
  try {
    const portuguese = renderKeywords();
    assert.match(portuguese, /role="tablist" aria-label="核心关键词市场"/);
    assert.match(portuguese, /aria-selected="true"[^>]*>巴西葡语/);
    assert.match(portuguese, /优先级.*预估声量.*排名.*绑定页面.*展示.*点击.*CTR/);
    assert.doesNotMatch(portuguese, /本轮动作|关键词覆盖|当前有效关键词排名/);
    assert.equal((portuguese.match(/>api gemini preço<\/th>/g) || []).length, 1);
    assert.match(getRow(portuguese, "api gemini preço"), /重点突破.*100.*>5<.*\/pt\/blog\/gemini-api-pricing.*>38<.*>1<.*>2.6%/);
    assert.match(getRow(portuguese, "aluguel gpu"), />0<.*>0%/);
    assert.match(getRow(portuguese, "aluguel de gpu"), /待实查.*暂无数据/);
    assert.match(getRow(portuguese, "api de busca do google"), /staging-website.*仅测试页 · 待发布审批/);
    assert.ok(!getRow(portuguese, "h100 rental"));

    selectEnglish();
    const english = renderKeywords();
    assert.match(english, /aria-selected="true"[^>]*>美国英语/);
    assert.ok(!getRow(english, "api gemini preço"));
    const h100 = getRow(english, "h100 rental");
    assert.match(h100, />14<.*\/compute\/gpus\/h100.*季度目标页.*>53<.*>5<.*>9.4%/);
    assert.doesNotMatch(h100, />78<|>987</);
  } finally { overviewMarket = "br"; }
});

test("the overview keeps the ranking trend, topic network and indexing without the retired panels", () => {
  const html = render(React.createElement(SeoOverview));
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
  assert.match(initial,/<dt>月度日均<\/dt><dd[^>]*><small>待采集<\/small>/);
  assert.doesNotMatch(initial,/季度目标达成率/);
  assert.match(initial,/自然搜索 1,550 次 · 非广告外链 53 次/);
  assert.match(initial,/洛杉矶 11月25日 截止窗口待采，当前显示 11月18日–11月24日 合计/);
  traffic.fallback.sessions=0;
  traffic.fallback.sources={organic:0,referrals:0};
  assert.match(overview(),/<dt>上次归档 7 日合计<\/dt><dd[^>]*>0 <small>次/);
  traffic.monthly={start:"2026-10-01",end:"2026-10-31",dailySessions:0};
  assert.match(overview(),/<dt>月度日均<\/dt><dd[^>]*>0 <small>次\/天/);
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

test("weekly and monthly tabs show exactly one period across the chart, comparison and module shares", () => {
  const trafficUrl = "/api/seo/analytics?view=traffic-overview";
  const range = { start: "2026-11-12", end: "2026-11-18" };
  const observedAt = "2026-11-20T20:00:00Z";
  const daily = [
    ...[12, 13, 14, 15].map(day => ({ date: "2026-11-" + day, observedAt, organic: 0, external: 0, owned: 0 })),
    { date: "2026-11-16", observedAt, organic: 9, external: 2, owned: 1,
      organicRegistration: { observedAt, visitors: 50, registered: 3 } },
    { date: "2026-11-17", observedAt, organic: 0, external: 4, owned: 0,
      organicRegistration: { observedAt, visitors: 10, registered: 0 } },
    { date: "2026-11-18", observedAt, organic: 5, external: 3, owned: 2 },
  ];
  overviewReads.set(trafficUrl, { data: { ...range, automatic: true, completeWeekEnd: range.end, daily,
    modules: { sessions: { blog: 9 }, complete: true }, moduleDays: [{ date: range.start, sessions: { blog: 9 } }] } });
  const sites = seoAcquisitionSites.map((site, index) => ({
    domain: site.domain, name: site.name, timezone: site.ga4TimeZone,
    daily: [...Array.from({ length: 31 }, (_, day) => ({ date: "2026-10-" + String(day + 1).padStart(2, "0"),
      observedAt, organic: index === 0 ? 100 : 0, external: 0, owned: 0 })),
      ...(index === 0 ? daily : daily.map(({ date }, day) => ({ date, observedAt,
        organic: day < 4 ? 0 : 1, external: day < 4 ? 0 : 1, owned: day < 4 ? 0 : 1 })))],
  }));
  const comparisonRange = { start: "2026-09-01", end: "2026-11-18" };
  overviewReads.set("/api/seo/earned-acquisition?" + new URLSearchParams(comparisonRange),
    { data: { ...comparisonRange, sites } });
  for (const [start, end, registrations] of [
    ["2026-11-05", "2026-11-11", 12], ["2026-11-12", "2026-11-18", 18],
    ["2026-09-01", "2026-09-30", 100], ["2026-10-01", "2026-10-31", 130],
  ]) {
    const query = new URLSearchParams({ view: "period", start, end });
    overviewReads.set("/api/seo/traffic-summary?" + query,
      { data: { period: { organicRegistrations: { value: registrations } } } });
  }
  overviewReads.set("/api/seo/analytics?view=traffic-overview&start=2026-10-01&end=2026-10-31",
    { data: { modules: { sessions: { blog: 100, home: 100 }, complete: true }, moduleDays: [] } });
  try {
    const html = render(React.createElement(SeoOverview));
    assert.match(html, /tabindex="0" aria-label="自然流量与Flatkey 自然注册率与外链每日明细/);
    for (const { date } of daily) assert.equal(html.split('data-chart-date="' + date + '"').length - 1, 1);
    assert.match(html, /SEO 成果会话 <strong>71<\/strong> 次/);
    assert.match(html, /2026-11-16：Flatkey 自然注册率 6%/);
    assert.match(html, /2026-11-17：Flatkey 自然注册率 0%/);
    assert.match(html, /2026-11-16：外链 13 次会话/);
    assert.doesNotMatch(html, /查看主站与集群站点明细|按站点查看 SEO 来源会话|查看周度与月度环比/);
    assert.match(html, /role="tab"[^>]*aria-selected="true"[^>]*>周环比/);
    assert.match(html, /role="tab"[^>]*aria-selected="false"[^>]*>月环比/);
    assert.match(html, /<h3>周度环比<\/h3>[\s\S]*?各站 SEO 成果会话/);
    assert.doesNotMatch(html, /<h3>月度环比<\/h3>/);
    assert.match(html, /Flatkey 自然搜索注册（人）<\/th><td>12<\/td><td>18<\/td><td>\+6<\/td><td>\+50%/);
    assert.match(html, /Flatkey SEO成果会话/);
    assert.match(html, /博客 · 2026-11-12—2026-11-18/);
    assert.match(html, /2026 收官季目标进度[\s\S]*SEO 总成果流量趋势[\s\S]*上榜关键词数趋势[\s\S]*核心关键词明细/);
    assert.doesNotMatch(html, /2026-11-18：Flatkey 自然注册率|搜索词未归因/);
    const cluster = clusterAcquisitionDays(sites);
    assert.deepEqual(completeAcquisitionTotal(range, cluster),
      { organic: 29, external: 24, owned: 18, referrals: 42, sessions: 71 });
    assert.deepEqual(acquisitionTrend(["2026-11-16", range.end, "2026-11-20"], cluster, daily),
      [{ label: "2026-11-16", value: 14, prior: 13, right: 6 },
        { label: range.end, value: 10, prior: 15, right: null },
        { label: "2026-11-20", value: null, prior: null, right: null }]);
    const partialSites = sites.map(site => site.domain === "rougecue.org" ? { ...site, daily: site.daily.filter(day => day.date !== range.end) } : site);
    const partial = acquisitionComparisonPeriod(range, partialSites, clusterAcquisitionDays(partialSites));
    assert.equal(partial.total, null);
    assert.equal(partial.coverage.at(-1).sessions, null);
    assert.equal(partial.coverage.at(-1).covered, 6);
    assert.equal(partial.coverage[0].sessions, 26);
    overviewTrafficPeriod = "month";
    const monthly = render(React.createElement(SeoOverview));
    assert.match(monthly, /role="tab"[^>]*aria-selected="true"[^>]*>月环比/);
    assert.match(monthly, /SEO 成果会话 <strong>3,100<\/strong> 次/);
    assert.match(monthly, /<h3>月度环比<\/h3>[\s\S]*本期 2026-10-01—2026-10-31/);
    assert.match(monthly, /已归属入口会话 200/);
    assert.match(monthly, /Flatkey 自然搜索注册（人）<\/th><td>100<\/td><td>130<\/td><td>\+30<\/td><td>\+30%/);
    assert.doesNotMatch(monthly, /<h3>周度环比<\/h3>|本期 2026-11-12—2026-11-18/);
  } finally { overviewTrafficPeriod = "week"; overviewReads.clear(); }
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
