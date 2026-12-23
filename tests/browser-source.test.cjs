"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const source=require("../scripts/seo-loop/browser-source.cjs");
const {create,PROPERTY}=require("../scripts/seo-loop/browser-analytics.cjs");
const traffic=require("../scripts/seo-loop/browser-traffic.cjs");
const {compareDay}=require("../scripts/seo-loop/browser-reconcile.cjs");
const LA="America/Los_Angeles",property="541304395";
const time="2026-01-10T09:00:00.000Z", day="2026-01-08";
const range={start:day,end:day};
const metrics=["clicks","impressions","position"];
const page="https://flatkey.ai/blog/example",word="café + tokens";
const reportUrl="https://search.google.com/search-console/performance/search-analytics";
function setup(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"seo-browser-test-")));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function href(extra={}){
  return reportUrl+"?"+new URLSearchParams({resource_id:PROPERTY,start_date:"20260108",
    end_date:"20260108",time_granularity:"DAY",...extra});
}
function gsc(dimensions,rows,extra={},params={}){
  return build({provider:"gsc",property:PROPERTY,type:"web",state:"final",aggregation:"byPage",
    ...range,dimensions,metrics,filters:[],...extra}, rows,
  href({breakdown:dimensions.at(-1)||"query",...params}));
}
function build(scope,rows,sourceUrl="https://analytics.google.com/analytics/web/#/analysis/a123p541304395/edit/a"){
  return {schema:"seo-browser-table-v1",scope,sourceUrl,rows,headers:[...scope.dimensions,...scope.metrics],
    observedAt:time,complete:true,availablePercent:100,thresholded:false,truncated:false,sampled:false,
    otherRow:false,releaseAllowed:false,timeZone:LA,visibleRows:rows.length,
    ...(scope.provider==="gsc"?{finalThrough:scope.end}:{})};
}
function write(root,obj){
  const bytes=Buffer.from(JSON.stringify(obj)),ref=source.hash(bytes);
  const file=path.join(root,ref+".json");
  fs.writeFileSync(file,bytes,{mode:0o600});
  return file;
}
function archive(root,doc,patch={}){
  const {scope,sourceUrl,headers,rows,observedAt,timeZone,visibleRows,finalThrough,partitions,
    complete,availablePercent,thresholded,truncated,sampled,otherRow}=doc;
  const capture=write(root,{selection:scope,sourceUrl,headers,rows,observedAt,timeZone,visibleRows,
    finalThrough,partitions,complete,availablePercent,thresholded,truncated,sampled,otherRow,
    method:"browser-ui",visibleFilters:"Original report filters",...patch});
  const file=write(root,{...doc,captureHash:path.basename(capture,".json")});
  return source.archive(file,root,capture);
}
function ga(body,rows){
  const [{startDate:start,endDate:end}]=body.dateRanges;
  return build({provider:"ga4",property,start,end,dimensions:(body.dimensions||[]).map(d=>d.name),
    metrics:body.metrics.map(m=>m.name),request:body},rows);
}
function organic(dimensions,metrics,selection,rows){
  return build({...range,provider:"ga4",property,country:"US",dimensions,metrics,
    channel:"sessionDefaultChannelGroup=Organic Search",hosts:["flatkey.ai","www.flatkey.ai","console.flatkey.ai"],selection},rows);
}
function readGsc(root,doc,offset=0){
  const {type,state,aggregation,dimensions,filters}=doc.scope;
  return source.gsc(PROPERTY,{startDate:day,endDate:day,type,dataState:state,aggregationType:aggregation,dimensions,
    dimensionFilterGroups:filters,startRow:offset,rowLimit:1},root);
}
test("replay a private exact selection with pagination and preserve the original table",t=>{
  const root=setup(t), doc=gsc(["page"],[[page,2,25,3],[page+"-es",0,9,6]]);
  const saved=archive(root,doc);
  assert.deepEqual(archive(root,doc),saved);
  assert.equal(readGsc(root,doc).sourceHash,saved.ref);
  assert.deepEqual(readGsc(root,doc,1).rows,[{keys:[page+"-es"],clicks:0,impressions:9,position:6,ctr:0}]);
  assert.deepEqual(readGsc(root,doc,2).rows,[]);
  assert.throws(()=>archive(root,{...doc,rows:[[page,4,25,3],[page+"-es",0,9,6]]}),/browser_evidence_conflict/);
  assert.equal(readGsc(root,doc).rows[0].clicks,2);
  fs.appendFileSync(path.join(root,"tables",saved.ref+".json")," ");
  assert.throws(()=>readGsc(root,doc),/browser_export_changed/);
});
test("scope, credentials in URLs, stale timestamps, caps, fragments, filters and report quality fail closed",()=>{
  const doc=gsc(["page"],[[page,0,9,6]]);
  for(const bad of [{sourceUrl:href({breakdown:"page",country:"jpn"})},
    {sourceUrl:doc.sourceUrl+"&breakdown=page"},{sourceUrl:doc.sourceUrl+"#more"},
    {sourceUrl:doc.sourceUrl.replace("://","://user@")},{sourceUrl:doc.sourceUrl.replace("flatkey","other")},
    {sourceUrl:doc.sourceUrl.replace("20260108","20260107")},{sampled:true},{truncated:true},
    {thresholded:true},{otherRow:true},{complete:false},{availablePercent:98},{timeZone:"Asia/Shanghai"},
    {observedAt:"2026-01-09T02:00:00.000Z"},{finalThrough:"2026-01-07"},
    {visibleRows:2},{releaseAllowed:true},{rows:[["https://flatkey.ai.evil.invalid/",0,9,6]]},
    {rows:[[page,1,9,null]]},{rows:[[page,1,9,2],[page,0,3,4]],visibleRows:2},
    {rows:Array.from({length:1000},(_,i)=>[page+i,1,3,4]),visibleRows:1000}]){
    assert.throws(()=>source.validate({...doc,...bad},doc.scope));
  }
  assert.throws(()=>source.validate(doc,{...doc.scope,property:"sc-domain:jev-llm.com"}),/scope_mismatch/);
});
test("GSC distinguishes actual exact ! and custom ~ filters, including literal punctuation",()=>{
  const selection=(dimension,expression,operator="equals")=>({filters:[{filters:[{dimension,expression,operator}]}]});
  const re="^https?://(www\\.)?flatkey\\.ai/([a-z]{2}/)?(blog|tools|models)/";
  for(const [key,value,op,prefix] of [["page",page,"equals","!"],["query","*Á?","equals","!"],
      ["page",re,"includingRegex","~"],["query",word,"equals","!"]]){
    const doc=gsc(["date"],[[day,0,7,2]],selection(key,value,op),{[key]:prefix+value});
    assert.equal(source.validate(doc,doc.scope),doc);
    assert.throws(()=>source.validate({...doc,sourceUrl:href({[key]:"*"+value})},doc.scope),/browser_ui_filters/);
  }
  const wrong=gsc(["country"],[["esp",0,9,5]],selection("country","usa"),{country:"usa"});
  assert.throws(()=>source.validate(wrong,wrong.scope),/browser_filtered_row/);
});
test("a separate page table and query table never become page-to-query evidence",t=>{
  const root=setup(t), query=gsc(["query"],[[word,0,10,4]],{aggregation:"byProperty"});
  archive(root,query);archive(root,gsc(["page"],[[page,0,10,4]]));
  const joined=gsc(["page","query"],[[page,word,0,10,4]]);
  assert.throws(()=>readGsc(root,joined),/missing_browser_export/);
  assert.throws(()=>archive(root,joined),/browser_cross_tab_missing/);
  assert.equal(fs.readdirSync(path.join(root,"needed")).length,1);
});
test("a joined view requires each exact per-page table, date, country, row count and hash",t=>{
  const root=setup(t);
  const joined=gsc(["country","page","query"],[["usa",page,word,0,10,4]]);
  const sourceUrl=href({breakdown:"query",country:"usa",page:"!"+page});
  const detail={method:"browser-ui",visibleFilters:"United States, exact URL",timeZone:LA,observedAt:time,
    sourceUrl,visibleRows:1,finalThrough:day,availablePercent:100,truncated:false,rows:[[word,0,10,4]],headers:["query",...metrics]};
  const file=write(root,detail);
  const part={labels:["usa",page],visibleRows:1,sourceHash:path.basename(file,".json"),sourceUrl,observedAt:time};
  Object.assign(joined,{partitions:[part],partitionCount:1,allPartitionsVisible:true});
  for(const bad of [{visibleRows:2},{labels:["usa",page+"2"]},{sourceUrl:sourceUrl.replace("usa","esp")},
      {observedAt:"2026-01-12T00:00:00.000Z"},{sourceHash:"a".repeat(64)}]){
    assert.throws(()=>archive(root,{...joined,partitions:[{...part,...bad}]}));
  }
  archive(root,joined);
  assert.deepEqual(readGsc(root,joined).rows[0].keys,["usa",page,word]);
  fs.appendFileSync(path.join(root,"captures",part.sourceHash+".json")," ");
  assert.throws(()=>readGsc(root,joined),/browser_export_changed/);
});
test("an independent capture is mandatory and cannot be exchanged between filters",t=>{
  const root=setup(t), doc=gsc(["page"],[[page,0,9,6]]);
  assert.throws(()=>source.archive(write(root,doc),root),/browser_capture_missing/);
  for(const patch of [{visibleFilters:""},{selection:{...doc.scope,country:"BR"}},{truncated:true},{sampled:true},
    {rows:[[page,0,5,6]]},{finalThrough:"2026-01-05"},{availablePercent:99},{visibleRows:2}]){
    assert.throws(()=>archive(root,doc,patch),/browser_capture/);
  }
});
test("unavailable browser sources do not consume import keys or become a zero",t=>{
  const root=setup(t),folder=path.join(root,"job");
  const args=["analytics","--start",day,"--end",day,"--scopes","flatkey.ai/US/GA4"];
  const one=traffic.prepare("analytics",args,folder,root);
  assert.deepEqual(traffic.prepare("analytics",args,folder,root),one);
  assert.equal(one.status,"partial");
  assert.equal(one.productionWrite,false);
  assert.equal(one.rows,0);
  assert.deepEqual(one.missing.map(m=>m.reason),Array(3).fill("missing_browser_export"));
  assert.deepEqual(fs.readdirSync(folder),["browser-traffic"]);
  assert.throws(()=>traffic.prepare("analytics",[...args,"excess"],folder,root),/invalid_browser_mode/);
});
test("GA4 registers only proven browser payloads and never infers entry host from a conversion",t=>{
  const root=setup(t), api=create(root);
  const sessions=organic(["date"],["sessions"],"session_start",[["20260108",10]]);
  const signup=organic(["date"],["totalUsers","eventCount"],"sign_up|sign_up_success",[["20260108",2,3]]);
  const landings=organic(["date","landingPage","hostName"],["sessions"],"session_start",[["20260108","/blog/a","flatkey.ai",10]]);
  archive(root,sessions);archive(root,landings);
  archive(root,{...signup,scope:{...signup.scope,selection:"sign_up_success"}});
  assert.throws(()=>api.fetchGa4Organic(range,"US"),/missing_browser_export/);
  const ref=archive(root,signup).ref;
  const data=api.fetchGa4Organic(range,"US");
  assert.equal(data.daily[0].registrations,2);
  assert.equal(data.quality.pageRegistrations.complete,false);
  const payload={date:day,country:"US",property,observedAt:time,scope:"session-organic-search",
    hostScope:"production-hosts-v1",source:"browser-export",registrationMetric:data.registrationMetric,
    kind:"ga4-site",complete:true,sessions:10,registrations:2,registrationEvidence:"reported_daily_row"};
  assert.equal(api.verified(payload),false);
  api.bind(payload,range);
  assert.equal(api.verified(payload),true);
  assert.equal(api.verified({...payload,registrations:3}),false);
  const pages={...payload,kind:"ga4-pages",sessionsComplete:true,complete:false,hostnameDimension:"hostName",
    registrationMissingReason:"landing_host_attribution_unverified",rows:[{hostname:"flatkey.ai",path:"/blog/a",sessions:10,registrations:null}]};
  api.bind(pages,range);
  assert.equal(api.verified(pages),true);
  assert.throws(()=>api.bind({...pages,rows:[{...pages.rows[0],registrations:0}]},range),/binding_paths/);
  fs.appendFileSync(path.join(root,"tables",ref+".json")," ");
  assert.equal(api.verified(payload),false);
});
test("period counts are taken from the original filtered aggregate even with matching daily reports",t=>{
  const root=setup(t);
  const start="2026-01-07",periods=[{start,end:day}];
  for(const d of [start,day])for(const j of traffic.intervalJobs(d,d))archive(root,ga(j.request,[[4]]));
  const capture=()=>traffic.capture({mode:"periods",periods,end:day,root});
  assert.equal(capture().missing.length,4);
  for(const [i,j] of traffic.intervalJobs(start,day).entries())archive(root,ga(j.request,[[[11,7,6,5][i]]]));
  const report=capture();
  assert.equal(report.status,"source-ready");
  assert.deepEqual(report.rows.map(r=>r.value),[11,7,6,5]);
  assert.equal(report.productionWrite,false);
  assert.equal(traffic.capture({mode:"rolling",end:day,root}).status,"partial");
});
test("daily coverage rejects gaps and a page difference is never inferred from property totals",t=>{
  const root=setup(t), api=create(root);
  const d=gsc(["date"],[[day,0,2,5]],{start:"2026-01-07"},{start_date:"20260107"});
  assert.throws(()=>archive(root,d),/browser_missing_dates/);
  const doc=gsc(["page"],[[page,1,10,4]],{country:null});
  delete doc.scope.filters;
  archive(root,doc);
  const partial=api.fetchGscDailyPages(day,{property:PROPERTY,totals:{clicks:1,impressions:12}});
  assert.equal(partial.state,"partial");
  assert.equal(partial.pages[0].impressions,10);
  const expected={date:day,market:"US",site:[1,9],officialByPage:[1,12],pageView:[1,10],visibleRows:1};
  const original={date:day,property:PROPERTY,market:"US",country:"usa",type:"web",site:[1,9,6],
    pages:doc.rows,queries:[],pageView:[1,10]};
  assert.equal(compareDay(original,partial,{clicks:1,impressions:9},expected).pageQueryAvailable,false);
  assert.throws(()=>compareDay(original,partial,{clicks:1,impressions:10},expected),/browser_row_conflict/);
});
