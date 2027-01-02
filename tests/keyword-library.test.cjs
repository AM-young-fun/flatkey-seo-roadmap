const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), ts=require("typescript"), Module=require("node:module"),path=require("node:path");
require.extensions[".ts"]=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const {buildLibrary,trend,sum,hasHeat}=require("../src/lib/keyword-library.ts");
const {groupRows,libraryPage}=require("../src/lib/keyword-library-view.ts");
const {KIND,PROPERTY,DIMENSIONS,shift}=require("../scripts/lib/keyword-day.cjs");
const {countryCode}=require("../src/lib/keyword-topics.ts");
const name="GPU preço é 1?";
const days=(n=28)=>Array.from({length:n},(_,i)=>({
  date:shift("2026-09-01",i),kind:KIND,property:PROPERTY,observedAt:"2026-11-11T10:00:00.000Z",
  type:"web",complete:true,dataState:"final",
  byProperty:{aggregationType:"byProperty",observedAt:"2026-11-11T10:00:00.000Z",dimensions:DIMENSIONS.byProperty,pageSizes:[0],rows:[]},
  byPage:{aggregationType:"byPage",observedAt:"2026-11-11T10:00:00.000Z",dimensions:DIMENSIONS.byPage,pageSizes:[0],rows:[]}
}));
const target={site:"flatkey.ai",keyword:name,topicId:"tl",topicName:"Verified topic",wordLanguage:"pt-BR",language:"pt-BR",
  country:"BR",publishedUrls:[],plannedUrls:[],taskIds:[],languageStatus:"match",rankSource:"serp",rank:3,checkedAt:"2026-11-10T11:00:00Z"};
const date="2026-11-11T10:01:00Z";
const source={targets:[target],asOf:date};
const view=(library,query="")=>libraryPage(library,new URLSearchParams(query));
const metric=(impressions,clicks=0,position=5)=>({impressions,clicks,position,days:1});
test("exact queries and country, explicit word language, market aliases and no case folding",()=>{
 const d=days();
 d[3].byProperty.rows.push(["bra",name,1,50,11],["esp",name,0,8,9],["bra",name.toUpperCase(),0,9,9],["zzz",name,0,11,12]);
 const data=buildLibrary(d,{targets:[target,{...target,country:null},{...target,site:"invalid.com",keyword:"excluded"}],asOf:date});
 assert.equal(data.terms.length,5);
 const p=view(data);
 assert.equal(p.total,3);assert.equal(p.totals.impressions,67);
 assert.equal(p.rows[0].topic,"Verified topic");assert.equal(p.rows[0].language,"pt-BR");
 assert.equal(p.rows.filter(r=>!r.language).length,2);
 assert.equal(view(data,"scope=history").matched,2);
 assert.equal(view(data,"scope=all&country=%3F").rows[0].stats,null);
 assert.equal(view(data,"scope=all&country=zzz").rows[0].stats.impressions,11);
 assert.equal(view(data,"scope=all&lang=pt-BR").matched,2);
 assert.equal(view(data,"scope=all&lang=%3F").matched,3);
 assert.equal(view(data,"country=BR&q=pre%C3%A7o").matched,2);
 assert.equal(countryCode("usa"),"US");assert.equal(countryCode("esp"),"ES");assert.equal(countryCode("xxx"),"xxx");
});
test("preserve fragments; a byPage row is never a byProperty result",()=>{
 const d=days(),base="https://flatkey.ai/pt/blog/pricing";
 d[8].byProperty.rows=[["bra",name,0,2,1]];
 d[11].byProperty.rows=[["bra",name,1,8,11]];
 d[20].byPage.rows=[["bra",base,name,5,50,4],["bra",base+"#row",name,5,42,4],["bra",base+"#step",name,2,9,7],["bra",base,"new",1,4,7]];
 const data=buildLibrary(d,source);
 const page=view(data,"country=BR");
 assert.deepEqual(page.totals,metricDays(10,1,9,2));
 const info=view(data,"entry="+page.rows[0].id).detail;
 assert.equal(info.pages.length,1);
 assert.equal(info.pages[0].fragments.length,2);assert.equal(info.pages[0].stats.impressions,50);
 assert.equal(info.shown,1);assert.equal(info.stats.impressions,10);assert.equal(info.ranks[0].rank,3);
 assert.equal(page.rows[1].stats,null);assert.equal(page.rows[1].weeks.filter(Boolean).length,0);
 function metricDays(impressions,clicks,position,days){return {impressions,clicks,position,days};}
});
test("missing dates disable incomplete totals, missing rows remain null even with a complete calendar",()=>{
 const d=days();
 d[17].byProperty.rows.push(["bra",name,0,20,20]);
 d[24].byProperty.rows.push(["bra",name,0,100,15]);
 const partial=buildLibrary(d.filter((_,i)=>i!==23),source);
 assert.equal(partial.missing.length,1);assert.equal(partial.terms[0].stats,null);
 assert.equal(partial.terms[0].weeks[3],null);assert(!hasHeat(partial.terms[0]));
 const full=buildLibrary(d,source);
 assert.equal(full.terms[0].weeks[1],null);assert(hasHeat(full.terms[0]));
 assert.throws(()=>buildLibrary([...d,d[0]],source),/duplicate_day/);
 const absent=view(buildLibrary([],source));assert.equal(absent.totals,null);assert.equal(absent.hotCount,0);assert.equal(absent.end,null);
});
test("heat cutoffs, comparable cohort, net growth, rank declines and sustained contribution",()=>{
 const pair=(a,b)=>trend([null,null,a,b],sum([a,b]));
 assert(pair(metric(20),metric(50)).hot);assert(!pair(metric(19),metric(80)).hot);
 assert(!pair(metric(60),metric(89)).hot);assert(!pair(metric(80),metric(111)).hot);
 assert(pair(metric(60,5,5),metric(90,10,6)).growth);
 assert(!pair(metric(60,4,5),metric(90,11,6)).growth);
 assert(!pair(metric(60,5,5),metric(90,10,6.01)).growth);
 assert(pair(metric(10,0,30),null).opportunity);assert(!pair(metric(10,0,4.9),null).opportunity);
 const weeks=[metric(8,2),metric(8,2),metric(8,8),metric(8,8)];
 assert(trend(weeks,sum(weeks)).steady);assert(!trend([null,...weeks.slice(1)],sum(weeks)).steady);
 const d=days();
 for(let i=0;i<4;i++){d[15].byProperty.rows.push(["bra","term"+i,0,20,10]);d[22].byProperty.rows.push(["bra","term"+i,0,50,10]);}
 d[22].byProperty.rows.push(["bra","term4",0,1000,10]);
 const [g]=groupRows(buildLibrary(d,{targets:[],asOf:null}).terms,"country");
 assert(g.comparable&&g.signals.hot);assert.equal(g.after.impressions,200);assert.equal(g.stats.impressions,1280);
 const [insufficient]=groupRows(buildLibrary(d,source).terms,"country");
 assert(!insufficient.comparable);assert(!insufficient.signals.hot);
 assert.equal(insufficient.hot,4);
});
test("active task destinations supersede broad catalog aliases; live, held and historical versions stay distinct",()=>{
 const d=days(),pageUrl="https://flatkey.ai/pt/blog/original",dest="https://flatkey.ai/pt/blog/other";
 d[1].byPage.rows=[["bra",dest,name,3,47,3]];
 const task={id:"source",contentVersion:"v1",keyword:name,country:"BR",siteDomain:"flatkey.ai",language:"pt-BR",business:"GPU",pageUrl,status:"drafting",dueAt:date};
 const doc={...task,taskId:task.id,publishedAt:date,status:"verified",contentVersion:"old"};
 const workflow={tasks:[task,{...task,id:"deleted",deletedAt:date},{...task,id:"gh",channel:"github"},{...task,id:"sibling",siteDomain:"other.ai"}],publications:[doc],
   historicalImports:[{siteDomain:"flatkey.ai",publications:[{...doc,sourceTaskId:"old",contentVersion:"archive"}]}]};
 const data=buildLibrary(d,{...source,targets:[{...target,plannedUrls:[dest],publishedUrls:[dest]}]},workflow);
 const page=view(data,"filter=mismatch");
 assert.equal(page.total,1);assert.equal(page.rows[0].bound,1);assert.equal(page.rows[0].category,"GPU");
 const detail=view(data,"entry="+page.rows[0].id).detail;
 assert.equal(detail.boundPages[0].url,pageUrl);assert.equal(detail.related[0].url,dest);
 assert.deepEqual(detail.bindings.map(b=>b.version),["v1","old","archive"]);
 assert.equal(view(data,"country=ES&entry="+page.rows[0].id).detail,null);
});
test("word-language conflicts, inactive SERP and unknown are never silently promoted",()=>{
 const data=buildLibrary(days(),{...source,targets:[{...target,languageStatus:"mismatch",rank:2}],signals:[{country:"BR",query:name,queryLanguage:"es-ES"}]});
 const page=view(data);assert.equal(page.rows[0].language,"");assert(page.rows[0].conflict);
 assert.equal(view(data,"entry="+page.rows[0].id).detail.ranks.length,0);
 const noLang=view(buildLibrary(days(),{...source,targets:[{...target,wordLanguage:null}]}));
 assert.equal(noLang.rows[0].language,"");
});
test("filter, sort, drill down and pagination retain the matched denominator; URL parameters stay private",()=>{
 const d=days(),url="https://flatkey.ai/blog/safe?token=secret#intro";
 for(let n=0;n<80;n++)d[6].byProperty.rows.push(["usa","GPU rental "+n,0,n+1,90-n]);
 d[0].byPage.rows.push(["usa",url,"GPU rental 5",0,1,2]);
 const data=buildLibrary(d,{targets:[],asOf:null});
 const p=view(data,"country=US&category=GPU&topic=GPU&intent="+encodeURIComponent("采购与租赁")+"&page=37");
 assert.equal(p.page,4);assert.equal(p.rows.length,5);assert.equal(p.total,80);
 const best=view(data,"sort=position");assert.equal(best.rows[0].stats.position,11);
 const item=view(data,"q=blog%2Fsafe").rows[0];
 const detail=view(data,"entry="+item.id).detail;assert(!JSON.stringify(detail).includes("secret"));
 assert.equal(view(data,"q=other").total,0);assert.equal(view(data,"group=country").groups[0].total,80);
});
test("deduplicate exact draft versions and keep the latest review status with no release action",()=>{
 const draft={country:"BR",query:name,language:"pt-BR",queryLanguage:"pt-BR",taskId:"pt",version:"v3",url:"https://flatkey.ai/pt/blog/original",need:"intent"};
 const data=buildLibrary(days(),{...source,drafts:[{...draft,state:"held"},draft,{...draft,version:"v2",state:"revise"}]});
 const detail=view(data,"entry="+data.terms[0].id).detail;
 assert.equal(detail.bindings.length,2);assert.match(detail.bindings[0].state,/待确认/);assert.match(detail.bindings[1].state,/退回修改/);
});
function withMocks(file,mocks) {
 const old=Module._load;
 try {
   Module._load=(name,...args)=>Object.hasOwn(mocks,name)?mocks[name]:old.call(Module,name,...args);
   const fileName=path.join(__dirname,"..",file);
   delete require.cache[require.resolve(fileName)];
   return require(fileName);
 } finally{Module._load=old;}
}
test("protected read model rejects collector tokens, invalid sessions, malformed keys and cache reuse by the browser",async()=>{
 let reads=0,actor="human";
 class WorkflowError extends Error{constructor(code,msg,status){super(msg);this.status=status;}}
 const {GET}=withMocks("src/app/api/seo/keyword-library/route.ts",{
  "../../../../lib/prisma":{},
  "@/lib/seo-workflow-http":{authorizeWorkflow:async()=>({actor,localPreview:true}),workflowErrorResponse:e=>new Response(null,{status:e.status}),
    workflowHeaders:{"Cache-Control":"private, no-store"}},
  "@/lib/seo-workflow-state":{WorkflowError},
  "@/lib/services/keyword-library":{loadKeywordLibrary:async()=>{reads++;return buildLibrary(days(),source);}},
  "@/lib/services/backlinks":{keywordLibraryBacklinks:async()=>({items:[]})},
  "@/lib/work-directory":{backlinkDirectory:()=>({rows:[]})},
  "@/lib/keyword-library-view":{libraryPage}
 });
 const url="https://example.org/api/seo/keyword-library";
 assert.equal((await GET(new Request(url,{headers:{Authorization:"Bearer test"}}))).status,403);
 actor="collector";assert.equal((await GET(new Request(url))).status,403);
 actor="human";assert.equal((await GET(new Request(url+"?entry=x"))).status,400);assert.equal(reads,0);
 const response=await GET(new Request(url));assert.equal(response.headers.get("cache-control"),"private, no-store");
 assert.equal(response.status,200);assert.equal(reads,1);assert.equal((await response.json()).total,1);
 assert.match(response.headers.get("server-timing"),/library;dur=.*page;dur=.*total;dur=/);
 const profile=await GET(new Request(url+"?mode=active&profile=1"));
 assert.equal(profile.headers.get("cache-control"),"private, no-store");
 const timing=await profile.json();
 assert.deepEqual(Object.keys(timing),["durationMs","phases","payloadBytes"]);
 assert.ok(timing.payloadBytes>0);
 assert.deepEqual(timing.phases.map(p=>p.phase).sort(),["library","links","page"]);
 actor="collector";
 assert.equal((await GET(new Request(url+"?profile=1"))).status,403);
 assert.equal(reads,2);
});
test("the first screen can render while the ledger is pending, without inventing counts or bypassing link filters",async()=>{
 let reads=0;
 const {GET}=withMocks("src/app/api/seo/keyword-library/route.ts",{
   "next/cache":{},"../../../../lib/prisma":{},
   "@/lib/seo-workflow-http":{authorizeWorkflow:async()=>({actor:"human",localPreview:true}),workflowErrorResponse:e=>new Response(null,{status:e.status}),workflowHeaders:{"Cache-Control":"private, no-store"}},
   "@/lib/seo-workflow-state":{WorkflowError:class extends Error{constructor(code,msg,status){super(msg);this.status=status;}}},
   "@/lib/services/keyword-library":{loadKeywordLibrary:async()=>buildLibrary(days(),{targets:[],asOf:null},{tasks:[],publications:[published("original")]})},
   "@/lib/services/backlinks":{keywordLibraryBacklinks:async()=>{reads++;return {items:[]};}},
   "@/lib/work-directory":{backlinkDirectory:()=>({rows:[]})},
   "@/lib/keyword-library-view":{libraryPage}
 });
 const get=extra=>GET(new Request("https://example.org/api/seo/keyword-library?mode=active&scope=all&stage=all"+extra));
 const first=await get("&core=1");
 assert.equal(first.headers.get("cache-control"),"private, no-store");
 const page=await first.json();
 assert.equal(reads,0);
 assert.equal(page.linksPending,true);
 assert.equal(page.linksAvailable,false);
 assert.deepEqual(page.linkCounts,{});
 assert.equal(page.rows[0].links,null);
 assert.ok(!Object.hasOwn(page.rows[0],"otherLinks"));
 const selected=await (await get("&core=1&planWeek=2027-01-01")).json();
 assert.equal(selected.planWeek,"2027-01-01");
 assert.equal(selected.linksPending,true);
 assert.equal(reads,0);
 for(const bad of ["&links=none","&page=2","&details=page","&country=US","&site=modelfit.cc","&core=1",
    "&source=manual","&planWeek=2027-01-02","&planWeek=2027-01-01&planWeek=2027-01-08"])
   assert.equal((await get("&core=1"+bad)).status,400);
 const full=await (await get("")).json();
 assert.equal(reads,1);
 assert.equal(full.linksAvailable,true);
 assert.equal(full.total,page.total);
 assert.equal(full.rows[0].id,page.rows[0].id);
 assert.deepEqual(full.rows[0].stats,page.rows[0].stats);
 assert.equal((await (await get("&links=none")).json()).total,full.total);
 assert.equal(reads,2);
});

test("the default page only reuses a current signed-in result and never serves it to filters or collectors",async t=>{
 const original=process.env.DATABASE_URL;
 process.env.DATABASE_URL="postgresql://localhost/fixture";
 t.after(()=>{if(original===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=original;});
 let revision="one",reads=0,actor="human";
 const cache=new Map();
 const {GET}=withMocks("src/app/api/seo/keyword-library/route.ts",{
   "next/cache":{unstable_cache:fn=>async key=>{
     if(!cache.has(key))cache.set(key,await fn(key));
     return cache.get(key);
   }},
   "../../../../lib/prisma":{prisma:{$queryRaw:async()=>[{revision}]}},
   "@/lib/seo-workflow-http":{authorizeWorkflow:async()=>({actor,localPreview:false}),workflowErrorResponse:e=>new Response(null,{status:e.status}),workflowHeaders:{"Cache-Control":"private, no-store"}},
   "@/lib/seo-workflow-state":{WorkflowError:class extends Error{constructor(code,msg,status){super(msg);this.status=status;}}},
   "@/lib/services/keyword-library":{loadKeywordLibrary:async()=>{reads++;return buildLibrary(days(),source);}},
   "@/lib/services/backlinks":{keywordLibraryBacklinks:async()=>({items:[]})},
   "@/lib/work-directory":{backlinkDirectory:()=>({rows:[]})},
   "@/lib/keyword-library-view":{libraryPage:(_,params)=>({rows:[{text:revision}],linksAvailable:true,warnings:[],missing:[],country:params.get("country")})}
 });
 const get=extra=>GET(new Request("https://example.org/api/seo/keyword-library?mode=active&scope=all&stage=all"+extra));
 const first=await get("");
 const second=await get("");
 assert.deepEqual(await second.json(),await first.json());
 assert.equal(second.headers.get("cache-control"),"private, no-store");
 assert.match(second.headers.get("server-timing"),/first-page-hit/);
 assert.equal(reads,1);
 assert.equal((await (await get("&country=BR")).json()).country,"BR");
 revision="two";
 assert.equal((await (await get("")).json()).rows[0].text,"two");
 assert.equal(reads,3);
 actor="collector";
 assert.equal((await get("")).status,403);
 assert.equal(reads,3);
});

test("the private importer validates both views, skips unchanged records and never overwrites changed days",async()=>{
 const store=new Map();
 const {importKeywordDay,readKeywordDay}=withMocks("src/lib/services/keyword-day-import.ts",{
   "../prisma":{prisma:{
     $executeRaw:async(sql,kind,date,observedAt,payload)=>{
       assert.match(sql.join("?"),/ON CONFLICT \(kind, date\) DO NOTHING/);
       assert.match(sql.join("?"),/::jsonb/);
       assert.equal(kind,KIND);assert.equal(typeof payload,"string");
       if(store.has(date))return 0;
       store.set(date,{kind,date,observedAt,complete:true,payload});return 1;
     },
     $queryRaw:async(sql,kind,date)=>{
       assert.match(sql.join("?"),/payload::text/);
       assert.equal(kind,KIND);
       return store.has(date)?[store.get(date)]:[];
     }
   }}});
 const day=days()[0],headers={"Cache-Control":"private, no-store"};
 assert.equal((await importKeywordDay({...day,dataState:"all"},headers)).status,400);assert.equal(store.size,0);
 assert.deepEqual(await readKeywordDay(day.date),[]);
 day.byPage.rows.push(["usa","https://flatkey.ai/blog/example","GPU",1,3,46.333333333333336]);day.byPage.pageSizes=[1];
 assert.equal((await (await importKeywordDay(day,headers)).json()).stored,true);
 assert.deepEqual((await readKeywordDay(day.date))[0].payload,day);
 assert.equal((await (await importKeywordDay(day,headers)).json()).stored,false);
 day.byProperty.rows.push(["usa","GPU",1,2,3]);day.byProperty.pageSizes=[1];
 assert.equal((await importKeywordDay(day,headers)).status,409);
 assert.equal(JSON.parse(store.get(day.date).payload).byProperty.rows.length,0);
 const precise=JSON.parse(store.get(day.date).payload);
 precise.byPage.rows[0][5]=46.33333333333334;
 assert.equal((await importKeywordDay(precise,headers)).status,409);
 assert.equal((await readKeywordDay(day.date))[0].payload.byPage.rows[0][5],46.333333333333336);
});

test("a plan and its cross-market link keep the exact query without matching similar terms, private parameters or task IDs",()=>{
 const d=days(), url="https://flatkey.ai/blog/example?private-id=abc#word";
 d[1].byProperty.rows=[["usa","GPU",0,9,9],["usa","gpu",0,4,7],["usa","GPU pricing",0,3,7],["esp","GPU",0,5,8]];
 d[1].byPage.rows=[["usa",url,"GPU",0,3,7]];
 const data=buildLibrary(d,{...source,targets:[{...target,taskIds:["GPU"],plannedUrls:[url]}]});
 assert.equal(view(data,"scope=all&country=US&q=GPU").matched,3);
 assert.equal(view(data,"scope=all&country=US&q=GPU&exact=1").matched,1);
 assert.equal(view(data,"scope=all&q=GPU&exact=1").matched,2);
 assert.equal(view(data,"scope=all&q=private-id").matched,0);
 assert.equal(view(data,"scope=all&q=GPU+&exact=1").matched,0);
 assert.equal(view(data,"scope=all&q=GPU+&exact=1").totals,null);
});

test("latest local version is explicit, an obsolete target stays only in history and an unknown original task does not create a link",()=>{
 const d=days(), url="https://flatkey.ai/pt/blog/new", old="https://flatkey.ai/pt/blog/old";
 const draft={taskId:"draft",country:"BR",query:name,language:"pt-BR",queryLanguage:"pt",url:old,version:"v1",state:"pending",observedAt:"2026-12-17T12:00:00.000Z"};
 const drafts=[draft,{...draft,url,version:"v2",state:"held",observedAt:"2026-12-18T12:00:00.000Z"}];
 d[1].byPage.rows=[["bra",old,name,0,10,8]];
 const data=buildLibrary(d,{...source,drafts});
 const detail=view(data,"entry="+data.terms[0].id).detail;
 assert.equal(detail.boundPages.length,1);assert.equal(detail.boundPages[0].url,url);
 assert.equal(detail.mismatch,true);assert.equal(detail.bindings[0].version,"v2");assert(!detail.bindings[0].previous);
 assert(detail.bindings[1].previous);assert(detail.bindings.every(b=>!b.taskLink));
});

test("stage counts stay reversible and independent of query-language checks, paths and pagination",()=>{
 const d=days(),pageUrl="https://flatkey.ai/pt/blog/gpu",extra=name.toUpperCase();
 for(const q of [name,extra]) {
   d[16].byProperty.rows.push(["bra",q,0,20,7]);
   d[26].byProperty.rows.push(["bra",q,0,60,5]);
 }
 d[16].byPage.rows.push(["bra",pageUrl,extra,0,20,7]);
 d[16].byProperty.rows.push(["esp",name,1,4,8]);
 const data=buildLibrary(d,{...source,targets:[
   {...target,plannedUrls:[pageUrl],rankUrl:pageUrl},
   {...target,country:"ES",wordLanguage:null,publishedUrls:[pageUrl],pageState:"published"},
   {...target,country:"DE",publishedUrls:[pageUrl]}
 ],signals:[{country:"BR",query:extra,queryLanguage:"pt-BR"}]});
 const base=view(data,"stage=unsupported");
 assert.equal(base.stage,"all");
 assert.deepEqual(base.stageCounts,{all:3,pending:1,made:1,discovered:1});
 const saved=view(data,"stage=recorded");
 assert.equal(saved.matched,2);
 assert.equal(saved.stageCounts.discovered,1);
 assert.deepEqual(saved.rows.map(r=>r.stage).sort(),["made","pending"]);
 assert.equal(view(data,"scope=all&stage=made").matched,2);
 assert.equal(view(data,"scope=history&stage=made").rows[0].country,"DE");
 const made=view(data,"stage=made&filter=pending");
 assert.equal(made.rows[0].country,"ES");assert.equal(made.rows[0].delivery,"published");
 assert.deepEqual(made.stageCounts,{all:1,pending:0,made:1,discovered:0});
 const p=view(data,"stage=pending&filter=heat&country=BR&page=88");
 assert.deepEqual(p.stageCounts,{all:2,pending:1,made:0,discovered:1});
 assert.equal(p.selected,1);assert.equal(p.counts.pending,0);assert.equal(p.counts.heat,1);
 assert.equal(p.page,1);assert.equal(p.rows[0].text,name);assert.equal(p.hot[0].stage,"pending");
 assert.equal(p.rows[0].delivery,"none");assert.equal(p.totals.impressions,80);
 assert.equal(p.tree[0].rows.length,1);assert.equal(p.tree[0].rows[0].hot,1);
 const discovered=view(data,"stage=discovered&lang=pt-BR&entry="+p.rows[0].id);
 assert.equal(discovered.rows[0].text,extra);assert.equal(discovered.rows[0].delivery,"none");
 assert.equal(discovered.detail,null);
 const path=new URLSearchParams({country:"BR",category:p.rows[0].category,topic:p.rows[0].topic,intent:p.rows[0].intent,
    q:name,exact:"1",stage:"made"});
 const empty=view(data,path);
 assert.equal(empty.matched,0);assert.equal(empty.stageCounts.pending,1);assert.equal(empty.tree.length,4);
 for(const level of empty.tree)assert.equal(level.rows.find(r=>r.key===path.get(level.field)).total,0);
 path.set("stage","pending");path.set("entry",p.rows[0].id);
 assert.equal(view(data,path).detail.stage,"pending");
});

test("only verified delivery evidence marks an existing term made, even with incomplete GSC days",()=>{
 const pageUrl="https://flatkey.ai/pt/blog/project",publishedAt="2024-02-03T00:00:00Z";
 const task={id:"t",siteDomain:"flatkey.ai",pageUrl,language:"pt-BR",country:"BR",keyword:name,status:"published",contentVersion:"v1"};
 const pub={...task,taskId:task.id,publishedAt};
 const page=(publications=[],archive=[])=>view(buildLibrary(days(14),source,
    {tasks:[task],publications,historicalImports:[{siteDomain:task.siteDomain,publications:archive}]})).rows[0];
 assert.equal(page().stage,"pending");
 assert.equal(page([{...pub,status:"failed"},{...pub,pageUrl:"https://example.org"},{...pub,publishedAt:"2999-01-01T00:00:00Z"}]).stage,"pending");
 assert.equal(page([],[{...pub,verificationState:"published_unverified"}]).stage,"pending");
 assert.equal(page([],[{...pub,verificationState:"live_verified"}]).delivery,"published");
 assert.equal(page([pub]).stage,"made");assert.equal(page([pub]).stats,null);
 assert.equal(page([{...pub,status:"verified"}]).delivery,"published");
 assert.equal(view(buildLibrary([],{...source,targets:[{...target,pageState:"planned",publishedUrls:[pageUrl]}]})).rows[0].stage,"pending");
});

test("independent review applies only to the latest draft and never implies publication",()=>{
 const pageUrl="https://flatkey.ai/pt/blog/project",reviewedAt="2024-02-03T00:00:00Z";
 const task={id:"t",siteDomain:"flatkey.ai",pageUrl,language:"pt-BR",country:"BR",keyword:name,
   updatedAt:reviewedAt,status:"review_pending",contentVersion:"sha256:"+"a".repeat(64)};
 const review={taskId:task.id,pageUrl,country:task.country,language:task.language,rawQuery:name,queryLanguage:"pt-BR",
   reviewedAt,querySource:"GSC",contentVersion:task.contentVersion,writer:"writer",reviewer:"reviewer",writingRun:"one",reviewRun:"two",
   audience:"developers",contribution:"examples",sourceEvidence:["https://example.org"],reviewReceipt:"receipt",
   evidenceHash:"sha256:"+"b".repeat(64),scores:{intent:15,audience:15,accuracy:20,originality:15,fluency:15,structure:10,product:5,technical:5},
   checks:{facts:true,links:true,locale:true,claims:true,intent:true,unique:true,useful:true,examples:true,images:true,arithmetic:true,
     queryFit:true,titlePromises:true,buyerQuestions:true,addedValue:true},blockers:[],feedback:"pass",verdict:"pass"};
 const held={taskId:task.id,query:name,country:task.country,language:task.language,url:pageUrl,version:task.contentVersion,
   state:"held",reviewDigest:"c".repeat(64),observedAt:reviewedAt};
 const row=(editorialReview,drafts=[])=>view(buildLibrary([],{...source,drafts},{tasks:editorialReview?[{...task,editorialReview}]:[]})).rows[0];
 assert.equal(row(review).delivery,"reviewed");assert.equal(row(review).stage,"made");
 assert.equal(row({...review,reviewRun:"one"}).stage,"pending");
 assert.equal(row({...review,rawQuery:name.toUpperCase()}).delivery,"draft");
 assert.equal(row(null,[held]).delivery,"reviewed");
 assert.equal(row(null,[{...held,reviewDigest:null}]).stage,"pending");
 const revised={...held,observedAt:"2024-02-04T00:00:00Z",state:"revise",version:"sha256:"+"d".repeat(64)};
 assert.equal(row(null,[held,revised]).stage,"pending");assert.equal(row(review,[held,revised]).delivery,"draft");
});

test("production catalog excludes ranking-only aliases from published counts and keeps genuine inventory",async()=>{
 const pageUrl="https://flatkey.ai/pt/blog/project",rankUrl="https://flatkey.ai/pt/blog/other";
 const base=[{...target,id:"a",keyword:"production",publishedUrls:[pageUrl],pageState:"published"},
   {...target,id:"b",keyword:"plan",plannedUrls:[rankUrl],pageState:"planned"}];
 const expanded=[...base,{...target,id:"c",keyword:"rank only"}].map(t=>({...t,rankUrl,
   publishedUrls:[...t.publishedUrls,rankUrl],pageState:"published",workState:"completed"}));
 let historyReads=0,hotspotHistory,planReads=0,activePlans,dashboardHistory;
 const publications=["published","verified","draft"].map(status=>({status}));
 const loadWorkflowSnapshot=async()=>{historyReads++;return {tasks:[],publications};};
 const hotspots=withMocks("src/lib/services/growth-hotspots.ts",{
   "server-only":{},"@/lib/prisma":{prisma:{seoWorkflowRecord:{findMany:async()=>{planReads++;return [];}}}},
   "@/lib/growth-hotspots":{buildGrowthHotspotView:(_,history)=>{hotspotHistory=history;return {items:[]};}},
   "./growth-strategy":{loadGrowthStrategy:async()=>({})},"./seo-workflow":{loadWorkflowSnapshot}
 });
 const {loadKeywordLibrary}=withMocks("src/lib/services/keyword-library.ts",{
   "server-only":{},"../prisma":{prisma:{$queryRaw:async()=>[],seoWorkflowRecord:{findMany:async()=>{
     planReads++;
     return ["scheduled","reviewed","draft"].map(status=>({recordId:status,status,payload:{id:status,status,taskIds:[]}}));
   }}}},
   "../growth-keyword-catalog":{catalogWorkspace:()=>({targets:expanded,generatedAt:date})},
   "./keyword-history":{readKeywordHistory:async()=>null},
   "./growth-workspace":{readKeywordCatalogInputs:async()=>({}),readCatalogStrategy:async()=>({}),loadGrowthDashboardWorkspace:async(_local,_now,_site,_tx,plans,history)=>{
     dashboardHistory=await history;
     activePlans=await plans;
     return {targets:base};
   }},
   "./growth-hotspots":hotspots,"./seo-workflow":{loadWorkflowSnapshot,
     readKeywordWorkflowRows:async()=>["scheduled","reviewed","draft"].map(status=>({kind:"plan",recordId:status,status,payload:{id:status,status,taskIds:[]}}))}
 });
 const data=await loadKeywordLibrary(false),page=view(data,"stage=made");
 assert.equal(historyReads,1);
 assert.equal(planReads,0);
 assert.deepEqual(activePlans.map(row=>row.status),["scheduled","reviewed"]);
 assert.deepEqual(hotspotHistory,{tasks:[],publications});
 assert.deepEqual(dashboardHistory,{tasks:[],publications:publications.slice(0,2)});
 await hotspots.loadGrowthHotspotView(false);
 assert.equal(historyReads,2);
 assert.equal(planReads,1);
 assert.deepEqual(page.stageCounts,{all:3,pending:2,made:1,discovered:0});
 assert.equal(page.rows[0].text,"production");assert.equal(page.rows[0].bound,1);
 const other=view(data,"q=rank+only&stage=pending");
 assert.equal(other.rows[0].bound,0);assert.equal(view(data,"entry="+other.rows[0].id).detail.ranks[0].url,rankUrl);
});

test("a failed full plan read preserves the narrower catalog and its incomplete-history warning",async()=>{
 let fallbackReads=0;
 const {loadKeywordLibrary}=withMocks("src/lib/services/keyword-library.ts",{
   "server-only":{},"../prisma":{prisma:{$queryRaw:async()=>[],
     seoWorkflowRecord:{findMany:async()=>{throw Error("history unavailable");}}}},
   "../growth-keyword-catalog":{catalogWorkspace:base=>base},
   "./keyword-history":{readKeywordHistory:async()=>null},
   "./growth-workspace":{
     readKeywordCatalogInputs:async()=>({}),readCatalogStrategy:async()=>({}),
     loadDashboardPlans:async()=>{fallbackReads++;return [];},
     loadGrowthDashboardWorkspace:async(_local,_now,_site,_tx,plans)=>{await plans;return {targets:[target],generatedAt:date};}
   },
   "./growth-hotspots":{loadGrowthHotspotView:async()=>({items:[]})},
   "./seo-workflow":{loadWorkflowSnapshot:async()=>({tasks:[],publications:[]}),readKeywordWorkflowRows:async()=>{throw Error("history unavailable");}},
   "./platform-panels":{loadPanel:async()=>null}
 });
 const data=await loadKeywordLibrary(false);
 assert.equal(fallbackReads,1);
 assert.equal(data.terms.length,1);
 assert.ok(data.warnings.includes("任务与交付记录未读到"));
 assert.ok(!data.warnings.includes("目标词库未读到"));
});

const active=(data,query="",now="2026-12-20T03:00:00Z")=>
 libraryPage(data,new URLSearchParams("scope=all&mode=active&"+query),new Date(now));
const job=(id,extra={})=>({id,siteDomain:"flatkey.ai",keyword:id,kind:"blog",pageType:"blog",source:"automation",
 country:"US",language:"en",status:"ready",weekStart:"2026-12-14",dueAt:"2026-12-17T16:00:00Z",
 pageUrl:"https://flatkey.ai/blog/"+id,...extra});
const schedule=(start,taskIds,extra={})=>({id:"plan-"+start,weekStart:shift(start,3),status:"scheduled",taskIds,
 targets:{cadence:"growth",executionRange:{start,end:shift(start,6)}},...extra});
const published=(id,extra={})=>({id:"pub-"+id,taskId:id,keyword:id,kind:"source_blog",siteDomain:"flatkey.ai",
 country:"US",language:"en",pageUrl:"https://flatkey.ai/blog/"+id,contentVersion:"v1",
 status:"verified",publishedAt:"2024-06-01T00:00:00Z",verifiedAt:"2024-06-01T00:01:00Z",...extra});

test("an expired ranking capture cannot delay the assigned list or change its filters",async t=>{
 const now=Date.parse("2026-12-31T00:00:00Z");
 t.mock.method(Date,"now",()=>now);
 let reads=0,release;
 const held=new Promise(resolve=>{release=resolve;});
 const {loadKeywordLibrary,keywordHistoryComplete,canDeferHistory}=withMocks("src/lib/services/keyword-library.ts",{
   "server-only":{},"../prisma":{prisma:{$queryRaw:async()=>[]}},
   "../growth-keyword-catalog":{catalogWorkspace:(base,_,ranked)=>({...base,targets:ranked})},
   "./keyword-history":{readKeywordHistory:async()=>{reads++;return held;}},
   "./growth-workspace":{readKeywordCatalogInputs:async()=>({}),readCatalogStrategy:async()=>({}),loadGrowthDashboardWorkspace:async()=>({targets:[],generatedAt:new Date(now).toISOString()})},
   "./growth-hotspots":{loadGrowthHotspotView:async()=>({items:[]})},
   "./platform-panels":{loadPanel:async()=>null},
   "./seo-workflow":{loadWorkflowSnapshot:async()=>({tasks:[],publications:[published("original")]}),readKeywordWorkflowRows:async()=>[]}
 });
 assert.equal(canDeferHistory(),true);
 const list=await loadKeywordLibrary(false,"flatkey.ai",false,true,"one",true);
 assert.equal(reads,0);
 assert.equal(list.historyDeferred,true);
 const status=keywordHistoryComplete();
 const details=loadKeywordLibrary(false,"flatkey.ai",false,true,"one");
 const archived={...target,topicId:null,topicName:null,rank:null,wordLanguage:null,languageStatus:"unknown",membership:"review"};
 release([{...archived,id:"archive-only",keyword:"rank only"},
   {...archived,id:"original",keyword:"original",country:"US",language:"en"}]);
 assert.equal(await status,true);
 const complete=await details;
 assert.equal(reads,1);
 for(const filter of ["","country=US","q=original","stage=made","group=country","filter=linked","page=2"]){
   const {historyDeferred,...page}=active(list,filter);
   assert.equal(historyDeferred,true);
   assert.deepEqual(page,active(complete,filter));
 }
 assert.equal(active(list).rows[0].text,"original");
 assert.equal(active(complete,"entry="+active(complete).rows[0].id).detail.configured[0],"en");
 assert.equal((await loadKeywordLibrary(false)).terms.some(row=>row.text==="rank only"),true);
 assert.equal(reads,1);
});

for (const first of ["assigned","full"]) test(`assigned and observed pages share a snapshot with ${first} first`,async()=>{
 const archive=days(),task=job("original",{dueAt:"2026-12-25T03:00:00Z"});
 const {mergeContentPush}=require("../src/lib/content-work-intake.ts");
 const {contentIntakeKind}=require("../src/lib/services/content-work-intake.ts");
 const intake=mergeContentPush(null,{site:"flatkey.ai",originalId:"manual-a",originalTaskId:null,
   primary:"intake only",country:"US",language:"en",secondary:[],url:null,originalDate:"2026-12-25",dueDate:"2026-12-25",
   source:{tag:"manual",ref:"manual-a",eventAt:null},status:"research",claimed:false,firstEventAt:null,missing:["target-unverified"]},date);
 const work={tasks:[task],publications:[published("delivered")]};
 const plans=[schedule("2026-12-25",[task.id])];
 const signal={site:"flatkey.ai",channel:"keyword-plan",releaseAllowed:false,day:"2026-12-24",week:"2026-12-25",
   observedAt:"2026-12-24T03:00:00Z",source:"a".repeat(64),calendarHash:"b".repeat(64),
   rows:[{country:"US",date:"2026-12-25",lane:"regular",index:0,keyword:"Plan Only!",topic:"weekly",origin:"TopicMap",note:"selected"}]};
 for(const day of archive){
   day.byProperty.rows.push(["usa","original",1,3,5],["usa","delivered",0,2,7],["usa","search only",20,50,2]);
   day.byPage.rows.push(["usa",task.pageUrl,"original",1,3,5]);
   day.byProperty.rows.push(["usa","intake only",1,2,4]);
   day.byProperty.rows.push(["usa","Plan Only!",2,4,3]);
   day.byProperty.pageSizes=[5];
   day.byPage.pageSizes=[1];
 }
 const calls={days:0,traffic:0,workflow:0,plan:0};
 const {loadKeywordLibrary}=withMocks("src/lib/services/keyword-library.ts",{
   "server-only":{},"../prisma":{prisma:{
     $queryRaw:async(sql,...args)=>{
       if(sql.join("").includes("SeoReportVersion")){
         calls.plan++;
         assert.match(sql.join(""),/DISTINCT ON \(payload->>'week'\).*ORDER BY payload->>'week', id DESC/s);
         assert.deepEqual(args,["flatkey.ai","SEO_OVERVIEW_V1_KEYWORD-PLAN"]);
         return [{id:"SEO_OVERVIEW_V1_KEYWORD-PLAN:2026-12-24:0000000003",periodStart:new Date(signal.day),payload:signal}];
       }
       calls.days++;
       return archive.map(day=>({date:day.date,payload:JSON.stringify(day)}));
     },
     seoWorkflowRecord:{findMany:async()=>plans.map(payload=>({payload}))},
     seoAnalyticsDay:{findMany:async()=>{calls.traffic++;return [];}}
   }},
   "../growth-keyword-catalog":{catalogWorkspace:()=>({targets:[],generatedAt:date})},
   "./keyword-history":{readKeywordHistory:async()=>null},
   "./growth-workspace":{readKeywordCatalogInputs:async()=>({}),readCatalogStrategy:async()=>({}),loadGrowthDashboardWorkspace:async()=>({targets:[]})},
   "./growth-hotspots":{loadGrowthHotspotView:async()=>({items:[]})},
   "./platform-panels":{loadPanel:async()=>null},
   "./seo-workflow":{loadWorkflowSnapshot:async()=>{calls.workflow++;return work;},
     readKeywordWorkflowRows:async site=>{
       assert.equal(site,intake.site);
       return [...plans.map(payload=>({kind:"plan",payload})),
         {kind:contentIntakeKind,recordId:intake.id,siteDomain:site,payload:intake}];
     }}
 });
 const assignedRead=()=>loadKeywordLibrary(false,"flatkey.ai",false,true);
 const fullRead=()=>loadKeywordLibrary(false);
 if(first==="full")await fullRead();
 const [assigned,full]=await Promise.all([assignedRead(),fullRead()]);
 assert.deepEqual(calls,{days:1,traffic:0,workflow:1,plan:1});
 assert.equal(assigned.terms.length,4);
 assert.equal(full.terms.length,5);
 assert.equal(assigned.traffic,undefined);
 const filters="planWeek=2026-12-25";
 const original=active(full,filters).rows.find(t=>t.text==="original");
 assert.equal(original.stats.clicks,28);
 const pending=active(assigned,filters+"&stage=pending&source=manual");
 assert.deepEqual(pending.rows.map(row=>row.text),["intake only"]);
 assert.equal(pending.rows[0].stats.clicks,28);
 const selected=active(assigned,filters+"&stage=pending&source=TopicMap&day=2026-12-25&channel=regular");
 assert.deepEqual(selected.rows.map(row=>row.text),["Plan Only!"]);
 assert.equal(selected.rows[0].stats.clicks,56);
 assert.equal(selected.weeks.find(w=>w.start===signal.week).pending,1);
 assert.equal(active(assigned,"planWeek=2027-01-01&source=TopicMap").matched,0);
 assert.equal(assigned.warnings.includes("关键词排期暂时无法读取"),false);
 for(const key of ["","&stage=made","&stage=pending&source=manual","&stage=pending&source=TopicMap","&sort=position","&sort=clicks","&group=topic","&q=original","&entry="+original.id])
   assert.deepEqual(active(assigned,filters+key),active(full,filters+key));
 assert.equal(active(full,"collection=observed&q=search+only").rows[0].stats.clicks,560);
 assert.equal(await assignedRead(),assigned);
 assert.equal(await fullRead(),full);
});

test("explicit cancellation suppresses a planned task without suppressing verified publication or inventory",()=>{
 const id="seo-20261210-flatkey-br-api-de-busca-do-google-dados-serp",keyword="api de busca do google";
 const url="https://flatkey.ai/pt/tools/google-search-api";
 const task=job(id,{title:"【用户已取消】巴西葡语产品页：获取谷歌搜索结果并完成首次调用",keyword,kind:"landing",pageType:"tool",
   source:"human",status:"review_pending",country:"BR",language:"pt-BR",pageUrl:url,contentVersion:"v10",dueAt:"2026-12-04T11:45:00+08:00"});
 const catalog={...target,keyword,taskIds:[id],plannedUrls:[url],pageState:"planned"};
 const inputs={targets:[catalog],asOf:date,plans:[schedule("2026-12-04",[id])]};
 const before=JSON.stringify(task);
 const data=buildLibrary([],inputs,{tasks:[task]});
 assert.equal(active(data,"planWeek=2026-12-04&stage=pending").matched,0);
 assert.equal(active(data,"collection=overdue").matched,0);
 const detail=active(data,"collection=history&entry="+data.terms[0].id).detail;
 assert.equal(active(data,"collection=candidates").matched,0);
 assert.equal(active(data,"collection=history").stageCounts.pending,0);
 assert.equal(detail.stage,"cancelled");
 assert.deepEqual(detail.boundPages,[]);
 assert.equal(detail.bindings[0].taskId,id);
 assert.equal(detail.bindings[0].date,"2026-12-04");
 assert.equal(detail.bindings[0].state,"用户已取消");
 const live=published(id,{keyword,kind:"landing",country:"BR",language:"pt-BR",pageUrl:url});
 const made=buildLibrary([],inputs,{tasks:[task],publications:[live]});
 assert.equal(active(made,"stage=made").rows[0].delivery,"published");
 const inventory={...catalog,membership:"formal",keywordId:"known",pageState:"published",maintenancePublishedUrls:[url],publishedUrls:[url]};
 assert.equal(active(buildLibrary([],{...inputs,targets:[inventory]},{tasks:[task]}),"stage=made").matched,1);
 assert.equal(active(buildLibrary([],inputs,{tasks:[{...task,title:"用户已取消？待核"}]}),"collection=overdue").matched,1);
 assert.equal(JSON.stringify(task),before);
});

test("a carried bound order resolves to its task and actual week, including from the overdue collection",()=>{
 const id="seo-20261221-flatkey-us-uncensored-llm-api-pricing-comparison", keyword="uncensored llm api";
 const task=job(id,{keyword,dueAt:"2026-12-22T14:15:00+08:00"}), orderId="ed-3bb81e75df53d9d2d85a1b30";
 const week="2026-12-18", carried="2026-12-25";
 const order={id:orderId,taskId:id,date:"2026-12-22",keyword,pageUrl:task.pageUrl,country:"US",lane:"regular",state:"assigned"};
 const build=(moved,stopped=false)=>{
   const weeks=[{start:week,slots:[{order,taskId:id}],items:[{taskId:id,week,date:order.date,kind:"new",reason:""}]}];
   if(moved)weeks.push({start:carried,slots:[{order:{...order,date:carried,carriedFrom:week},taskId:id}],
     items:[{taskId:id,week:carried,date:carried,kind:"new",reason:""}]});
   return buildLibrary([],{targets:[],asOf:date,plans:[schedule(week,[id])]},
     {tasks:[stopped?{...task,title:"【用户已取消】原单"}:task],flatkeyWeeks:weeks});
 };
 for(const moved of [false,true]){
   const data=build(moved), actual=moved?carried:week;
   for(const query of ["planWeek="+actual+"&stage=pending","collection=overdue&planWeek=2027-01-01"]){
     const detail=active(data,query+"&entry="+data.terms[0].id,"2027-01-04T03:00:00Z").detail;
     assert.equal(detail.marker.orderId,orderId);
     assert.deepEqual(detail.planRecord,{week:actual,id});
   }
 }
 assert.equal(active(build(true,true),"planWeek="+carried).matched,0);
});

test("expired standalone and assigned stories stay in history, never in the active, overdue or candidate queues",t=>{
 const later="2026-12-23T03:00:00Z",start="2026-12-18",day="2026-12-21";
 t.mock.timers.enable({apis:["Date"],now:Date.parse(later)});
 const story={kind:"rapid_hotspot",origin:"vendor",observedAt:day+"T06:00:00Z",
   expiresAt:"2026-12-24T05:00:00Z",eventAt:day+"T05:00:00Z",eventId:"launch"};
 const task=job("original",{dueAt:day+"T03:00:00Z",weekStart:day});
 const make=(keyword,state,extra={})=>({id:"ed-"+keyword,date:day,country:"US",lane:"extra",
   queryLanguage:"en",keyword,pageUrl:"https://flatkey.ai/blog/"+keyword,story,state,sourceHash:"a".repeat(64),...extra});
 const records=[make("held","held",{draftHash:"b".repeat(64)}),make("research","research"),
   make("original","assigned",{taskId:task.id,story:{...story,kind:"planned_hotspot",expiresAt:"2026-12-22T05:00:00Z"}})];
 const flatkeyWeeks=[{start,items:[{taskId:task.id,date:day,week:start,kind:"new",reason:""}],
   slots:records.map(order=>({order,language:"en-US",taskId:order.taskId||null,date:day}))}];
 const workflow={tasks:[task],flatkeyWeeks};
 const data=buildLibrary([],{targets:[],asOf:later,plans:[schedule(start,[task.id])]},workflow);
 const history=active(data,"collection=history",later);
 assert.equal(history.matched,3);
 for(const row of history.rows) {
   const detail=active(data,"collection=history&entry="+row.id,later).detail;
   assert.equal(detail.marker.expired,true);assert.equal(detail.marker.orderId,"ed-"+row.text);
   assert.equal(detail.evidence.length,1);assert.equal(detail.evidence[0].basis,"history");
   assert.equal(detail.evidence[0].taskId,row.text==="original"?task.id:"ed-"+row.text);
   assert.deepEqual(detail.planRecord,{week:start,id:detail.evidence[0].taskId});
   assert.equal(detail.evidence[0].date,day);assert.equal(detail.evidence[0].originalWeek,start);
   assert.equal(detail.boundPages[0].planned,false);
   if(row.text==="held") {
     assert.equal(row.delivery,"reviewed");assert.equal(row.stage,"made");
     assert.equal(detail.bindings[0].version,"b".repeat(64));
   } else assert.equal(row.delivery,"none");
 }
 assert.equal(active(data,"",later).matched,0);
 assert.equal(active(data,"",later).weeks[0].pending,0);
 assert.equal(active(data,"collection=overdue","2026-12-28T03:00:00Z").matched,0);
 assert.equal(active(data,"collection=candidates",later).matched,0);
 const withLive=buildLibrary([],{targets:[],asOf:later},{...workflow,publications:[published("held")]});
 assert.equal(active(withLive,"",later).rows[0].delivery,"published");
});
test("active library uses admitted assignments, never status, candidate plans, generic work or discovery signals",()=>{
 const jobs=[job("scheduled"),job("human",{source:"human"}),job("withdrawn",{loopWork:{withdrawn:true}}),
   job("deleted",{deletedAt:date}),job("missing",{keyword:" "}),job("unmapped",{pageUrl:null}),
   job("no-plan"),job("technical",{kind:"technical"}),job("optimization",{kind:"optimization"}),
   job("rewrite",{kind:"optimization",workClass:"content_refresh",status:"blocked"}),
   job("cross-site",{siteDomain:"other.ai"}),job("other-channel",{channel:"github"}),
   job("fr-blog",{country:"FR",language:"fr"}),job("jp-page",{country:"JP",language:"ja",kind:"landing",pageType:"landing",pageUrl:"https://flatkey.ai/ja/tools/test"}),
   job("pt-blog",{country:"BR",language:"pt-BR",pageUrl:"https://flatkey.ai/pt/blog/custo"}),
   job("draft-plan",{dueAt:"2026-12-25T01:00:00Z"}),job("unadmitted-extra",{source:"human",capacityClass:"authorized_hotspot_extra"})];
 const list=jobs.map(t=>t.id).filter(id=>!["no-plan","human","draft-plan","unadmitted-extra"].includes(id));
 const plans=[schedule("2026-12-18",list),schedule("2026-12-25",["draft-plan"],{status:"draft"})];
 const d=days(),rankUrl="https://flatkey.ai/pt/blog/custo";
 d[14].byProperty.rows.push(["usa","only search",3,50,4]);d[23].byProperty.rows.push(["usa","only search",9,140,4]);
 const data=buildLibrary(d,{...source,targets:[{...target,rankUrl,pageState:"published",publishedUrls:[rankUrl],
   taskIds:["scheduled"],plannedUrls:[rankUrl]}, {...target,keyword:"no evidence"}],plans},{tasks:jobs});
 const page=active(data);
 assert.deepEqual(page.rows.map(t=>t.text).sort(),["human","jp-page","pt-blog","rewrite","scheduled","unmapped"]);
 assert.deepEqual(page.stageCounts,{all:6,pending:6,made:0,discovered:0});
 assert.equal(page.hotCount,0);assert.equal(page.universe,6);assert.equal(page.scopeTotal,6);
 assert.equal(page.tree[0].rows.reduce((n,g)=>n+g.total,0),6);
 assert.deepEqual(active(data,"stage=pending&channel=refresh").rows.map(t=>t.text),["rewrite"]);
 assert.deepEqual(active(data,"entry="+page.rows.find(t=>t.text==="unmapped").id).detail.boundPages,[]);
 assert.equal(active(data,"planWeek=2026-12-25").matched,0);
 assert.equal(active(data,"q=only+search&exact=1").matched,0);
 assert.equal(view(data,"mode=research&q=only+search&exact=1").rows[0].stats.clicks,12);
 const row=page.rows.find(t=>t.text==="scheduled");
 assert.equal(row.plannedDate,"2026-12-18");assert.equal(row.plannedWeek,"2026-12-18");
 const detail=active(data,"entry="+row.id).detail;
 assert.equal(detail.evidence[0].planId,"plan-2026-12-18");
 assert.equal(detail.evidence[0].url,jobs[0].pageUrl);
 assert.equal(active(data,"planWeek=2026-12-25&entry="+row.id).detail,null);
});

test("active weeks use Beijing Friday boundaries and explicit plan ranges, no automatic carry or double counts",()=>{
 const tasks=[job("old",{dueAt:"2026-12-17T15:59:59Z"}),job("new"),job("done"),job("duplicate",{keyword:"new"}),
   job("thursday",{dueAt:"2026-12-24T15:59:59Z"}),job("next",{dueAt:"2026-12-24T16:00:00Z"}),job("next-draft",{dueAt:"2026-12-24T16:00:00Z"})];
 const plans=[schedule("2026-12-11",["old"]),schedule("2026-12-18",["new","duplicate","thursday","done","next-draft"]),
   schedule("2026-12-25",["next"]),schedule("2026-12-25",["next-draft"],{version:1,updatedAt:"2025-01-01T00:00:00Z"})];
 plans[2].updatedAt="2025-01-02T00:00:00Z";
 const data=buildLibrary([],{...source,plans},{tasks,publications:[published("done")]});
 const p=active(data);
 assert.equal(p.currentWeek,"2026-12-18");assert.equal(p.planWeek,p.currentWeek);
 assert.deepEqual(p.weeks.map(w=>[w.start,w.pending]),[["2026-12-11",1],["2026-12-18",2],["2026-12-25",1]]);
 assert.deepEqual(p.stageCounts,{all:3,pending:2,made:1,discovered:0});
 assert.deepEqual(active(data,"stage=pending").rows.map(t=>t.text).sort(),["new","thursday"]);
 assert.deepEqual(active(data,"stage=pending&planWeek=2026-12-25").rows.map(t=>t.text),["next"]);
 assert.equal(active(data,"stage=pending","2026-12-17T15:59:59Z").rows[0].text,"old");
 assert.equal(active(data,"stage=pending","2026-12-17T16:00:00Z").matched,2);
 assert.equal(active(data,"planWeek=2026-12-19").planWeek,"2026-12-18");
 assert.equal(active(data,"stage=made&planWeek=2026-12-11").rows[0].text,"done");
 assert.equal(active(data,"stage=made&planWeek=2026-12-25").rows[0].text,"done");
 assert.equal(active(data,"stage=pending&planWeek=2027-01-01").matched,0);
});

test("active completion needs a content receipt or explicit same-market page verified against inventory",()=>{
 const url="https://flatkey.ai/pt/blog/gpu";
 const mapped={...target,membership:"formal",keywordId:"known",pageState:"published",
   publishedUrls:[url],plannedUrls:[url],maintenancePublishedUrls:[url]};
 const targets=[mapped,{...mapped,keyword:"alias",maintenancePublishedUrls:[]},
   {...mapped,keyword:"unmapped",plannedUrls:[],rankUrl:url},{...mapped,keyword:"wrong",languageStatus:"mismatch"},
   {...mapped,keyword:"withdrawn",taskIds:["withdrawn"]}];
 const historicalImports=[{siteDomain:"flatkey.ai",publications:[{...published("archive"),sourceTaskId:"old",verificationState:"live_verified"}]}];
 const publications=[published("ready"),published("unverified",{status:"published"}),published("wrong-site",{pageUrl:"https://other.ai/path"}),
    published("future",{publishedAt:"2999-01-01T00:00:00Z"}),published("candidate",{keyword:null})];
 const data=buildLibrary([],{...source,targets},{tasks:[job("withdrawn",{loopWork:{withdrawn:true}})],publications,historicalImports});
 const page=active(data);
 assert.deepEqual(page.rows.map(t=>t.text).sort(),[name,"archive","ready"].sort());
 assert.equal(page.stageCounts.made,3);
 const item=page.rows.find(t=>t.text===name);
 assert.equal(active(data,"entry="+item.id).detail.evidence[0].basis,"inventory");
 assert.equal(active(data,"stage=made&country=BR&q="+encodeURIComponent(name)+"&exact=1").matched,1);
 assert.equal(active(data,"stage=pending").total,0);
});

test("status filters run before pagination, count terms once and never infer missing backlink data",()=>{
 const data=buildLibrary(days(),{...source,targets:Array.from({length:35},(_,i)=>({...target,keyword:name+i}))});
 const query=name+31;
 const placed={id:"a",name:"Example",country:"BR",keyword:query,status:"已回复",statusCode:"replied",statusGroup:"replied",reply:"human",contact:"PRIVATE"};
 const rows=[placed,{...placed,id:"b"},{...placed,id:"c",status:"退信",statusCode:"bounced",statusGroup:"exception"},
  {...placed,id:"d",country:"US"},{...placed,id:"e",keyword:query.toUpperCase()}];
 const read=(filters)=>libraryPage(data,new URLSearchParams(filters),new Date(),rows);
 const result=read({links:"replied"});
 assert.equal(result.total,1);
 assert.equal(result.linkCounts.replied,1);
 assert.equal(result.linkCounts.bounced,1);
 assert.equal(result.linkCounts.none,34);
 assert.equal(result.rows[0].text,query);
 assert.deepEqual(result.rows[0].links,[{label:"已回复",count:2},{label:"退信",count:1}]);
 assert.equal(read({links:"none"}).total,34);
 assert.equal(read({links:"any",group:"country"}).groups[0].total,1);
 const detail=read({entry:result.rows[0].id}).detail;
 assert.equal(detail.placements.length,3);
 assert(!JSON.stringify(detail).includes('PRIVATE'));
 assert.equal(view(data,"links=none").rows[0].links,null);
 assert.equal(view(data,"links=none").linksAvailable,false);
});

test("a planned blog never inherits same-word outreach to an existing model",()=>{
 const text="uncensored llm api",blog="https://flatkey.ai/blog/uncensored-llm-api",model="https://flatkey.ai/models/example";
 const task=job("assigned",{keyword:text,pageUrl:blog});
 const data=buildLibrary(days(),{...source,targets:[],plans:[schedule("2026-12-18",[task.id])]}, {tasks:[task]});
 const rows=[{id:"one",country:"US",keyword:text,name:"example",url:model,statusCode:"submitted",status:"已投稿"},
   {id:"two",country:"US",keyword:text,name:"verified elsewhere",url:model,statusGroup:"live",status:"已上线"}];
 const read=(params,links=rows)=>libraryPage(data,new URLSearchParams({mode:"active",planWeek:"2026-12-18",...params}),new Date(),links);
 const row=read({}).rows[0];
 assert.deepEqual(row.links,[]);assert.equal(row.otherLinks,2);
 const research=read({mode:"research",q:text,exact:"1"}).rows[0];
 assert.deepEqual(research.links,[]);assert.equal(research.otherLinks,2);
 assert.equal(read({links:"other"}).total,1);assert.equal(read({links:"none"}).total,1);
 assert.equal(read({links:"live"}).total,0);assert.equal(read({links:"any"}).total,0);
 const detail=read({entry:row.id}).detail;
 assert.equal(detail.boundPages[0].planned,true);
 assert.equal(detail.bindings[0].planned,true);
 assert.equal(detail.bindings[0].date,"2026-12-18");
 assert.deepEqual(detail.linkPages.map(g=>g.planned),[true,false]);
 assert.deepEqual(detail.linkPages.map(g=>[g.url,g.bound,g.total,g.live]),[[blog,true,0,0],[model,false,2,1]]);
 const extra=read({links:"submitted"},[...rows,{...rows[0],id:"three",url:blog}]);
 assert.deepEqual(extra.rows[0].links,[{label:"已投稿",count:1}]);
 assert.equal(extra.rows[0].otherLinks,2);
});

test("planned URLs, approved drafts, live pages and updates retain independent link status",()=>{
 const task=job("article"), query=task.keyword, other="https://flatkey.ai/blog/other";
 const src={...source,targets:[{...target,country:"US",keyword:query,pageState:"planned",plannedUrls:[task.pageUrl,other]}],
   plans:[schedule("2026-12-18",[task.id])]};
 const inspect=(t=task,publications=[],opt=src)=>{
  const data=buildLibrary(days(),opt,{tasks:[t],publications});
  return view(data,"entry="+data.terms[0].id).detail;
 };
 const plan=inspect();
 assert.equal(plan.related[0].planned,true);
 assert.equal(plan.boundPages[0].planned,true);
 assert.equal(inspect({...task,status:"approved"}).bindings[0].planned,true);
 assert.equal(inspect(task,[published(task.id,{publishedAt:"2999-01-01T00:00:00Z"})]).boundPages[0].planned,true);
 const otherDelivery=inspect(task,[published(task.id,{pageUrl:other})]);
 assert.equal(otherDelivery.boundPages.find(b=>b.url===other).planned,false);
 assert.equal(otherDelivery.boundPages.find(b=>b.url===task.pageUrl).planned,true);
 for(const info of [inspect({...task,kind:"optimization"}),inspect({...task,status:"published"}),inspect(task,[published(task.id)]),inspect(task,[published(task.id,{status:"published"})])]){
   assert.equal(info.boundPages[0].planned,false);
   assert.ok(info.bindings.every(b=>!b.planned));
 }
 const draft={query,country:"US",queryLanguage:"en",taskId:task.id,language:"en",url:task.pageUrl,version:"v2",need:"draft",state:"held",reviewDigest:"a".repeat(64),observedAt:date};
 const onlyDraft=buildLibrary([],{targets:[],drafts:[draft]});
 const detail=view(onlyDraft,"entry="+onlyDraft.terms[0].id).detail;
 assert.equal(detail.delivery,"reviewed");
 assert.equal(detail.boundPages[0].planned,true);
 assert.equal(detail.bindings[0].planned,true);
});

test("production and research directories stay separate from six-site monitoring",()=>{
 const {libraryDirectory,restrictLibraryScope}=require("../src/lib/keyword-library-sites.ts");
 for(const collection of [null,"assigned","candidates","overdue","history"]){
  assert.deepEqual(libraryDirectory(collection),["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]);
 }
 for(const collection of ["global","observed"])assert.equal(libraryDirectory(collection).length,6);
 for(const site of ["mochichatbot.com","jev-llm.com"]){
  const p=new URLSearchParams("collection=candidates&stage=pending&planWeek=2026-12-25&channel=blog");
  restrictLibraryScope(p,site);
  assert.equal(p.toString(),"collection=global");
  const q=new URLSearchParams("mode=research&exact=1&q=+Raw+");
  restrictLibraryScope(q,site);
  assert.equal(q.toString(),"mode=research&exact=1&q=+Raw+");
 }
});

test("site directory validates exact ownership, preserves legacy Flatkey IDs and never borrows sibling records",()=>{
 const {librarySites,librarySite}=require("../src/lib/keyword-library-sites.ts");
 assert.deepEqual(Object.values(librarySites),["Flatkey","RackRate","ModelFit","RougeCue","Mochain","JEV"]);
 assert.equal(librarySite(null),"flatkey.ai");
 for(const site of ["other.example","__proto__","", "rackrate.org.example.com"])assert.equal(librarySite(site),null);
 const targets=Object.keys(librarySites).map(site=>({...target,site,wordLanguage:site==="flatkey.ai"?"pt-BR":null,
   topicName:site,plannedUrls:["https://"+site+"/item","https://outside.example/a"]}));
 const d=days();d[4].byProperty.rows.push(["bra",name,5,55,5],["usa","Flatkey only",1,1,1]);
 const legacy=buildLibrary(d,source).terms[0].id;
 const ids=new Set();
 for(const site of Object.keys(librarySites)){
   const data=buildLibrary(d,{site,targets,asOf:date,signals:[{country:"BR",query:name,queryLanguage:"pt-BR"}]});
   const t=data.terms[0];ids.add(t.id);
   assert.equal(t.topic,site);assert.equal(t.text,name);
   assert.deepEqual([...t.source.planned],["https://"+site+"/item"]);
   if(site==="flatkey.ai"){assert.equal(t.id,legacy);assert.equal(t.language,"pt-BR");continue;}
   assert.equal(t.language,"");assert.equal(t.stats,null);assert.equal(data.terms.length,1);
   assert.equal(libraryPage(data,new URLSearchParams("entry="+legacy),new Date(),[]).detail,null);
   assert.equal(libraryPage(data,new URLSearchParams(),new Date(),[]).linksAvailable,false);
 }
 assert.equal(ids.size,6);
});

test("cluster projection preserves original market, task and evidence without resurrecting withdrawals or counting speculative pages",()=>{
 const site="rackrate.org",pageUrl="https://rackrate.org/compare/h200",keyword="  H200  preço? ";
 const results=Array.from({length:10},(_,i)=>"https://serp.example/"+i);
 const researchReview={reviewedAt:date,keyword,country:"BR",language:"pt-BR",serpResults:results,
    openedResults:[...results.slice(0,4),results[2],results[6]],duplicateTaskIds:["original"]};
 const row=job("satellite",{siteDomain:site,status:"drafting",keyword,pageUrl,country:"BR",language:"pt-BR",
   research:{volume:0,kd:17,intent:"compare",observedAt:date},researchReview});
 const removed={...row,id:"removed",keyword:"withdrawn"};
 const foreign={...row,id:"foreign",keyword:"wrong URL",pageUrl:"https://modelfit.cc/compare/h200"};
 const plans=[schedule("2026-12-18",[row.id,removed.id,foreign.id])];
 const data=buildLibrary([],{...source,site,plans,projection:{tasks:[row,removed,foreign],publications:[]}},
    {tasks:[{...removed,deletedAt:date},job("flatkey-only")]});
 const current=active(data,"stage=pending&filter=working");
 assert.equal(current.matched,1);assert.equal(current.rows[0].text,keyword);
 assert.equal(current.rows[0].language,"");assert.equal(current.rows[0].country,"BR");
 const detail=active(data,"entry="+current.rows[0].id).detail;
 assert.deepEqual(detail.taskIds,[row.id]); assert.equal(detail.boundPages[0].planned,true);
 assert.equal(detail.evidence[0].planId,plans[0].id);
 assert.deepEqual(detail.bindings[0].research,{volume:0,difficulty:17,observedAt:date});
 assert.equal(detail.bindings[0].need,"compare");assert.equal(detail.bindings[0].taskLink,false);
 assert.deepEqual(detail.bindings[0].review,{reviewedAt:date,topTen:10,openedFirstFive:4,duplicateCount:1});
 assert.equal(active(data,"stage=made").matched,0);
 assert.equal(active(data,"collection=history&q=withdrawn").matched,0);
 const real=buildLibrary([],{...source,site,plans,projection:{tasks:[row],publications:[]}},
    {tasks:[{...row,wordLanguage:"pt",researchReview:{...researchReview,keyword:keyword.trim()}}]});
 const original=active(real,"entry="+current.rows[0].id).detail;
 assert.equal(original.language,"pt");assert.equal(original.bindings[0].taskLink,true);
 assert.equal(original.bindings[0].review,undefined);
});

test("cluster heat requires seven complete country days per week and one bound exact owned page",()=>{
 const site="rackrate.org",keyword="H200 price",url="https://rackrate.org/gpus/h200";
 const values=days().map(({date},i)=>({kind:"gsc-page-queries",date,observedAt:date,complete:true,country:"US",
   property:"https://rackrate.org/",rows:[
    {url,query:keyword,clicks:0,impressions:i>=21?10:4,position:7},
    {url:"https://modelfit.cc/else",query:"foreign",clicks:10,impressions:40,position:1},
    {url:"https://rackrate.org/else",query:keyword,clicks:10,impressions:40,position:1},
   ]}));
 const info={...target,site,keyword,country:"US",topicName:"H200",wordLanguage:"en",plannedUrls:[url]};
 const data=buildLibrary([],{targets:[info],site,asOf:date,pageDays:[...values,
   {...values[0],country:null},{...values[0],property:"https://modelfit.cc/",date:"2026-11-01"}]});
 const hot=view(data,"country=US&category=GPU&topic=H200&filter=heat");
 assert.equal(hot.matched,1);assert.equal(hot.rows[0].stats.impressions,154);
 assert.equal(hot.rows[0].shown,2);assert.equal(hot.hotCount,1);assert.equal(data.terms.length,1);
 assert.deepEqual(hot.tree.map(g=>[g.field,g.rows[0].hot]),[["country",1],["category",1],["topic",1],["intent",1]]);
 const missed=buildLibrary([],{targets:[info],site,asOf:date,pageDays:[...values.slice(0,26),values[27],
   {...values[26],country:"ES"},{...values[26],complete:false}]});
 assert.equal(view(missed,"country=US").rows[0].stats,null);assert.equal(view(missed,"filter=heat").matched,0);
 const ambiguous=buildLibrary([],{targets:[{...info,plannedUrls:[url,"https://rackrate.org/else"]}],site,asOf:date,pageDays:values});
 assert.equal(view(ambiguous).rows[0].stats,null);assert.equal(view(ambiguous).hotCount,0);
});

test("overdue original plans, research candidates, current progress, delivered and historical terms keep separate filters",()=>{
 const tasks=[job("old",{dueAt:"2026-12-16T00:00:00Z"}),job("next",{dueAt:"2026-12-25T02:00:00Z"}),
   job("now",{status:"review_pending"}),job("stalled",{status:"blocked"}),job("done")];
 const plans=[schedule("2026-12-11",["old"]),schedule("2026-12-18",["now","stalled","done"]),schedule("2026-12-25",["next"])];
 const d=days();d[0].byProperty.rows.push(["usa","observation",1,10,2]);
 const data=buildLibrary(d,{...source,plans},{tasks,publications:[published("done")]});
 assert.equal(active(data,"collection=candidates").rows[0].text,name);
 assert.equal(active(data,"collection=overdue").rows[0].text,"old");
 assert.equal(active(data,"collection=overdue").rows[0].plannedWeek,"2026-12-11");
 assert.equal(active(data,"collection=history&q=observation").matched,1);
 assert.deepEqual(active(data,"stage=pending&filter=review").rows.map(r=>r.text).sort(),["now","stalled"]);
 assert.equal(active(data,"stage=pending&filter=blocked").rows[0].text,"stalled");
 assert.equal(active(data,"stage=made").rows[0].text,"done");
 assert.equal(active(data,"planWeek=2026-12-25&stage=pending").rows[0].text,"next");
 assert.equal(active(data,"q=old").matched,0);assert.equal(active(data,"q=observation").matched,0);
});

test("research priority links complete recent market/topic/intent evidence without assigning or copying another term's metrics",()=>{
 const d=days();d[14].byProperty.rows.push(["usa","H200 price",6,40,5]);d[23].byProperty.rows.push(["usa","H200 price",14,100,4]);
 const candidate={...target,country:"US",keyword:"H200 cost per hour",wordLanguage:"en",topicName:"H200"};
 const inputs={...source,targets:[candidate,{...candidate,country:"ES"},{...candidate,keyword:"H200 vs H100"},
  {...candidate,keyword:"H100 price",topicName:"H100"}]};
 const now="2026-09-29T10:00:00Z";
 const data=buildLibrary(d,inputs);
 const filter="collection=candidates&filter=priority";
 const priority=active(data,filter,now);
 assert.equal(priority.matched,1);assert.equal(priority.rows[0].text,candidate.keyword);
 assert.equal(priority.rows[0].priority.text,"H200 price");assert.equal(priority.rows[0].stats,null);
 assert.equal(priority.rows[0].priority.after.clicks,14);
 assert.equal(view(data,"mode=research&q=H200+price&exact=1&entry="+priority.rows[0].priority.id).detail.stats.clicks,20);
 assert.equal(active(data,"",now).matched,0);assert.equal(active(data,filter).matched,0);
 assert.equal(active(buildLibrary(d.slice(1),inputs),filter,now).matched,0);
 assert.equal(view(data).counts.priority,0);
});

test("warm keyword reads reuse only the current backlink revision and recover from missing or invalid ledgers",async()=>{
 let row={version:1,payload:{items:[{id:"original"}]}};
 const versions=[];
 const {keywordLibraryBacklinks}=withMocks("src/lib/services/backlinks.ts",{
   "server-only":{},
   "@/lib/prisma":{prisma:{
     seoWorkflowRecord:{findUnique:async()=>row},
     $queryRaw:async(_sql,version,key)=>{
       assert.equal(key,"backlink_book:flatkey.ai");
       versions.push(version);
       return row?[{version:row.version,payload:row.version===version?null:row.payload}]:[];
     },
   }},
   "@/lib/backlinks":{readBacklinkBook:value=>value??{items:[]}},
   "@/lib/seo-workflow-state":{WorkflowError:Error},
   "@/lib/backlink-scope":{},"@/lib/backlink-types":{},"@/lib/seo-date-range":{},"@/lib/seo-workflow":{},
   "./backlink-evidence":{},"./cold-library":{},"./cold-valuation":{},"./cold-site-receipts":{},"./backlink-targets":{},
 });
 const original=await keywordLibraryBacklinks(false);
 assert.equal(await keywordLibraryBacklinks(false),original);
 row={version:2,payload:{items:[{id:"changed"}]}};
 assert.deepEqual(await keywordLibraryBacklinks(false),row.payload);
 row={version:3,payload:null};
 await assert.rejects(keywordLibraryBacklinks(false));
 row=null;
 assert.deepEqual(await keywordLibraryBacklinks(false),{items:[]});
 assert.deepEqual(versions,[1,1,2,2]);
});

test("site selection rejects unsupported or ambiguous parameters before loading data or Flatkey backlinks",async()=>{
 const calls=[];
 class WorkflowError extends Error{constructor(code,msg,status){super(msg);this.status=status;}}
 const {GET}=withMocks("src/app/api/seo/keyword-library/route.ts",{
  "../../../../lib/prisma":{},
  "@/lib/seo-workflow-http":{authorizeWorkflow:async()=>({actor:"human",localPreview:true}),
   workflowErrorResponse:e=>new Response(null,{status:e.status}),workflowHeaders:{}},
  "@/lib/seo-workflow-state":{WorkflowError},
  "@/lib/services/keyword-library":{loadKeywordLibrary:async(local,site)=>{calls.push(site);return buildLibrary([],{...source,site});}},
  "@/lib/services/backlinks":{keywordLibraryBacklinks:async()=>{calls.push("links");return {items:[]};}},
  "@/lib/work-directory":{backlinkDirectory:()=>({rows:[]})},"@/lib/keyword-library-view":{libraryPage}
 });
 const get=params=>GET(new Request("https://example.org/api/seo/keyword-library?mode=active&"+params));
 for(const value of ["site=","site=mochichatbot.com.invalid","site=rackrate.org&site=flatkey.ai"])assert.equal((await get(value)).status,400);
 assert.deepEqual(calls,[]);
 const page=await (await get("site=modelfit.cc&links=any")).json();
 assert.equal(page.site,"modelfit.cc");assert.equal(page.linksAvailable,false);assert.deepEqual(calls,["modelfit.cc"]);
 await get("");assert.deepEqual(calls,["modelfit.cc","flatkey.ai","links"]);
});

test("competitor deep links match the verbatim site, market and phrase without mutating a cached plan or inferred language",()=>{
 const {withExactResearch}=require("../src/lib/keyword-library.ts");
 const site="rackrate.org",query="  Preço GPU +  ",country="BR",url="https://rackrate.org/pricing";
 const item={id:"original-id",country,query,queryLanguage:"pt-BR",pageUrl:url+"?private=1",relatedPages:[
     url+"/providers?private=2","https://flatkey.ai/else"],volume:0,difficulty:0,
     metricDate:"2026-11-27 03:59:55",organic10:[{rank:1,url:"https://external.example/"}],analysis5:0,reviewedAt:date};
 const panel={kind:"competitors",releaseAllowed:false,status:"partial",research:[
   {siteDomain:"flatkey.ai",items:[{...item,id:"wrong-site"}]},
   {siteDomain:site,items:[item,{...item,query:query.trim(),id:"normalized"},
     {...item,id:"cross-site",pageUrl:"https://modelfit.cc/a"},
     {...item,country:"ES",id:"other-market",queryLanguage:null,volume:null,difficulty:null}]}]};
 const data=buildLibrary([],{...source,site});
 const enriched=withExactResearch(data,panel,query,country);
 assert.equal(enriched.terms.length,1);assert.equal(data.terms.length,0);
 assert.equal(active(enriched).matched,0);assert.equal(active(enriched,"collection=candidates").matched,0);
 const exact=new URLSearchParams({mode:"research",site,scope:"all",country,q:query,exact:"1",entry:enriched.terms[0].id});
 const detail=libraryPage(enriched,exact).detail;
 assert.equal(detail.text,query);assert.equal(detail.language,"pt-BR");assert.equal(detail.research.length,1);
 assert.equal(detail.research[0].id,item.id);assert.equal(detail.research[0].metricDate,item.metricDate);
 assert.equal(detail.research[0].volume,0);assert.equal(detail.research[0].difficulty,0);
 assert.equal(detail.research[0].page.url,url);assert.equal(detail.research[0].related.length,1);
 assert.equal(detail.research[0].related[0].url,url+"/providers");assert.equal(detail.boundPages.length,0);
 assert.doesNotMatch(JSON.stringify(detail),/private=|cross-site|normalized|wrong-site|other-market/);
 const other=withExactResearch(data,panel,query,"ES");
 assert.equal(other.terms[0].language,"");assert.equal(other.terms[0].research[0].volume,null);
 for (const value of [{...panel,releaseAllowed:true},{...panel,status:"failed"},{...panel,research:[]}])
   assert.equal(withExactResearch(data,value,query,country),data);
 const scheduled=buildLibrary([],{site,asOf:date,targets:[],plans:[schedule("2026-12-18",["binding"])]},
   {tasks:[job("binding",{keyword:query,pageUrl:url,country,language:"pt-BR",wordLanguage:"es",siteDomain:site})]});
 const checked=withExactResearch(scheduled,panel,query,country);
 assert.equal(checked.terms[0].conflict,true);assert.equal(checked.terms[0].language,"");
 assert.equal(scheduled.terms[0].language,"es");assert.deepEqual([...scheduled.terms[0].source.languages],["es"]);
 assert.equal(checked.terms[0].id,scheduled.terms[0].id);
 assert.deepEqual(active(checked).stageCounts,active(scheduled).stageCounts);
});

test("competitor panel is read exclusively on exact research links, after authorization",async()=>{
 const reads=[],site="modelfit.cc";
 let actor="collector";
 class WorkflowError extends Error{constructor(code,msg,status){super(msg);this.status=status;}}
 const {GET}=withMocks("src/app/api/seo/keyword-library/route.ts",{
   "../../../../lib/prisma":{},
   "@/lib/seo-workflow-http":{authorizeWorkflow:async()=>({actor,localPreview:true}),
     workflowErrorResponse:e=>new Response(null,{status:e.status}),workflowHeaders:{}},
   "@/lib/seo-workflow-state":{WorkflowError},
   "@/lib/services/keyword-library":{loadKeywordLibrary:async()=>buildLibrary([],{...source,site})},
   "@/lib/services/backlinks":{},"@/lib/work-directory":{},"@/lib/keyword-library-view":{libraryPage},
   "../../../../lib/services/platform-panels":{loadPanel:async(kind,local)=>{
     reads.push([kind,local]);
     return {kind,status:"complete",releaseAllowed:false,research:[{siteDomain:site,items:[
       {id:"original",country:"US",query:"H200 pricing",queryLanguage:"en"}]}]};
   }}
 });
 const get=mode=>GET(new Request("https://example.org/api/seo/keyword-library?site="+site+"&country=US&q=H200+pricing&"+mode));
 assert.equal((await get("mode=research&exact=1")).status,403);
 actor="human";
 for(const mode of ["mode=active&exact=1","mode=research","mode=research&exact=1&collection=candidates"])
   assert.equal((await (await get(mode)).json()).total,0);
 assert.deepEqual(reads,[]);
 const result=await (await get("mode=research&exact=1")).json();
 assert.deepEqual(reads,[["competitors",true]]);
 assert.equal(result.rows[0].text,"H200 pricing");assert.equal(result.rows[0].researchCount,1);
});

test("per-site service caches keep concurrent reads, scoped GSC keys and non-goal memberships isolated",async()=>{
 const workspaces=[],members=[],storage=[];
 const {loadKeywordLibrary}=withMocks("src/lib/services/keyword-library.ts",{
   "server-only":{},"../prisma":{prisma:{
     seoAnalyticsDay:{findMany:async({where})=>{
       const kind=where.kind.in.find(key=>key.includes(":US:"));
       const site=kind.split(":").at(-1);
       storage.push(site);
       const date=where.date.lte;
       const payload={date,kind:"gsc-page-queries",property:site==="rougecue.org"?"sc-domain:"+site:"https://"+site+"/",
         country:"US",source:"google-api",complete:true,observedAt:"2026-12-21T10:00:00.000Z",
         rows:[{url:"https://"+site+"/blog/article",query:"own "+site,clicks:0,impressions:7,position:3}]};
       return [{kind,date,payload},{kind,date,payload:{...payload,country:"ES"}},{kind,date,payload:{}}];
     }},
     seoWorkflowRecord:{findMany:async()=>[]},
     siteKeyword:{findMany:async({where})=>{
       members.push(where.siteDomain);
       return [{keywordId:"r",keyword:{text:"private research"},topicId:null,topic:null,targetUrls:[]}];
     }},
   }},
   "../growth-keyword-catalog":{},"./keyword-history":{},
   "./growth-workspace":{loadGrowthDashboardWorkspace:async(local,now,site)=>{
     workspaces.push(site);return {targets:[{...target,site,keyword:"target "+site}],opportunities:[],generatedAt:date};
   }},
   "./growth-hotspots":{},"./seo-workflow":{loadWorkflowSnapshot:async()=>({tasks:[],publications:[]}),readKeywordWorkflowRows:async()=>[]}
 });
 const [rack,model,rouge,repeat]=await Promise.all(["rackrate.org","modelfit.cc","rougecue.org","rackrate.org"]
   .map(site=>loadKeywordLibrary(false,site)));
 assert.equal(rack,repeat);
 assert.deepEqual(workspaces.sort(),["modelfit.cc","rackrate.org"]);assert.deepEqual(members,["rougecue.org"]);
 assert.deepEqual(storage.sort(),["modelfit.cc","rackrate.org","rougecue.org"]);
 for(const data of [rack,model,rouge]){
   assert.equal(data.terms.length,2);
   assert.equal(data.terms.filter(t=>t.text==="own "+data.site&&t.country==="US").length,1);
   assert.ok(data.warnings.includes("有日期未通过 GSC 校验"));
   assert.equal(active(data).matched,0);
 }
 assert.equal(rouge.terms[0].language,"");assert.equal(rouge.terms[0].country,"?");
});

test("inline details match direct links and include only visible, sanitized, size-bounded records",()=>{
 const d=days();
 for(let i=0;i<40;i++)d[6].byProperty.rows.push(["usa","api "+i,0,i+1,15]);
 d[6].byPage.rows.push(["usa","https://flatkey.ai/blog/foo?secret=hidden","api 1",0,2,15]);
 const data=buildLibrary(d,source),q="country=US&page=2";
 const page=view(data,q+"&details=page");
 assert.deepEqual(Object.keys(page.details),page.rows.map(r=>r.id));
 assert.ok(page.rows.length===15);
 for(const r of page.rows)assert.deepEqual(page.details[r.id],view(data,q+"&entry="+r.id).detail);
 assert.doesNotMatch(JSON.stringify(page.details),/secret=hidden/);
 assert.deepEqual(view(data,q).details,{});
 assert.deepEqual(view(data,"group=country&details=page").details,{});
 assert.ok(Buffer.byteLength(JSON.stringify(page.details))<256*1024);
});


test("growth source queries retain original review links without creating membership or assignments",()=>{
 const url="https://flatkey.ai/blog/deepseek-api-access";
 const review={id:"seo-improve-growth-existing",siteDomain:"flatkey.ai",country:"US",keyword:null,
  pageUrl:url,status:"researching",loopWork:{group:"growth",signals:[
   {title:"deepseek api key · US",kind:"展示增长",day:"2027-01-01",note:"",next:"Verify intent"},
   {title:"wrong market · ES",kind:"展示增长",day:"2027-01-01",note:"",next:"Do not bind"}]}};
 const data=buildLibrary([],{targets:[],asOf:date},{tasks:[review],publications:[],plans:[]});
 assert.equal(data.terms.length,1);
 const term=data.terms[0];assert.equal(term.text,"deepseek api key");assert.equal(term.country,"US");
 assert.equal(term.language,"");assert.equal(term.source.catalog,false);
 assert.equal(term.source.evidence.length,0);assert.equal(term.source.planned.size,0);
 assert.equal(term.source.bindings.size,1);
 assert.equal([...term.source.bindings.values()][0].taskId,review.id);
 assert.equal([...term.source.bindings.values()][0].followup,true);
 const withdrawn=buildLibrary([],{targets:[],asOf:date},{tasks:[{...review,loopWork:{...review.loopWork,withdrawn:true}}],publications:[],plans:[]});
 assert.equal(withdrawn.terms.length,0);
 const delivered=buildLibrary([],{targets:[{...target,keyword:"deepseek api key",country:"US",language:"en",wordLanguage:"en",publishedUrls:[url],plannedUrls:[url],maintenancePublishedUrls:[url],membership:"formal",keywordId:"original-keyword",pageState:"published"}],asOf:date},
  {tasks:[review],publications:[],plans:[]});
 const termView=view(delivered,"mode=active&scope=all");
 assert.equal(termView.rows.length,1);
 const detail=view(delivered,"mode=active&scope=all&entry="+termView.rows[0].id).detail;
 assert(detail.bindings.some(b=>b.followup&&b.taskId===review.id));
 assert.equal(termView.rows[0].stage,"made");

});
