"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {buildLibrary}=require("../src/lib/keyword-library.ts");
const {libraryPage}=require("../src/lib/keyword-library-view.ts");
const start="2026-12-18",next="2026-12-25",now=new Date("2026-12-24T08:01:00Z");
const url="https://flatkey.ai/blog/gpu-rates",query="GPU Rates + API";
const history={id:"receipt",taskId:"historical",keyword:query,siteDomain:"flatkey.ai",pageUrl:url,
 country:"US",language:"en",status:"verified",contentVersion:"v1",kind:"source_blog",publishedAt:"2026-11-10T09:00:00Z"};
const slot=(i,day,changes={})=>({kind:"refresh",date:day,country:"US",language:"en-US",taskId:null,
 order:{id:"ed-"+String(i).padStart(24,"0"),state:"research",sourceHash:"a".repeat(64),country:"US",date:day,
  keyword:query,queryLanguage:"en",pageUrl:url,lane:"refresh",...changes}});
const make=(first=[],later=[],publications=[],knowledge=null)=>{
 const weeks=[{start,end:"2026-12-24",slots:first},{start:next,end:"2026-12-31",slots:later}]
  .map(w=>({...w,agendaVersion:1,items:[],planIds:[]}));
 const graph={tasks:[],historicalImports:[],publications,flatkeyWeeks:weeks};
 const before=JSON.stringify(graph);
 const data=buildLibrary([],{targets:[],asOf:null,knowledge},graph);
 assert.equal(JSON.stringify(graph),before);
 return (week=start,filters={})=>libraryPage(data,new URLSearchParams({scope:"all",mode:"active",planWeek:week,...filters}),now);
};
test("each week is projected on its own date with identical filters before counting rewrites",()=>{
 const original=slot(1,next,{state:"assigned"}),other=slot(2,start,{state:"assigned",keyword:"another"});
 const get=make([other],[original],[history]);
 for(const filters of [{},{q:query,exact:"1"},{country:"ES"},{country:"US",lang:"en"},{channel:"refresh"},{filter:"missing"}]){
  for(const selected of [start,next]){
   const current=get(selected,filters);
   for(const w of current.weeks)assert.equal(w.pending,get(w.start,{...filters,stage:"pending"}).matched,
     JSON.stringify({selected,week:w.start,filters}));
  }
 }
 for(const week of [start,next]){
  const made=get(week,{stage:"made"});
  assert.equal(made.matched,1);
  assert.equal(made.rows[0].delivery,"published");
  assert.equal(get(week).stageCounts.made,1);
 }
 assert.equal(get(next).matched,1);
 assert.equal(get(next,{stage:"pending"}).matched,0);
 assert.equal(get(next,{stage:"research"}).rows[0].plannedDate,next);
 assert.equal(get(next,{stage:"all"}).rows[0].stage,"made");
});
test("named research is separate from active work and keeps the original week, order and evidence",()=>{
 const a=slot(3,next),get=make([],[a,slot(4,next,{keyword:"",pageUrl:""})],[history]);
 assert.equal(get(next,{stage:"pending"}).matched,0);
 assert.equal(get(next).stageCounts.research,1);
 assert.equal(get(next,{stage:"made"}).matched,1);
 const item=get(next,{stage:"research"}).rows[0];
 assert.equal(item.text,query);
 assert.equal(item.progress,"research");
 assert.deepEqual(get(next,{stage:"research",entry:item.id}).detail.planRecord,{week:next,id:a.order.id});
 assert.equal(get(start,{stage:"research"}).matched,0);
});
test("a deferred slot is never a publication, even if there is no other version or current task",()=>{
 const a={...slot(4,next),gpuDeferred:true},get=make([],[a]);
 assert.equal(get().matched,0);
 assert.equal(get(next,{stage:"made"}).matched,0);
 assert.equal(get(next,{collection:"candidates"}).matched,0);
 const record=get(next,{collection:"overdue"}).rows[0];
 assert.equal(record.stage,"deferred");
 assert.equal(record.delivery,"none");
 const detail=get(next,{collection:"overdue",entry:record.id}).detail;
 assert.deepEqual(detail.planRecord,{week:next,id:a.order.id});
 assert.equal(detail.evidence[0].date,next);
 assert.equal(detail.evidence[0].deferred,true);
 assert.equal(get(start,{collection:"overdue"}).matched,0);
 assert.equal(make([],[a],[history])(next,{stage:"made"}).matched,1);
});
test("the overview's exact confirmed release suppresses stale research and never displaces a later order",()=>{
 const date="2026-12-21",a=slot(6,date);
 const receipt={orderId:a.order.id,sourceHash:a.order.sourceHash,contentHash:"b".repeat(64),locale:"en-US",
  query,url,kind:"refresh",planned:date,firstPublished:history.publishedAt,version:"2026-12-22T08:00:00Z",
  score:93,desktop:true,mobile:true,http:200,selfCanonical:true,sitemap:true,published:true};
 const knowledge=(changes={})=>({kind:"knowledge",releaseAllowed:false,status:"partial",blogReadback:{
  source:"cms-public-readback-v1",checkedAt:"2026-12-23T00:00:00Z",releaseAllowed:false,receipt:"c".repeat(64),
  rows:[{...receipt,...changes}]}});
 const get=make([a],[slot(7,next)],[],knowledge());
 assert.equal(get(start,{stage:"made"}).matched,1);
 assert.equal(get(start,{stage:"pending"}).matched,0);
 assert.equal(get(start,{stage:"research"}).matched,0);
 assert.equal(get(next,{stage:"research"}).matched,1);
 const detail=get(start,{entry:get(start).rows[0].id}).detail;
 assert.equal(detail.bindings[0].version,"sha256:"+receipt.contentHash);
 assert.deepEqual(detail.planRecord,{week:start,id:a.order.id});
 for(const edit of [{sourceHash:"e".repeat(64)},{planned:"2026-12-22"},{query:"gpu rates + api"},{score:89},{sitemap:false}]){
   const bad=make([a],[],[],knowledge(edit));
   assert.equal(bad(start,{stage:"made"}).matched,0);
   assert.equal(bad(start,{stage:"research"}).matched,1);
 }
});
test("competitor scope keeps exact market and spelling, clears stale selection and never crosses properties",()=>{
 const {competitorDirectory,competitorLinks,competitorQuery}=require("../src/lib/competitor-view.ts");
 const data={sources:[{name:"Main",home:"https://main.example"}],research:[
   {siteDomain:"flatkey.ai",competitors:[{name:"main.example"}],items:[{query,country:"US",organic10:[{url:"https://main.example/gpu"}]}]},
   {siteDomain:"rackrate.org",competitors:[{name:"rack.example"}],items:[{query:"unrelated",country:"ES",organic10:[{url:"https://rack.example/gpu"}]}]}]};
 assert.deepEqual(competitorDirectory(data,"flatkey.ai").peers.map(x=>x.host),["main.example"]);
 assert.deepEqual(competitorDirectory(data,"rackrate.org").countries,["ES"]);
 const scope={site:"flatkey.ai",country:"US",q:query,planWeek:next,record:slot(7,next).order.id};
 const links=competitorLinks(scope);
 const params=key=>new URL(links[key],"https://local.example").searchParams;
 for(const key of ["library","topics","plan","backlinks"])assert.equal(params(key).get("planWeek"),next);
 assert.equal(params("library").get("q"),query);
 assert.equal(params("library").get("exact"),"1");
 assert.equal(params("topics").get("group"),"topic");
 assert.equal(params("backlinks").get("dir0"),"US");
 assert.equal(params("backlinks").get("term"),query);
 assert.equal(params("plan").get("record"),scope.record);
 assert.equal(competitorLinks({...scope,site:"rackrate.org"}).backlinks,undefined);
 assert.equal(competitorLinks({...scope,site:"other.example"}).plan,undefined);
 assert.equal(competitorLinks({...scope,site:"jev-llm.com"}).plan,undefined);
 const cleared=competitorQuery({...scope,q:"",country:"",record:""});
 assert.equal(cleared.get("site"),scope.site);
 assert.equal(cleared.get("planWeek"),next);
 for(const k of ["country","q","record"])assert.equal(cleared.has(k),false);
});
test("scoped competitor navigation remains available for zero matches, without retaining a stale order on a new search",()=>{
 require.extensions[".css"]=m=>{m.exports={};};
 const {Competitors,Knowledge}=require("../src/components/PlatformKnowledgePage.tsx");
 const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
 const initial={site:"flatkey.ai",country:"US",q:query,planWeek:next,record:slot(8,next).order.id,tab:"competitors"};
 const data={kind:"competitors",status:"partial",releaseAllowed:false,research:[
   {siteDomain:"flatkey.ai",competitors:[{name:"main.example"}],items:[]},
   {siteDomain:"rackrate.org",competitors:[{name:"other.example"}],items:[]}]};
 const render=props=>renderToStaticMarkup(createElement(Competitors,{data,initial:{...initial,...props}})).replaceAll("&amp;","&");
 const none=render({});
 assert.match(none,/当前条件下没有匹配的竞品/);
 assert.ok(none.includes("record="+initial.record));
 assert.ok(none.includes("q=GPU+Rates+%2B+API&exact=1"));
 assert.ok(none.includes("dir0=US&term=GPU+Rates+%2B+API"));
 assert.ok(none.includes("group=topic"));
 const rack=render({site:"rackrate.org",record:"",country:"",q:""});
 assert.match(rack,/other\.example/);
 assert.doesNotMatch(rack,/main\.example|\/backlinks\?|record=/);
 assert.match(rack,/\/clusters\?site=rackrate.org&tab=plan&planWeek=2026-12-25/);
 const free=render({record:"",q:"a title"});
 assert.doesNotMatch(free,/record=|exact=1|term=a\+title/);
 const brand=renderToStaticMarkup(createElement(Knowledge,{initial:{...initial,tab:"brand"},data:{brands:[{siteDomain:"flatkey.ai"}]}}));
 assert.ok(brand.includes("/knowledge?tab=competitors&amp;site=flatkey.ai&amp;country=US"));
 assert.ok(brand.includes("record="+initial.record));
});
test("only exact research in this property can link to a read-only page, keyword and workflow task",()=>{
 const {competitorResearch}=require("../src/lib/competitor-view.ts");
 const initial={site:"flatkey.ai",country:"US",q:query,planWeek:next,tab:"competitors"};
 const item={id:"seo-20261218-original",country:"US",query,queryLanguage:"en",pageUrl:url};
 const data={kind:"competitors",releaseAllowed:false,status:"partial",research:[
   {siteDomain:"flatkey.ai",items:[item,{...item,country:"BR"},
     ...["https://rackrate.org/blog/x","https://flatkey.ai.x.org/","https://key@flatkey.ai/blog/x",
       "https://flatkey.ai/blog/x?secret=yes","javascript:bad"].map(pageUrl=>({...item,pageUrl}))]},
   {siteDomain:"rackrate.org",items:[{...item,pageUrl:"https://rackrate.org/gpu"}]}]};
 assert.deepEqual(competitorResearch(data,initial),[{country:"US",query,language:"en",page:url,task:item.id}]);
 assert.deepEqual(competitorResearch({...data,releaseAllowed:true},initial),[]);
 assert.deepEqual(competitorResearch({...data,research:[...data.research,data.research[0]]},initial),[]);
 const {Competitors}=require("../src/components/PlatformKnowledgePage.tsx");
 const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
 const html=renderToStaticMarkup(createElement(Competitors,{data,initial}));
 for(const part of ["href=\""+url,"\"/work/"+item.id,"exact=1","US · en"])assert.ok(html.includes(part),part);
 assert.doesNotMatch(html,/secret=yes|javascript:|rackrate\.org\/|key@/);
});
test("a rewrite must match the correct version and Beijing day, and only its own delivery settles it",()=>{
 const a=slot(9,"2026-12-21",{state:"drafting",draftHash:"a".repeat(64)});
 const publication={...history,kind:"optimization",taskId:a.order.id,contentVersion:"sha256:"+a.order.draftHash,publishedAt:"2026-12-20T16:30:00Z"};
 assert.equal(make([a],[],[publication])(start,{stage:"pending"}).matched,0);
 for(const edit of [{taskId:"older"},{contentVersion:"sha256:"+"c".repeat(64)},{publishedAt:"2026-12-20T15:59:59Z"}]){
   const get=make([a],[],[{...publication,...edit}]);
   assert.equal(get(start,{stage:"pending"}).matched,0);
   assert.equal(get(start,{stage:"research"}).matched,1);
   assert.equal(get(start,{stage:"made"}).matched,1);
   assert.equal(get(start).stageCounts.all,1);
 }
});
test("a weekly tool keeps its original reservation and requires its own query language before leaving research",()=>{
 const task={id:"seo-20261225-sample-tool",kind:"landing",siteDomain:"flatkey.ai",pageType:"tool",status:"ready",country:"US",
   language:"en",keyword:"  GPU costs? ",pageUrl:"https://flatkey.ai/compute/sample",dueAt:"2026-12-25T12:00:00+08:00",weekStart:"2026-12-21"};
 const binding={taskId:task.id,kind:"tool",country:"US",language:"en",week:next,date:next,original:next,reason:""};
 const week={start:next,end:"2026-12-31",agendaVersion:1,slots:[],items:[binding]};
 const plan={weekStart:"2026-12-28",id:"plan",status:"scheduled",taskIds:[task.id],
  targets:{cadence:"growth",landing:1,executionRange:{start:next,end:week.end}}};
 const get=(wordLanguage,change={},options={})=>{
   const state={tasks:[{...task,wordLanguage}],publications:[],flatkeyWeeks:[{...week,items:[{...binding,...change}]}]};
   const before=JSON.stringify(state);
   const data=buildLibrary([],{targets:[],plans:[plan],asOf:null,...options},state);
   const page=(extra={})=>libraryPage(data,new URLSearchParams({mode:"active",scope:"all",planWeek:next,...extra}),now);
   assert.equal(JSON.stringify(state),before);
   return page;
 };
 for(const lang of [undefined,null,"","und","mul","zxx","zzz","unknown","pt-BR"]){
   const view=get(lang);
   assert.equal(view({stage:"pending"}).matched,0);
   assert.equal(view().weeks.find(x=>x.start===next).pending,0);
   const candidate=view({stage:"research"}).rows[0];
   assert.equal(candidate.text,task.keyword);
   assert.equal(candidate.plannedDate,next);
   const detail=view({stage:"research",entry:candidate.id}).detail;
   assert.deepEqual(detail.planRecord,{week:next,id:task.id});
   assert.equal(detail.evidence[0].status,"research");
   assert.equal(detail.bindings[0].taskId,task.id);
   assert.equal(view({stage:"made"}).matched,0);
 }
 for(const change of [{country:"BR"},{language:"pt-BR"}])assert.equal(get("en",change)({stage:"pending"}).matched,0);
 for(const lang of ["en","en-US"])assert.equal(get(lang)({stage:"pending"}).matched,1);
 const old={...history,keyword:task.keyword,kind:"landing",pageUrl:task.pageUrl,taskId:task.id};
 const app=get(null,{}, {signals:[{country:task.country,query:task.keyword,queryLanguage:"en"}]});
 assert.equal(app({stage:"research"}).matched,1);
 assert.equal(get(null,{}, {projection:{tasks:[],publications:[old]}})({stage:"made"}).matched,1);
});
test("deferred delivery shows the planned day while retaining the distinct CMS version timestamp",()=>{
 const planned="2026-12-21",a={...slot(10,planned),gpuDeferred:true};
 const receipt={orderId:a.order.id,sourceHash:a.order.sourceHash,contentHash:"c".repeat(64),locale:"en-US",
  query,url,kind:"refresh",planned,firstPublished:history.publishedAt,version:"2026-12-22T22:00:00Z",
  score:93,desktop:true,mobile:true,http:200,selfCanonical:true,sitemap:true,published:true};
 const knowledge={kind:"knowledge",releaseAllowed:false,status:"partial",blogReadback:{
  source:"cms-public-readback-v1",checkedAt:"2026-12-23T00:00:00Z",releaseAllowed:false,receipt:"d".repeat(64),rows:[receipt]}};
 const get=make([a],[],[],knowledge),item=get(start,{collection:"overdue"}).rows[0];
 assert.equal(item.plannedDate,planned);
 const detail=get(start,{collection:"overdue",entry:item.id}).detail;
 assert.equal(detail.evidence[0].date,receipt.version);
 assert.equal(detail.delivery,"published");
 assert.equal(detail.bindings[0].version,"sha256:"+receipt.contentHash);
 assert.equal(get(start,{stage:"pending"}).matched,0);
 assert.equal(get(start,{stage:"made"}).matched,1);
});
