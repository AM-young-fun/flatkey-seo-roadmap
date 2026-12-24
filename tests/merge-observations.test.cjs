"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
require("./register-ui-modules.cjs");require.extensions[".css"]=m=>{m.exports={};};
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {mergeWindows,taskMergeRows}=require("../src/lib/merge-observations.ts");
const {MergeComparison}=require("../src/components/MergeComparison.tsx");
const {Retirements}=require("../src/components/PlatformKnowledgePage.tsx");
const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const stamp="2026-11-26T03:32:00.000Z",now=Date.parse(stamp);
const signal={id:"a".repeat(22),reportId:"seo-loop-20261117",note:"Original note",decision:"observe"};
const content={id:"seo-original",siteDomain:"flatkey.ai",keyword:"cost question",country:"US",language:"en",version:5,pageUrl:"https://flatkey.ai/blog/old"};
const growth={...content,id:"seo-improve-growth-example",pageUrl:"https://flatkey.ai/blog/kept",keyword:null,loopWork:{group:"growth",signals:[signal]}};
function fixture(){
 const item={old:"/blog/old",target:"/blog/kept",language:"en",version:hash("version")+"@"+"4".repeat(40),
   days:7,start:"2026-11-18",end:"2026-11-24",beforeStart:"2026-11-10",beforeEnd:"2026-11-16",observedAt:stamp,
   sourceInspectedAt:stamp,targetInspectedAt:stamp,oldIndex:"canonical-review",targetIndex:"indexed",
   receipt:hash("proof"),links:[{id:content.id,side:"source",version:5,signalId:null,reportId:null},
    {id:growth.id,side:"target",version:5,signalId:signal.id,reportId:signal.reportId}],
   clickDelta:-1,flags:["clicks_declined","term_not_disclosed"],routeIssue:null,
   metrics:[{country:null,query:null,oldBefore:[3,9,2],oldAfter:[0,4,7],targetBefore:[4,8,3],targetAfter:[6,10,1.5]},
    {country:"US",query:"cost question",oldBefore:null,oldAfter:null,targetBefore:[1,3,3],targetAfter:[1,4,4]}]};
 const summary={expected:3,counts:{read:1,pending:0,notDue:2,checkTraffic:1},indexHash:hash(1),status:"partial",checkedAt:stamp,
  releaseAllowed:false,rollbackAllowed:false,details:[item]};
 const panel={kind:"retirements",releaseAllowed:false,version:"lifecycle-v3",status:"partial",checkedAt:stamp,sourceDay:"2026-11-26",
   rows:[{kind:"blog",path:item.old,target:item.target,language:item.language,status:"redirect",recommendation:"301"}],mergeObservations:summary};
 return {panel,summary,item};
}
const parse=p=>parsePlatformPanel(p,"retirements",now);
test("a checked comparison remains distinct from missing and historical summary-only data",()=>{
 const {panel,item}=fixture();
 assert.equal(parse(panel),panel);assert.deepEqual(mergeWindows(panel),[item]);
 delete panel.mergeObservations.details;
 assert.equal(parse(panel),panel);assert.deepEqual(mergeWindows(panel),[]);
});
test("a row from another route, language, version, partial date, unproved delta, or private key is rejected",()=>{
 for(const update of [
  ({panel})=>panel.rows[0].language="es",({panel})=>panel.rows[0].target="/blog/other",({panel})=>panel.rows[0].status="eligible",
  ({summary})=>summary.counts.checkTraffic=0,({summary})=>summary.counts.read++,({summary})=>summary.status="read",
  ({item})=>item.old="/es/blog/old",({item})=>item.target="https://example.com",({item})=>item.version="new",
  ({item})=>item.beforeStart=item.end,({item})=>item.end=item.start,({item})=>item.days=14,({item})=>item.clickDelta=0,
  ({item})=>item.beforeStart="9999-12-30",({item})=>item.start="0000-01-01",({item})=>item.start="2026-02-30",
  ({item})=>item.observedAt="0000-06-06T19:33:20Z",({panel})=>panel.mergeObservations=[panel.mergeObservations],
  ({item})=>item.metrics.pop(),({item})=>item.links.push({...item.links[1],id:"seo-improve-growth-other"}),
  ({item})=>item.observedAt="2026-11-26T02:59:59.000Z",({item})=>item.targetInspectedAt="2026-11-25T03:00:00.000Z",
  ({item})=>item.sourceInspectedAt="2026-11-26T03:40:00.000Z",({item})=>item.targetIndex="review",({item})=>item.flags=[],
  ({item})=>item.metrics[1].query="a@example.com",({item})=>item.metrics[0].oldBefore=null,({item})=>item.metrics[1].oldAfter=[0,0,0],
  ({item})=>item.metrics[1].targetBefore=[5,4,3],({item})=>item.metrics.push(item.metrics[1]),
  ({item})=>item.raw="raw",({item})=>item.links[0].id="cms-abc",({item})=>item.links[1].signalId=null,
  ({item})=>item.links[1].note="draft",({item})=>item.links.push(item.links[1]),({item})=>item.links[1].reportId="another",
  ({item})=>item.metrics[0].query="unknown",({item})=>item.receipt="file.json",({item})=>item.routeIssue="rollback",
 ]){
  const data=fixture();update(data);assert.equal(parse(data.panel),null,update.toString());
 }
});
test("an undisclosed old page leaves net clicks unknown, while a reported zero remains numeric",()=>{
 const {panel,item}=fixture();
 item.metrics[0].oldBefore=null;item.clickDelta=null;item.flags[0]="page_not_disclosed";
 assert.equal(parse(panel),panel);
 const html=renderToStaticMarkup(createElement(MergeComparison,{item}));
 assert.match(html,/两页合计点击变化 —/);assert.match(html,/>0<\/span>/);
 assert.match(html,/部分页面数据未披露/);assert.match(html,/US · cost question/);
 assert.match(html,/\/work\/seo-original/);assert.match(html,/\/work\/seo-improve-growth-example/);
 assert.doesNotMatch(html,/Original note|cms-/);
});
test("term and original signal links are read-only and require the same task source and version",async()=>{
 const {panel,item}=fixture();
 const history=()=>assert.fail("unexpected history");
 for(const t of [growth,content]){
  const data=await taskMergeRows(t,mergeWindows(panel),history);
  assert.equal(data.length,1);assert.equal(data[0].historical,false);
  for(const patch of [{deletedAt:stamp},{version:4},{language:"pt"},{siteDomain:"other.test"},{id:"cms-x"},{pageUrl:content.pageUrl+"/other"}]){
   assert.deepEqual(await taskMergeRows({...t,...patch},[item],history),[]);
  }
 }
 assert.deepEqual(await taskMergeRows({...content,keyword:"different"},[item],history),[]);
 assert.deepEqual(await taskMergeRows({...growth,loopWork:{...growth.loopWork,withdrawn:true}},[item],history),[]);
});
test("a superseded signal appears only beside its exact historical origin, with no write or link to the newer signal",async()=>{
 const {item}=fixture();
 const task=structuredClone(growth);task.version=8;
 task.loopWork.signals[0]={...signal,note:"Latest note",reportId:"seo-loop-20261125"};
 const before=structuredClone(task);
 const data=await taskMergeRows(task,[item],async()=>[growth,task]);
 assert.equal(data.length,1);assert.equal(data[0].historical,true);assert.equal(data[0].version,5);
 assert.deepEqual(task,before);
 const html=renderToStaticMarkup(createElement(MergeComparison,{item,task:data[0]}));
 assert.match(html,/历史信号 · 第 5 版/);assert.doesNotMatch(html,/Latest note|Original note|\/work\//);
 for(const wrong of [[],[task],[growth,growth],[{...growth,version:4}],[{...growth,pageUrl:content.pageUrl}]]){
  assert.deepEqual(await taskMergeRows(task,[item],async()=>wrong),[]);
 }
});
test("301 comparisons are visible only on the matching 301 tab",()=>{
 const {panel}=fixture();
 const show=initialTab=>renderToStaticMarkup(createElement(Retirements,{data:panel,initialTab}));
 assert.match(show("301"),/查看合并前后对比/);
 assert.doesNotMatch(show("410"),/查看合并前后对比|cost question/);
 assert.doesNotMatch(show("model"),/查看合并前后对比|cost question/);
 delete panel.mergeObservations.details;
 assert.doesNotMatch(show("301"),/查看合并前后对比/);
});
test("a later interval must retain the same release, query identities, source links and latest redirect state",()=>{
 const {item,summary,panel}=fixture(),stamp2="2026-12-03T03:32:00.000Z";
 const second={...structuredClone(item),receipt:hash(2),days:14,beforeStart:"2026-11-03",end:"2026-12-01",
   sourceInspectedAt:stamp2,targetInspectedAt:stamp2,observedAt:stamp2};
 panel.checkedAt=summary.checkedAt=stamp2;
 summary.details.push(second);summary.counts.read=2;summary.counts.checkTraffic=2;summary.counts.notDue=1;
 const check=()=>parsePlatformPanel(panel,"retirements",Date.parse(stamp2));
 assert.equal(check(),panel);
 for(const change of [
  v=>v.version="e".repeat(64)+"@"+"a".repeat(40),v=>v.links[0].version++,
  v=>v.links[1].signalId="d".repeat(22),v=>v.links[0].side="target",
  v=>v.metrics[1].country="ES",v=>v.metrics[1].query="other",v=>v.routeIssue="version_changed",
  v=>v.receipt=item.receipt,v=>Object.assign(v,{...item,receipt:hash(3)})]){
  summary.details[1]=structuredClone(second);change(summary.details[1]);assert.equal(check(),null,change.toString());
 }
});
test("display storage rejects removed or rewritten sealed windows while accepting live route warnings",async()=>{
 const {randomUUID}=require("node:crypto"),{gzipSync}=require("node:zlib");
 const {changeSnapshot,snapshotReceipt}=require("../src/lib/services/platform-store.ts");
 const {seoToday}=require("../src/lib/seo-date-range.ts");
 const records=new Map(),displaySnapshot={
  findUnique:async({where})=>records.get(where.key)||null,
  upsert:async({create})=>{if(!records.has(create.key))records.set(create.key,create);},
  create:async({data})=>{assert.ok(!records.has(data.key));records.set(data.key,data);},
  updateMany:async({where,data})=>{
   if(records.get(where.key)?.revision!==where.revision)return {count:0};
   records.set(where.key,{key:where.key,...data});return {count:1};
  }
 };
 const db={displaySnapshot,$transaction:f=>f({displaySnapshot})};
 function command(expected,edit=()=>{}){
  const generatedAt=new Date().toISOString(),day=seoToday();
  const {panel,item}=fixture();
  const panels={},manifest={version:"platform-v3",day,generatedAt,failures:[],panels:{},releaseAllowed:false};
  edit(panel,item);
  for(const kind of ["competitors","knowledge","retirements"]){
   const meta={version:"lifecycle-v3",checkedAt:generatedAt,sourceDay:day,status:"partial"};
   const payload=kind==="retirements"?panel:kind==="knowledge"?{markets:[]}:{sources:[],opportunities:[]};
   panels[kind]={...payload,...meta,kind,stats:{},releaseAllowed:false};
   manifest.panels[kind]={...meta,hash:hash(panels[kind])};
  }
  return {action:"import",operationId:randomUUID(),expected,archive:gzipSync(JSON.stringify({panels,manifest})).toString("base64")};
 }
 const base=await changeSnapshot(db,command(0,p=>delete p.mergeObservations)),binding="1-"+base.digest;
 const saved=await changeSnapshot(db,command(0),binding);
 for(const change of [p=>delete p.mergeObservations,p=>delete p.mergeObservations.details,
  (p,v)=>v.metrics[0].oldBefore[2]++,(p,v)=>v.links[0].version++,(p,v)=>v.receipt=hash("another")]){
  await assert.rejects(changeSnapshot(db,command(1,change),binding),/observation_source_regression/);
  assert.deepEqual(await snapshotReceipt(db,binding),saved);
 }
 const updated=await changeSnapshot(db,command(1,(p,v)=>v.routeIssue="redirect_changed"),binding);
 assert.equal(updated.revision,2);
 assert.deepEqual(await snapshotReceipt(db),base);
});
