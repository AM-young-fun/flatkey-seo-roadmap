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
  "@/lib/seo-workflow-http":{authorizeWorkflow:async()=>({actor,localPreview:true}),workflowErrorResponse:e=>new Response(null,{status:e.status}),
    workflowHeaders:{"Cache-Control":"private, no-store"}},
  "@/lib/seo-workflow-state":{WorkflowError},
  "@/lib/services/keyword-library":{loadKeywordLibrary:async()=>{reads++;return buildLibrary(days(),source);}},
  "@/lib/keyword-library-view":{libraryPage}
 });
 const url="https://example.org/api/seo/keyword-library";
 assert.equal((await GET(new Request(url,{headers:{Authorization:"Bearer test"}}))).status,403);
 actor="collector";assert.equal((await GET(new Request(url))).status,403);
 actor="human";assert.equal((await GET(new Request(url+"?entry=x"))).status,400);assert.equal(reads,0);
 const response=await GET(new Request(url));assert.equal(response.headers.get("cache-control"),"private, no-store");
 assert.equal(response.status,200);assert.equal(reads,1);assert.equal((await response.json()).total,1);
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
