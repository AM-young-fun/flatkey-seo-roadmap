"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {ctrProjection}=require("../scripts/seo-loop/ctr-projection.cjs");
require("./register-ui-modules.cjs");
require.extensions[".css"]=m=>{m.exports={};};
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {Knowledge}=require("../src/components/PlatformKnowledgePage.tsx");
const {DailySeoWorkItems}=require("../src/components/DailySeoWorkItems.tsx");
const {createElement}=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const {shiftDay}=require("../src/lib/seo-date-range.ts");
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const day="2026-12-23",end=shiftDay(day,-2),start=shiftDay(end,-27);
const stamp=day+"T08:20:00.000Z";
const url="https://flatkey.ai/pt/blog/example";
const id="ctr-"+hash(JSON.stringify(["flatkey.ai",url])).slice(0,28);
const linked="seo-improve-growth-"+id.slice(4);
const panel=extra=>({kind:"knowledge",checkedAt:stamp,sourceDay:day,status:"partial",releaseAllowed:false,cutoff:end,final:end,...extra});
const parse=data=>parsePlatformPanel(data,"knowledge",Date.parse(day+"T09:01:20Z"));
const render=data=>renderToStaticMarkup(createElement(Knowledge,{data:parse(data),initial:{tab:"rules"}}));
function example(t) {
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"ctr-read-")));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const folder=path.join(root,"manual",day);
  fs.mkdirSync(path.join(folder,"runs"),{recursive:true});
  fs.mkdirSync(path.join(root,"snapshots"));
  const row={url,id,language:"pt",country:"BR",state:"review",linkedTasks:{growth:[linked]},
    primary:{landing:url,country:"BR",start,end,rawQuery:"Preços de API",queryLanguage:"unknown",position:6.8,
      clicks:0,impressions:203,observedDays:16,source:"byPage.country.query"}};
  const common={version:"flatkey-ctr-v1",day,final:end,minimum:15,capacity:"flatkey_ctr_extra",
    claimAllowed:false,releaseAllowed:false,sendAllowed:false,issues:[]};
  const source={...common,queries:{"Preços de API":[]},candidates:[row],windows:{
    current:{start,end},prior:{start:shiftDay(start,-28),end:shiftDay(start,-1)}}};
  const snapshot=hash(JSON.stringify(source));
  fs.writeFileSync(path.join(root,"snapshots",snapshot+".json"),JSON.stringify(source));
  const report={...common,paidRequests:0,mode:"manual",snapshot,allQueries:1,allPages:1,verified:0,
    shortfall:15,focus:[id],queue:[{...row,status:"discovered",score:null}],blocked:[]};
  fs.writeFileSync(path.join(root,"state.json"),JSON.stringify({heads:{},deliveries:{},seenVersions:{}}));
  function seal(value){
    const body=JSON.stringify(value);
    fs.writeFileSync(path.join(folder,"latest.json"),body);
    fs.writeFileSync(path.join(folder,"runs",hash(body)+".json"),body);
  }
  seal(report);
  return {read:()=>ctrProjection(root,day,"manual"),folder,report,seal};
}
function reviewed(t,decision="same",alter=()=>{}){
  const x=example(t),root=path.resolve(x.folder,"../.."),source=x.report.queue[0];
  const pathAt=(...p)=>path.join(root,...p);
  const put=(file,value)=>{
    const b=typeof value==="string"?value:JSON.stringify(value);
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,b);return hash(b);
  };
  const item=JSON.parse(fs.readFileSync(pathAt("snapshots",x.report.snapshot+".json"))).candidates[0];
  const segment={...source.primary,rawQuery:"Preço por imagem",queryLanguage:"pt-BR",impressions:7,observedDays:2};
  item.localQueries=[source.primary,segment];
  const snapshot=JSON.parse(fs.readFileSync(pathAt("snapshots",x.report.snapshot+".json")));
  snapshot.candidates=[item];x.report.snapshot=hash(JSON.stringify(snapshot));
  put(pathAt("snapshots",x.report.snapshot+".json"),snapshot);
  const dir=pathAt("cases",id,"research-20261223"),receipts=pathAt("receipts",id);
  const results=Array.from({length:10},(_,i)=>{
    const excerpt="Verified local result with an exact passage "+i;
    return {rank:i+1,organic:true,opened:true,openedAt:stamp,excerpt,bodyHash:hash(excerpt),url:"https://page"+i+".example.com/path?tag=private"};
  });
  const original=path.join(dir,"original.md"),sourceHash=put(original,"original text");
  const serp={engine:"Google",source:"browser",device:"desktop",observedAt:stamp,validThrough:day+"T12:00:00.000Z",
    exact:true,rawQuery:segment.rawQuery,country:"BR",language:"pt",results};
  const e={id,url,status:200,targetIndexable:true,duplicateChecked:true,incomingChecked:true,canonical:url,
    country:"BR",language:"pt",queryLanguage:"pt",rawQuery:segment.rawQuery,sourceHash,segment:{...segment},serp,decision};
  if(decision==="different")e.existingTask="seo-20261201-flatkey-br-original";
  alter(e);
  const evidenceHash=put(path.join(dir,"evidence.json"),e);
  const doc={id,itemHash:hash(JSON.stringify(item)),original:{path:"original.md",sha256:sourceHash},
    research:{path:"evidence.json",sha256:evidenceHash}};
  const request=put(path.join(dir,"research.json"),doc);
  const state=decision==="different"?"linked_different_intent":decision==="protect"?"preserve":"optimize_original";
  const head={id:e.existingTask||id,parentId:id,state,url,sourceHash,evidenceHash,releaseAllowed:false};
  const intents={};
  if(decision==="different"){
    head.rawQuery=segment.rawQuery;
    intents[head.id]={releaseAllowed:false,origins:[{parent:id,country:"BR",url,language:"pt",queryLanguage:"pt",rawQuery:segment.rawQuery}]};
  }
  put(path.join(receipts,request+".json"),{manual:true,checkedAt:stamp,request,result:head});
  put(pathAt("state.json"),{heads:{[id]:head},intents,deliveries:{},seenVersions:{}});
  source.status=state;source.evidence=doc.itemHash;
  if(decision!=="same"){x.report.queue=[];x.report.focus=[];x.report.blocked=[source];}
  x.seal(x.report);
  const finding="Observed local difference",next="Check the owner before editing";
  const summary=pathAt("summaries",day,id+".json");
  put(summary,{id,request,evidence:evidenceHash,locale:"zh-CN",decision:state,releaseAllowed:false,
    finding,next,copyHash:hash(JSON.stringify([finding,next]))});
  return {...x,original,summary};
}
test("retain exact alternate query, observed dates and 10 hosts without excerpts or draft data",t=>{
  const ctr=reviewed(t).read(),v=ctr.reviews[0];
  assert.equal(v.query,"Preço por imagem");assert.equal(v.leadingQuery,"Preços de API");
  assert.equal(v.impressions,7);assert.equal(ctr.rows[0].impressions,203);assert.equal(v.domains.length,10);
  const html=render(panel({ctr}));
  for(const s of ["前十结果分析","Preço por imagem","Preços de API","page9.example.com",v.finding,"0 / 15"])assert.ok(html.includes(s),s);
  assert.doesNotMatch(JSON.stringify(ctr),/tag=private|exact passage|original text|evidenceHash|original.md/);
});
test("preserved and different-intent cases stay visible outside the active queue without claiming delivery",t=>{
  for(const d of ["protect","different"]){
    const ctr=reviewed(t,d).read();
    assert.equal(ctr.delivered,0);assert.deepEqual(ctr.rows,[]);
    const html=render(panel({ctr}));
    assert.ok(html.includes(d==="different"?"seo-20261201-flatkey-br-original":"保留原页"));
  }
});
test("discard invalid CTR evidence instead of substituting the leading query or a preview",t=>{
  for(const patch of [e=>e.serp.results.pop(),e=>e.serp.results[0].opened=false,
    e=>e.serp.results[1].excerpt="Changed",e=>e.serp.exact=false,e=>e.status=301,
    e=>e.serp.results[2]=e.serp.results[0],e=>e.segment.impressions=203,e=>e.serp.country="US"]){
    const x=reviewed(t,"same",patch);assert.throws(x.read);
  }
  const changed=reviewed(t);fs.appendFileSync(changed.original,".");assert.throws(changed.read);
  const copy=reviewed(t);fs.writeFileSync(copy.summary,"{}");assert.throws(copy.read);
});
test("reviewed rows reject unsafe fields, mixed targets and invalid delivery metadata",t=>{
 const ctr=reviewed(t).read(),v=ctr.reviews[0];
 for(const patch of [{domains:v.domains.slice(1)},{domains:Array(10).fill("example.com/path")},{finding:"file:///Users/private/home"},
   {summary:"secret"},{checkedAt:day+"T10:05:00Z"},{relatedId:"seo-20261201-flatkey-br-already"},
   {next:undefined},{url:"https://flatkey.ai/es/blog/example"},{queryLanguage:"en"},
   {leadingQuery:"Another query"},{query:v.leadingQuery},{score:99},{releaseAllowed:true}])
   assert.equal(parse(panel({ctr:{...ctr,reviews:[{...v,...patch}]}})),null,JSON.stringify(patch));
 assert.equal(parse(panel({ctr:{...ctr,reviews:[v,v]}})),null);
});
test("read-only CTR view retains the verbatim word, unknown language, original link, counts and task",t=>{
  const {read}=example(t),ctr=read();
  const data=panel({ctr});assert.ok(parse(data));
  const html=render(data);
  for(const text of ["Preços de API","页面 pt","原词 待核",url,linked,"0 / 203","16 / 28 天","0 / 15","0.00%"])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/startDate|snapshotHash|deliveries|data\/2026/);
});
test("immutable CTR inputs prevent a candidate, partial source or retargeted query from becoming a delivery",t=>{
  const {report,read,folder,seal}=example(t);
  for(const patch of [{issues:["missing"]},{focus:[]},{verified:1,shortfall:14},{day:shiftDay(day,-1)},
    {sendAllowed:true},{queue:[{...report.queue[0],status:"passed",score:100}]},
    {queue:[{...report.queue[0],primary:{...report.queue[0].primary,rawQuery:"Another word"}}]}]){
    seal({...report,...patch});assert.throws(read);
  }
  seal(report);
  fs.appendFileSync(path.join(folder,"latest.json")," ");
  assert.throws(read);
});
test("only safe, internally consistent, market-bound CTR rows can enter a displayed snapshot",t=>{
  const ctr=example(t).read(),first=ctr.rows[0],replace=edit=>({...ctr,rows:[{...first,...edit}]});
  for(const patch of [{...ctr,start:end},{...ctr,target:14},{...ctr,eligible:2,pages:2,rows:[first,first]},
    {...ctr,releaseAllowed:true},replace({url:"https://flatkey.ai.evil.com/blog/x"}),replace({tasks:["unknown"]}),
    replace({query:"bad@example.net"}),replace({query:"sk-keyvalue1234"}),replace({query:"bad\nvalue"}),
    replace({state:"passed",score:89}),replace({language:"es"}),replace({queryLanguage:"ja"}),
    replace({days:29}),replace({score:90}),replace({clicks:1000}),replace({notes:"private"})])
    assert.equal(parse(panel({ctr:patch})),null);
});
test("reopened CTR reviews keep one validated task per lane with their exact page identity",t=>{
  const ctr=example(t).read(),first=ctr.rows[0];
  const delivery="seo-improve-delivery-"+id.slice(4)+"-590549f8fc2d8b41";
  const shape=tasks=>panel({ctr:{...ctr,rows:[{...first,tasks}]}});
  assert.ok(parse(shape([linked,delivery])));
  assert.ok(render(shape([linked,delivery])).includes(delivery));
  for(const tasks of [[linked,linked+"-0123456789abcdef"],[delivery.slice(0,-1)],[delivery+"a"],
    [delivery.replace(id.slice(4),"b".repeat(28))],[delivery+"/extra"],[delivery+"-0123456789abcdef"]])
    assert.equal(parse(shape(tasks)),null);
});
test("lab results, CrUX, actions and missing samples are rendered separately on all eight devices",()=>{
 const rows=["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"].flatMap(site=>["mobile","desktop"].map(device=>({
  site,device,lab:{source:"local",version:"13.6.0",score:87,lcp:2000,fcp:900,cls:.05,tbt:80},
  field:null,delta:null,actions:["scripts"],recurring:[]
 })));
 rows[0].field={scope:"url",lcp:2900,inp:280,cls:.11,fcp:2400,ttfb:1100};
 rows[1].field={scope:"origin",lcp:2500,inp:200,cls:.1,fcp:null,ttfb:null};
 const performance={day,checkedAt:stamp,rows};
 const html=render(panel({performance}));
 for(const phrase of ["2 / 8","当前网址 · 需改善","整个来源站 · 通过","2.9 s","280 ms","减少脚本开销","无可比数据"])assert.ok(html.includes(phrase),phrase);
 assert.equal(html.match(/暂无可核实样本/g).length,6);
 for(const patch of [{checkedAt:day+"T12:30:00Z"},{rows:rows.slice(1)},{rows:[rows[1],...rows.slice(1)]},
   {rows:[{...rows[0],actions:["retry"]},...rows.slice(1)]},{rows:[{...rows[0],recurring:["cls"]},...rows.slice(1)]}]){
   assert.equal(parse(panel({performance:{...performance,...patch}})),null);
 }
});
test("daily work catalog does not treat missing schedule evidence as an active task",()=>{
 const view=props=>renderToStaticMarkup(createElement(DailySeoWorkItems,props));
 const absent=view({});
 assert.match(absent,/含归档语言/);
 assert.doesNotMatch(absent,/归档语言博客和 301 目标页保留/);
 assert.match(absent,/清理内链.*保留文字.*复抓确认清零后执行 410/);
 assert.match(absent,/定时入口状态待核/);assert.doesNotMatch(absent,/已暂停/);
 const html=view({checkedDay:day,jobs:[{status:"verified",label:"检查"},{status:"paused",label:"暂停任务"}]});
 assert.match(html,/已暂停1项，包括暂停任务/);assert.equal(html.match(/<h3/g).length,44);
 for(const name of ["Clarity 注册与付费路径","Ahrefs 网站指标与排名","模块流量分布","渠道营收","流量增长页分析","转化路径复查","只对 Flatkey 计算注册率","洛杉矶时间","工作日前一天"])assert.ok(html.includes(name),name);
 assert.doesNotMatch(html,/时间均为北京时间|每天 11:00/);
});
