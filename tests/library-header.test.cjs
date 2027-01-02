require("./register-ui-modules.cjs");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {renderToStaticMarkup} = require("react-dom/server");
const Module = require("node:module");

const original = Module._load;
let library, liveSearch, libraryRequest, libraryResult, Competitors;
try {
  Module._load = function(name, parent, ...args) {
    if (name.endsWith("/ResearchTaskLink.module.css")) return {taskLink:"researchTaskLink"};
    if (name.endsWith(".module.css")) return {};
    if(parent?.filename.endsWith("/KeywordLibrary.tsx")){
      if(name==="next/navigation")return {useSearchParams:()=>liveSearch};
      if(name==="./useSeoAnalytics")return {useSeoRead:url=>{
        if(!url)return {data:null};
        libraryRequest=new URL(url,"https://test.invalid").searchParams;
        if (pendingControls) return {pending:true,previousData:pendingControls};
        return {data:libraryResult?.(libraryRequest)};
      }};
    }
    if (name === "next/navigation" && parent?.filename.endsWith("/WorkDirectory.tsx")) {
      return {useSearchParams: () => new URLSearchParams("view=plan")};
    }
    return original.call(this, name, parent, ...args);
  };
  library = require("../src/app/library/page.tsx").default;
  // The schedule is imported on demand. Resolve its CSS and navigation
  // dependencies while the same test loader is installed.
  require("../src/components/WorkDirectory.tsx");
  Competitors = require("../src/components/PlatformKnowledgePage.tsx").Competitors;
} finally { Module._load = original; }

async function render(params) {
  const html = renderToStaticMarkup(await library({searchParams: Promise.resolve(params)}));
  assert.doesNotMatch(html, /<nav[^>]*aria-label="总词库"/);
  assert.equal(html.match(/href="\/knowledge(?:\?[^"]*)?"/g)?.length, 1);
  assert.doesNotMatch(html,/接入凭证|href="\/(credentials|competitors|daily-seo-work-items)"/);
  return html;
}

test("the keyword library keeps the collection picker without a second navigation row", async () => {
  const html = await render({});
  assert.match(html, /role="combobox" aria-label="词库目录"/);
  assert.doesNotMatch(html, /周排期|view=plan/);
});

test("the dedicated schedule returns to the selected week and past never loops", async () => {
  const planWeek = "2026-12-18";
  const html = await render({view:"plan", planWeek});
  assert.match(html, /<h1>周排期<\/h1>/);
  assert.match(html, /<a[^>]*href="\/library\?planWeek=2026-12-18"[^>]*>返回总词库/);
  assert.match(await render({planWeek:"past"}), /<a[^>]*href="\/library"[^>]*>返回总词库/);
});

let pendingControls;
test("all four sites show only the keyword interval, without a traffic card or stale banner",async t=>{
  const {buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  t.after(()=>{libraryResult=undefined;liveSearch=undefined;});
  for(const site of ["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]){
    const data=buildLibrary([],{site,targets:[],asOf:null});
    const start="2026-11-30",end="2026-12-27";
    liveSearch=new URLSearchParams({site,planWeek:"2026-12-25"});
    libraryResult=p=>({...libraryPage(data,p),start,end,warnings:["近期 GSC 数据待更新"],
      traffic:{start:"2026-11-24",end,daily:[]}});
    const html=await render({});
    assert.equal(html.match(/2026-11-30 至 2026-12-27/g)?.length,1);
    assert.doesNotMatch(html,/站点自然流量|GA4|GSC 点击|GSC 展示|全部搜索原词|统计口径说明|2026-11-24|近期 GSC 数据待更新/);
    assert.match(html,/aria-label="词库目录"/);
    assert.equal(libraryRequest.has("details"),false);
    libraryResult=p=>({...libraryPage(data,p),warnings:["近期 GSC 数据待更新","有日期未通过 GSC 校验"]});
    const warning=await render({});
    assert.match(warning,/有日期未通过 GSC 校验/);
    assert.doesNotMatch(warning,/近期 GSC 数据待更新/);
  }
});

test("pending filters keep the search field mounted and hide the previous clickable rows",async t=>{
  const {buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const keyword="previous keyword";
  const data=buildLibrary([],{targets:[],asOf:null},{tasks:[{id:"old",siteDomain:"flatkey.ai",country:"BR",language:"pt-BR",keyword,
    pageUrl:"https://flatkey.ai/pt/tools/google-search-api",source:"human",kind:"landing",status:"review_pending",dueAt:"2026-12-04T11:45:00+08:00"}]});
  pendingControls=libraryPage(data,new URLSearchParams("stage=all"),new Date("2026-12-23T03:00:00Z"));
  t.after(()=>{pendingControls=undefined;liveSearch=undefined;});
  liveSearch=new URLSearchParams("q=searching&stage=all");
  const html=await render({});
  assert.match(html,/aria-label="搜索词库"[^>]*value="searching"/);
  assert.match(html,/正在读取原词/);
  assert.doesNotMatch(html,/previous keyword|<tbody|<dialog/);
});

test("the production library has only three tabs and opens a legacy research link in the pending list",async t=>{
  const {buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const {mergeContentPush}=require("../src/lib/content-work-intake.ts");
  const week="2027-01-01",day="2027-01-05",keyword="transcribir entrevistas";
  const row=mergeContentPush(null,{site:"flatkey.ai",originalId:"ed-es",originalTaskId:"original-es",primary:keyword,
    country:"ES",language:"es",secondary:["transcripción de entrevistas"],url:null,status:"review_pending",claimed:false,
    originalDate:"2026-12-31",dueDate:day,carryReason:"moved",source:{tag:"regular",ref:"ed-es:v1",eventAt:null},
    firstEventAt:null,missing:["target-unverified"]},"2027-01-01T02:00:00Z");
  const data=buildLibrary([],{targets:[],asOf:null,intake:[row]});
  t.after(()=>{liveSearch=undefined;libraryResult=undefined;});
  libraryResult=p=>libraryPage(data,p,new Date("2027-01-02T03:00:00Z"));
  liveSearch=new URLSearchParams({planWeek:week});
  const page=await render({});
  assert.equal(libraryRequest.get("core"),"1");
  const tabs=page.match(/<div role="group" aria-label="制作状态"[^>]*>.*?<\/div>/)?.[0];
  assert.equal(tabs.match(/<button/g).length,3);
  assert.match(tabs,/全部<span>1<\/span>.*待处理<span>1<\/span>.*已制作<span>0<\/span>/);
  assert.doesNotMatch(page,/内容任务|待审核|待调研|草稿待审|复核中/);
  liveSearch=new URLSearchParams({planWeek:week,stage:"research",entry:data.terms[0].id,source:"regular",day});
  const detail=await render({});
  assert.equal(libraryRequest.get("stage"),"pending");
  assert.match(detail,/aria-pressed="true"[^>]*>待处理/);
  for(const part of [keyword,"transcripción de entrevistas",day,"2026-12-31","ed-es:v1","目标页待核","moved","/work/original-es?planWeek="+week])
    assert.ok(detail.includes(part),part);
  assert.doesNotMatch(detail,/内容任务|待审核|待调研|草稿待审|复核中/);
});

test("browser back restores the live library filters and record even with stale server props", async t=>{
  const {buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const keyword="api de busca do google", week="2026-12-04", id="seo-20261210-flatkey-br-api-de-busca-do-google-dados-serp";
  const data=buildLibrary([],{targets:[],asOf:null},{tasks:[{id,siteDomain:"flatkey.ai",country:"BR",language:"pt-BR",keyword,
    pageUrl:"https://flatkey.ai/pt/tools/google-search-api",source:"human",kind:"landing",status:"review_pending",dueAt:week+"T11:45:00+08:00"}]});
  const entry=data.terms[0].id;
  t.after(()=>{liveSearch=undefined;libraryResult=undefined;});
  liveSearch=new URLSearchParams({planWeek:"2026-12-18",collection:"overdue",stage:"all",q:keyword,entry});
  const requests=[];
  libraryResult=p=>{
    requests.push(p.toString());
    return libraryPage(data,p,new Date("2026-12-23T03:00:00Z"));
  };
  const html=await render({planWeek:"2026-12-25",q:"stale"});
  assert.equal(requests.length,2);
  const list=new URLSearchParams(requests[0]);
  assert.equal(libraryRequest.get("entry"),entry);
  libraryRequest=list;
  for(const [key,value] of liveSearch)if(key!=="entry")assert.equal(libraryRequest.get(key),value);
  assert.equal(libraryRequest.has("entry"),false);
  assert.equal(libraryRequest.has("details"),false);
  const request=libraryRequest.toString();
  liveSearch.delete("entry");
  assert.doesNotMatch(await render({}),/<dialog/);
  assert.equal(libraryRequest.toString(),request);
  assert.match(html,/<dialog[^>]*>.*api de busca do google/s);
  assert.ok(html.includes('href="/work/'+id+'?planWeek='+week+'"'));
  assert.doesNotMatch(html,/stale/);
});

test("a competitor topic opens the exact research row without requiring a GSC hit or changing the observation directory",async t=>{
  const {competitorLinks}=require("../src/lib/competitor-view.ts");
  const {buildLibrary,withExactResearch}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const week="2026-12-25",q="gpu training cost calculator",country="US";
  t.after(()=>{liveSearch=undefined;libraryResult=undefined;});
  for (const site of ["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]) {
    const id="seo-test-"+site,scope={site,country,q,planWeek:week};
    const item={country,query:q,id,queryLanguage:"unknown",pageUrl:"https://"+site+"/calculator"};
    const panel={kind:"competitors",releaseAllowed:false,status:"partial",research:[
      {siteDomain:site,items:[item,{...item,id:id+"-es",country:"ES"},
        {...item,id:id+"-other",query:q+" comparison"}]}]};
    const source=buildLibrary([],{site,targets:[],asOf:null});
    let result;
    libraryResult=p=>{
      const exact=p.get("mode")==="research" && p.get("exact")==="1" && !p.has("collection");
      const library=exact?withExactResearch(source,panel,p.get("q"),p.get("country")):source;
      return result=libraryPage(library,p,new Date("2026-12-25T04:00:00Z"));
    };
    const topicLink=competitorLinks(scope).topics;
    liveSearch=new URL(topicLink,"https://test.invalid").searchParams;
    const html=await render({});
    assert.equal(result.total,1,site);
    assert.equal(libraryRequest.get("mode"),"research");
    assert.equal(libraryRequest.get("group"),"topic");
    assert.equal(libraryRequest.get("planWeek"),week);
    assert.equal(libraryRequest.has("collection"),false);
    assert.equal(result.groups[0].total,1);
    assert.equal(result.groups[0].stats,null);
    assert.equal(result.groups[0].hot,0);
    assert.equal(result.groups[0].unknown,1);
    assert.ok(html.includes(result.groups[0].label));
    liveSearch.set("topic",result.groups[0].key);
    liveSearch.delete("group");
    await render({});
    assert.equal(libraryRequest.get("topic"),liveSearch.get("topic"));
    assert.equal(result.rows.length,1);
    const [term]=result.rows;
    assert.equal(term.text,q);
    assert.equal(term.country,country);
    assert.equal(term.stats,null);
    assert.equal(term.language,"");
    assert.equal(result.details[term.id].research[0].id,id);
    assert.equal(result.details[term.id].research[0].page.url,item.pageUrl);
    assert.equal(result.details[term.id].planRecord,undefined);
    assert.equal(source.terms.length,0);
    liveSearch=new URLSearchParams({...scope,collection:"observed",group:"topic",exact:"1"});
    await render({});
    assert.equal(result.total,0);
    assert.equal(libraryRequest.get("collection"),"observed");
    const free=new URL(competitorLinks(scope,false).topics,"https://test.invalid").searchParams;
    assert.equal(free.has("exact"),false);
    assert.equal(free.has("mode"),false);
  }
});

test("exact topic lookup keeps the saved topic and no stale group, assignment or language filters",async t=>{
  const {buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const q="GPU Rates + API",site="flatkey.ai",country="US",topicName="GPU rental prices";
  const data=buildLibrary([],{asOf:null,targets:[{site,keyword:q,country,topicId:"topic",topicName,
    publishedUrls:[],plannedUrls:[],taskIds:[],languageStatus:"unknown"}]});
  t.after(()=>{liveSearch=undefined;libraryResult=undefined;});
  liveSearch=new URLSearchParams({mode:"research",q,exact:"1",country,site,group:"topic",
    stage:"pending",lang:"en",channel:"refresh",filter:"heat",record:"stale",topic:"stale"});
  libraryResult=p=>libraryPage(data,p);
  const html=await render({});
  assert.equal(libraryRequest.get("group"),"topic");
  assert.equal(libraryRequest.get("stage"),"all");
  for(const key of ["lang","channel","filter","record","topic"])assert.equal(libraryRequest.has(key),false,key);
  assert.ok(html.includes(topicName));
  liveSearch.set("group","intent");
  await render({});
  assert.equal(libraryRequest.has("group"),false);
});

const researchWeek="2026-12-25", sourceDay="2026-12-23", trainingQuery="gpu training cost calculator";
function evidencePanel(siteDomain,items) {
  const originalTasks=items.filter(x=>x.id!==null).length;
  return {kind:"competitors",status:"partial",releaseAllowed:false,sourceDay,research:[
    {siteDomain,coverage:{records:items.length,originalTasks,researchQueries:items.length-originalTasks},items}]};
}
const firstTen=Array.from({length:10},(_,i)=>({rank:i+1,url:"https://peer.example/"+(i+1)}));
const independent={id:null,query:"ai video camera movement prompts",country:"US",queryLanguage:"en",
  pageUrl:"https://rougecue.org/how-to-use",pageType:"research",reviewedAt:"2026-12-21",organic10:firstTen,
  analysis5:5,priority:"review",gaps:["query-evidence","safety-review","keyword-id"]};
const binding={siteDomain:"flatkey.ai",country:"US",keyword:trainingQuery,language:"en",wordLanguage:null,
  id:"seo-20261225-flatkey-us-gpu-training-cost-calculator",source:"human",kind:"landing",status:"ready",
  pageUrl:"https://flatkey.ai/compute/gpu-training-cost-calculator",dueAt:researchWeek+"T12:00:00+08:00",
  researchReview:{keyword:trainingQuery,country:"US",language:"en",reviewedAt:"2026-11-28T11:44:25.645Z",
    serpResults:firstTen.map(u=>u.url),openedResults:firstTen.slice(0,5).map(u=>u.url),duplicateTaskIds:[]}};
async function exactDetail(t,panel,task) {
  const {buildLibrary,withExactResearch}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const {siteDomain:site,items:[item]}=panel.research[0];
  const data=buildLibrary([],{site,targets:[],asOf:null},{tasks:task?[task]:[],publications:[]});
  const library=withExactResearch(data,panel,item.query,item.country);
  const record=library.terms.find(row=>row.text===item.query);
  assert.ok(record);
  t.after(()=>{liveSearch=undefined;libraryResult=undefined;});
  liveSearch=new URLSearchParams({site,q:item.query,country:item.country,mode:"research",exact:"1",
    planWeek:researchWeek,scope:"all",entry:record.id});
  libraryResult=p=>libraryPage(library,p,new Date("2026-12-25T02:00:00Z"));
  const html=await render({});
  return {html,detail:libraryResult(liveSearch).detail,library};
}

test("a counted legacy task is not discarded by its prefix and both links keep the selected Friday",async t=>{
  const {competitorResearch}=require("../src/lib/competitor-view.ts");
  const {createElement}=require("react");
  for(const [site,id,q]of [["flatkey.ai","kw-real-20261111-us-gpu-prices","gpu rental prices"],
    ["rackrate.org","cluster-rackrate-service-20261110","gpu rental"]]){
    const scope={site,country:"US",q,planWeek:researchWeek};
    const item={id,country:"US",query:q,queryLanguage:"en",pageUrl:"https://"+site+"/prices"};
    const panel=evidencePanel(site,[item]);
    assert.equal(competitorResearch(panel,scope)[0].task,id);
    const path='href="/work/'+id+'?planWeek='+researchWeek+'"';
    assert.ok(renderToStaticMarkup(createElement(Competitors,{data:panel,initial:scope})).includes(path));
    assert.ok((await exactDetail(t,panel)).html.includes(path));
    for(const patch of [{id:"bad/url"},{id:".."},{id:"seo-"},{id:" bad "},{id:"a?key=a"}]){
      const bad=evidencePanel(site,[{...item,...patch}]);
      assert.ok(!competitorResearch(bad,scope)[0]?.task);
      assert.doesNotMatch((await exactDetail(t,bad)).html,/href="\/work\//);
    }
    panel.research[0].coverage.originalTasks=0;
    assert.ok(!competitorResearch(panel,scope)[0]?.task);
    assert.doesNotMatch((await exactDetail(t,panel)).html,/href="\/work\//);
  }
});

test("independent dated queries remain research without a task, scheduled binding or metric",async t=>{
  const {competitorResearch,competitorLinks}=require("../src/lib/competitor-view.ts");
  const {withExactResearch,buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const site="rougecue.org",scope={site,q:independent.query,country:"US",planWeek:researchWeek};
  const panel=evidencePanel(site,[independent]);
  const [row]=competitorResearch(panel,scope);
  assert.equal(row?.task,"");assert.equal(row?.reviewedAt,independent.reviewedAt);
  const {html,detail,library}=await exactDetail(t,panel);
  assert.equal(detail.research[0].id,null);
  assert.deepEqual(detail.taskIds,[]);assert.deepEqual(detail.bindings,[]);
  assert.equal(detail.research[0].page.url,independent.pageUrl);
  assert.equal(detail.research[0].volume,null);assert.equal(detail.research[0].difficulty,null);
  assert.equal(detail.planRecord,undefined);assert.equal(detail.stats,null);
  assert.ok(html.includes(independent.reviewedAt));assert.doesNotMatch(html,/href="\/work\/|\/work\/null/);
  const topics=libraryPage(library,new URL(competitorLinks(scope).topics,"https://example.org").searchParams);
  assert.equal(topics.total,1);assert.equal(topics.groups[0].stats,null);
  for(const collection of ["assigned","candidates","observed"]){
    assert.equal(libraryPage(library,new URLSearchParams({mode:"active",collection})).matched,0);
  }
  const empty=buildLibrary([],{site,targets:[],asOf:null});
  for(const patch of [{id:undefined},{pageType:"landing"},{reviewedAt:"2026-12-24"},{reviewedAt:"2026-02-30"},
    {reviewedAt:null},{country:"ES"},{queryLanguage:"unknown"},{organic10:firstTen.slice(1)},
    {organic10:[...firstTen.slice(0,9),firstTen[0]]},{pageUrl:"https://other.example/"},
    {pageUrl:"https://rougecue.org/path?x=1"},{pageUrl:null},{gaps:[]},{volume:95},{difficulty:32},
    {metricDate:"2026-12-21"},{analysis5:6},{organic10:[...firstTen,null]},
    {organic10:firstTen.map(x=>({...x,url:"https://one.example/#"+x.rank}))}]){
    const bad=evidencePanel(site,[{...independent,...patch}]);
    assert.deepEqual(competitorResearch(bad,scope),[]);
    assert.equal(withExactResearch(empty,bad,scope.q,scope.country),empty);
  }
  const duplicate=evidencePanel(site,[independent,{...independent}]);
  assert.deepEqual(competitorResearch(duplicate,scope),[]);
  assert.equal(withExactResearch(empty,duplicate,scope.q,scope.country),empty);
  panel.research[0].coverage.researchQueries=0;
  assert.deepEqual(competitorResearch(panel,scope),[]);
  assert.equal(withExactResearch(empty,panel,scope.q,scope.country),empty);
});

const reviewedItem={id:binding.id,query:trainingQuery,country:"US",queryLanguage:"unknown",pageUrl:binding.pageUrl,
  organic10:firstTen,analysis5:0,reviewedAt:"2026-11-28T11:44:25.645Z"};
test("original opened URLs and structured first-five analyses are labelled independently",async t=>{
  const {html,detail}=await exactDetail(t,evidencePanel(binding.siteDomain,[reviewedItem]),binding);
  assert.equal(detail.bindings[0].review.openedFirstFive,5);
  assert.equal(detail.research[0].analysis,0);
  assert.match(html,/实际打开前5页 5\/5/);
  assert.match(html,/前五分析 0 \/ 5/);
  assert.doesNotMatch(html,/US · unknown/);
  assert.match(html,/US · 语种待核/);
  const paths=html.match(/href="\/work\/[^"]+"/g);
  assert.equal(paths.length,2);assert.equal(new Set(paths).size,1);
  assert.equal(paths[0],'href="/work/'+binding.id+'?planWeek='+researchWeek+'"');
});
test("a wrapped original link keeps a single focusable hit area on a mobile viewport",async t=>{
  const {html}=await exactDetail(t,evidencePanel(binding.siteDomain,[reviewedItem]),binding);
  assert.ok(html.includes("<span>"+binding.id+"</span>"));
  const css=require("node:fs").readFileSync(require.resolve("../src/components/KeywordLibrary.module.css"),"utf8");
  const rule=css.match(/\.originalLink\s*\{([^}]+)\}/)?.[1];
  assert.match(rule,/display:\s*(?:inline-)?flex/);
  assert.match(rule,/max-width:\s*100%/);
  assert.match(rule,/min-height:\s*(?:3[2-9]|4[0-9])px/);
});

test("the secondary research link has one bounded hit area in both the drawer and competitor directory",async t=>{
  const panel=evidencePanel(binding.siteDomain,[reviewedItem]);
  const {html}=await exactDetail(t,panel,binding);
  const scope={site:binding.siteDomain,country:"US",q:trainingQuery,planWeek:researchWeek};
  const directory=renderToStaticMarkup(require("react").createElement(Competitors,{data:panel,initial:scope}));
  for(const page of [html,directory]){
    const anchors=page.match(/<a\b[^>]*class="[^"]*\bresearchTaskLink\b[^"]*"[^>]*>[\s\S]*?<\/a>/g)??[];
    assert.equal(anchors.length,1);
    assert.ok(anchors[0].includes('href="/work/'+binding.id+'?planWeek='+researchWeek+'"'));
    assert.ok(anchors[0].includes("<span>"+binding.id+"</span>"));
  }
  const css=require("node:fs").readFileSync(require.resolve("../src/components/ResearchTaskLink.module.css"),"utf8");
  const rule=css.match(/\.taskLink\s*\{([^}]+)\}/)?.[1];
  assert.match(rule,/display:\s*inline-flex/);
  assert.match(rule,/max-width:\s*100%/);
  assert.match(rule,/min-height:\s*44px/);
  assert.match(css,/\.taskLink\s*>\s*span\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/);
});
