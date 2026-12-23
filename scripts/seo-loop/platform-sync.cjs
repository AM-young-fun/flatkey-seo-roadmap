"use strict";
// Resumable production readback used by the existing 11:00 job. No scheduler.
// A source and a successful local write do not establish platform coverage.
const fs=require("node:fs"), path=require("node:path"),crypto=require("node:crypto");
const {spawnSync}=require("node:child_process");
const {isDeepStrictEqual}=require("node:util");
const {validateDay,validDay,shift,KIND,PROPERTY}=require("../lib/keyword-day.cjs");
const {reportedRegistration,landingSessions,reusablePage}=require("./coverage-recovery.cjs");
const root=path.resolve(__dirname,"../.."),loop=path.join(root,".local/seo-rank-loop");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const read=p=>JSON.parse(fs.readFileSync(p));
const dateAt=(date,timeZone)=>new Intl.DateTimeFormat("en-CA",{timeZone}).format(date);
const calendar=(now=new Date())=>{
 const day=dateAt(now,"Asia/Shanghai");
 // Freeze the scheduled window at the original Beijing trigger, even if recovery crosses LA midnight.
 return {day,cutoff:shift(dateAt(new Date(day+"T11:00:00+08:00"),"America/Los_Angeles"),-1),
 eligible:+now>=Date.parse(day+"T11:00:00+08:00")};
};
const ensure=(ok,code)=>{if(!ok)throw Error(code)};
const safe=e=>String(e.message).match(/^[a-z0-9_-]{1,60}$|^[45]\d\d\b/)?.[0]||"unavailable";
const dates=(end,n)=>Array.from({length:n},(_,i)=>shift(end,i+1-n));
const atomic=(p,obj)=>{
 const tmp=p+"."+crypto.randomUUID()+".tmp";
 fs.writeFileSync(tmp,JSON.stringify(obj,null,2),{mode:0o600,flag:"wx"});
 fs.renameSync(tmp,p);
};
function sameDay(saved,local){
 if(isDeepStrictEqual(saved,local))return true;
 // Historical JSONB serialization can round a last binary digit in average position only.
 const copy=structuredClone(saved);
 for(const key of ["byPage","byProperty"]){
  if(copy[key].rows.length!==local[key].rows.length)return false;
  for(const [i,r] of copy[key].rows.entries()){
   const expected=local[key].rows[i].at(-1);
   if(Math.abs(r.at(-1)-expected)>2*Number.EPSILON*Math.abs(expected))return false;
   r[r.length-1]=expected;
  }
 }
 return isDeepStrictEqual(copy,local);
}
function checkSource(report,base,day,cutoff,now=new Date()){
 ensure(report.kind===KIND&&report.businessDay===day&&report.property===PROPERTY&&report.status==="complete"&&
  validDay(report.end)&&report.end<=cutoff&&report.cutoff===cutoff&&!report.gaps.length&&report.days.length===28&&
  report.start===shift(report.end,-27)&&report.dates.at(-1)===report.end,"source_incomplete");
 return report.days.map((row,i)=>{
  ensure(row.date===shift(report.start,i),"date_mismatch");
  const raw=fs.readFileSync(path.join(base,"keyword-library/days",row.date+".json"));
  ensure(sha(raw)===row.sha256&&raw.length<=4000000,"changed_evidence");
  const payload=validateDay(JSON.parse(raw),now);
  ensure(payload.date===row.date&&payload.byProperty.rows.length===row.propertyRows&&payload.byPage.rows.length===row.pageRows,"count_mismatch");
  return {row,payload};
 });
}
const markets=["US","ES","BR","JP"];
const metrics=["ga4-site","ga4-pages","gsc-site","gsc-pages","gsc-page-queries"];
const dailyKinds=[...metrics,...markets.flatMap(c=>metrics.map(k=>k+":"+c)),"flatkey-traffic-summary-v1",KIND,"gsc-core-keyword-window"];
function inventory(rows,cutoff,final){
 const list=new Map();
 for(const row of rows){
  if(!dailyKinds.includes(row.kind))continue;
  ensure(validDay(row.date)&&row.date<=cutoff,"invalid_metadata");
  if(!list.has(row.kind))list.set(row.kind,new Map());
  const days=list.get(row.kind);
  ensure(!days.has(row.date),"duplicate_metadata");
  days.set(row.date,row.complete===true);
 }
 const result={};
 for(const kind of dailyKinds){
  const d=list.get(kind)||new Map();
  const end=kind.startsWith("gsc-")||kind===KIND?final:cutoff;
  if(!end){result[kind]={end:null,status:"unknown",missing:[]};continue;}
  const window=dates(end,kind===KIND?28:kind==="gsc-core-keyword-window"?1:7);
  const missing=window.filter(k=>!d.has(k)),partial=window.filter(k=>d.get(k)===false);
  const latest=window.filter(k=>d.get(k)===true).at(-1)||null;
  result[kind]={end,latest,receivedThrough:window.filter(k=>d.has(k)).at(-1)||null,expected:window.length,missing,partial,status:missing.length?"missing":partial.length?"partial":end<cutoff?"pending-final":"verified"};
 }
 return result;
}
async function reconcileKeywords({days,rows,api,write,prior=[],onCheckpoint=()=>{}}){
 const results=[];
 for(const {row,payload} of days){
  const item={date:row.date,sha256:row.sha256,propertyRows:row.propertyRows,pageRows:row.pageRows};
  const current=rows.find(r=>r.date===row.date&&r.kind===KIND);
  const priorDay=prior.find(p=>p.date===item.date);
  const route="/api/seo/analytics/import";
  const confirm=async()=>{
   const data=await api(route+"?"+new URLSearchParams({start:item.date,end:item.date,kind:KIND}));
   ensure(data.rows?.length===1&&data.rows[0].date===item.date&&data.rows[0].kind===KIND&&data.rows[0].complete===true,"missing_readback");
   ensure(sameDay(validateDay(data.rows[0].payload),payload),"conflict");
   item.status="verified";item.observedAt=data.rows[0].observedAt;
  };
  results.push(item);
  try {
   if(priorDay&&priorDay.sha256!==item.sha256)throw Error("conflict");
   if(current){
    if(!current.complete)throw Error("conflict");
    if(priorDay?.status==="verified"&&current.observedAt&&current.observedAt===priorDay.observedAt){
     item.status="verified";item.observedAt=current.observedAt;item.reused=true;
    }else await confirm();
   }else if(priorDay&&["pending","unknown","conflict","verified"].includes(priorDay.status)){
    item.status="unknown";await confirm();
   }else if(!write){item.status="missing";}
   else{
    item.status="pending";onCheckpoint(results);
    try{
     const ack=await api(route,payload);
     ensure(ack.verified===true&&ack.complete===true&&ack.date===item.date&&ack.propertyRows===item.propertyRows&&ack.pageRows===item.pageRows,"bad_ack");
     item.inserted=ack.stored===true;
    }catch(e){item.writeIssue=safe(e);}
    // Never repeat a POST, even on timeouts. Read the original day independently.
    await confirm();
   }
  }catch(e){item.issue=safe(e);item.status=item.issue==="conflict"?"conflict":"unknown";}
  onCheckpoint(results);
 }
 return results;
}
const completeMetric=x=>Number.isSafeInteger(x)&&x>=0;
function checkTraffic(raw,end){
 const site=["totalSessions","organicSessions","totalRegistrations","organicRegistrations"];
 const groups=["home","blog","models","gpu","prompts","modelDetail","blogArticle"];
 const result=[];
 for(const d of dates(end,7)){
  const rows=raw.daily.filter(t=>t.date===d),row=rows[0];
  const missing=rows.length!==1?["date"]:site.filter(k=>!completeMetric(row.site?.[k]));
  if(rows.length===1)for(const module of groups)for(const key of site.slice(0,2))
   if(!completeMetric(row.modules?.[module]?.[key]))missing.push(module+"."+key);
  result.push({date:d,missing,hash:row?sha(JSON.stringify(row)):null});
 }
 return result;
}
function periodsFor(d){
 const weekEnd=shift(d,-((new Date(d).getUTCDay()+4)%7));
 const monthEnd=shift(shift(d,1).slice(0,7)+"-01",-1),prevMonth=shift(monthEnd.slice(0,7)+"-01",-1);
 return [...new Set([d,shift(d,-7),weekEnd,shift(weekEnd,-7)])].map(end=>({start:shift(end,-6),end}))
  .concat([monthEnd,prevMonth].map(end=>({start:end.slice(0,7)+"-01",end})));
}
function needsAnalytics(sources){
 const jobs=new Map();
 for(const c of ["all",...markets])for(const k of metrics){
  const key=c==="all"?k:k+":"+c;
  const scope="flatkey.ai/"+c+"/"+(k.startsWith("ga4")?"GA4":"GSC");
  for(const d of sources[key]?.missing||[]){
   if(!jobs.has(d))jobs.set(d,new Set());
   jobs.get(d).add(scope);
  }
 }
 return [...jobs].sort(([a],[b])=>a.localeCompare(b)).map(([day,scopes])=>[day,[...scopes]]);
}
function gaPageStatus(rows,d,market="all"){
 const k=market==="all"?"ga4-pages":"ga4-pages:"+market;
 ensure(rows?.length===1&&rows[0].kind===k&&rows[0].date===d,"page_readback");
 const p=rows[0].payload;
 ensure(p?.date===d&&p.kind==="ga4-pages"&&p.property==="541304395"&&(p.country||"all")===market&&
  p.scope==="session-organic-search"&&p.hostnameDimension==="hostName"&&p.hostScope==="production-hosts-v1"&&Array.isArray(p.rows),"page_scope");
 // hostName belongs to the event, and can change between landing and signup.
 // This projection can verify session starts, never cross-host signup attribution.
 return {date:d,market,sessions:landingSessions(p),registrations:false,reason:"unverified-landing-host",
    count:p.rows.length,hash:sha(JSON.stringify(p))};
}
function gaSiteStatus(rows,end,market){
 const kind=market==="all"?"ga4-site":"ga4-site:"+market;
 return dates(end,7).map(date=>{
  const found=rows.filter(r=>r.date===date&&r.kind===kind);
  const row=found[0],p=row?.payload;
  if(found.length!==1||p?.date!==date||p.kind!=="ga4-site"||p.source!=="google-api"||
     p.property!=="541304395"||(p.country||"all")!==market||p.scope!=="session-organic-search"||
     p.hostScope!=="production-hosts-v1")return {market,date,reason:"scope-unconfirmed",sessions:null,registrations:null};
  const registered=reportedRegistration(row);
  const sessions=completeMetric(p.sessions)?p.sessions:null;
  return {market,date,sessions,registrations:registered?p.registrations:null,
    reason:!registered?p.registrationEvidence==="missing_daily_row"?"missing-registration-row":"registration-unconfirmed":
      sessions===null?"missing-session-row":!row.complete||!p.complete?"partial-source":null,
    hash:sha(JSON.stringify(p))};
 });
}
async function readPeriods(api,end){
 const windows=[];
 for(const r of periodsFor(end)){
  try{
   const p=(await api("/api/seo/traffic-summary?"+new URLSearchParams({view:"period",...r}))).period;
   if(p===null){windows.push({...r,status:"missing",issue:"period_missing"});continue;}
   ensure(p?.start===r.start&&p.end===r.end&&p.property==="541304395"&&p.timezone==="America/Los_Angeles","period_scope");
   const ok=["totalSessions","totalRegistrations","organicSessions","organicRegistrations"].every(k=>completeMetric(p[k]?.value));
   windows.push({...r,status:ok?"verified":"partial",...(!ok?{issue:"period_partial"}:{}),hash:sha(JSON.stringify(p))});
  }catch(e){windows.push({...r,status:"unknown",issue:safe(e)});}
 }
 return {status:windows.every(r=>r.status==="verified")?"verified":"partial",windows};
}
async function readRolling(api,end){
 const data=await api("/api/seo/growth/strategy?view=traffic-state");
 const rows=data.state.trafficEvidence.filter(r=>r.site==="flatkey.ai"&&r.propertyId==="541304395"&&r.start===shift(end,-6)&&r.end===end)
   .sort((a,b)=>String(b.observedAt).localeCompare(String(a.observedAt)));
 if(!rows.length)return {status:"missing",end,issue:"rolling_missing"};
 const latest=rows[0];
 if(!completeMetric(latest.sessions)||!latest.wholeIntervalScalar?.queryHash)return {status:"partial",end,issue:"rolling_partial"};
 return {status:"verified",end,hash:sha(JSON.stringify(latest))};
}
function collector(ledger,command,day){
 const book=fs.existsSync(ledger)?read(ledger):{};
 return (kind,key,args)=>{
  const id=sha(JSON.stringify([kind,key,args]));
  // A command returning is not evidence that the destination is complete.
  // Never re-issue a dispatched operation when a later GET still lacks it.
  ensure(!book[id]||book[id].state==="locked","reconcile_collector");
  book[id]={day,state:"pending",kind,key};atomic(ledger,book);
  try {
   const ack=command(kind,args);
   book[id].state="returned";book[id].receipt=ack.receipt;atomic(ledger,book);
   return ack;
  }catch(e){book[id].state=safe(e)==="existing_lock"?"locked":"unknown";atomic(ledger,book);throw e;}
 };
}
function verifyCore(payload,end){
 ensure(payload?.property===PROPERTY&&payload.source==="gsc-search-analytics-final"&&payload.end===end&&
   payload.start===shift(end,-27)&&/^[0-9a-f]{64}$/.test(payload.sourceHash)&&payload.rows?.length===11,"core_scope");
 const unique=new Set();
 for(const r of payload.rows){
   ensure(r.keyword&&r.country&&r.url?.startsWith("https://flatkey.ai/")&&
     ((r.clicks===null&&r.impressions===null&&r.position===null)||
     (completeMetric(r.clicks)&&completeMetric(r.impressions)&&r.impressions>0&&Number.isFinite(r.position)&&r.position>0)),"core_data");
   unique.add(JSON.stringify([r.country,r.keyword,r.url]));
 }
 ensure(unique.size===11,"core_duplicate");
 const matched=payload.rows.filter(r=>r.impressions!==null).length;
 return {status:"verified",end,matched,noTargetRow:11-matched,sourceHash:payload.sourceHash};
}
async function run({now=new Date(),base=loop,write=false,api,command,dashboard=base===loop}={}){
 const {day,cutoff,eligible}=calendar(now);
 if(!eligible)return {day,status:"before_window"};
 const folder=path.join(base,"data",day),lock=path.join(base,"platform-sync.lock");
 fs.mkdirSync(folder,{recursive:true,mode:0o700});
 fs.mkdirSync(path.join(base,"quality"),{recursive:true,mode:0o700});
 try{fs.writeFileSync(lock,JSON.stringify({pid:process.pid,day,at:now.toISOString()}),{mode:0o600,flag:"wx"});}
 catch(e){if(e.code==="EEXIST")return {day,status:"locked"};throw e;}
 try{
  const file=path.join(folder,"platform-readback.json"),cache=path.join(base,"quality","keyword-readback.json");
  const prev=fs.existsSync(file)?read(file):null;
  const history=fs.existsSync(cache)?read(cache):[];
  const result={day,cutoff,started:now.toISOString(),status:"running",steps:{},issues:[],keywords:[],write,releaseAllowed:false,sendAllowed:false};
  const persist=()=>atomic(file,result);
  if(prev)atomic(path.join(folder,"platform-history-"+sha(JSON.stringify(prev)).slice(0,16)+".json"),prev);
  const issue=(name,reason)=>result.issues.push({id:name,code:"platform-readback",reason});
  const step=async(name,fn)=>{
   try{result.steps[name]=await fn();}catch(e){result.steps[name]={status:"unknown",issue:safe(e)};issue(name,safe(e));}
   persist();
  };
  let sources,final,meta;
  await step("local-gsc",async()=>{
   const report=read(path.join(folder,"keyword-library.json"));
   sources=checkSource(report,base,day,cutoff,now);
   final=report.end;result.final=final;
   return {status:final===cutoff?"verified":"pending-final",end:final,days:sources.length};
  });
  const readMeta=async()=>{
   const j=await api("/api/seo/analytics/import?"+new URLSearchParams({start:shift(final||cutoff,-27),end:cutoff}));
   ensure(Array.isArray(j.rows)&&j.rows.length>0,"metadata_unavailable");
   result.sources=inventory(j.rows,cutoff,final);meta=j.rows;
   return {status:"verified",at:new Date().toISOString()};
  };
  await step("metadata",readMeta);
  if(meta&&sources)await step("keywords",async()=>{
   const checkpoint=values=>{
    result.keywords=values;
    const state=new Map(history.map(p=>[p.date,p]));
    for(const row of values)state.set(row.date,row);
    atomic(cache,[...state.values()].slice(-120));persist();
   };
   const rows=await reconcileKeywords({days:sources,rows:meta,api,write,prior:history,onCheckpoint:checkpoint});
   const failed=rows.filter(i=>i.status!=="verified");
   failed.forEach(i=>issue(KIND+"-"+i.date,i.status));
   return {status:failed.length?"partial":"verified",checked:rows.length,added:rows.filter(i=>i.inserted).length};
  });
  // The source window is fixed. Repair only truly absent dates. Existing partial records
  // require the original workday review, never a blanket overwrite or a zero.
  const ledger=path.join(base,"quality","collector-operations.json");
  const invoke=collector(ledger,command,day);
  if(meta&&write) {
   for(const [d,scopes] of needsAnalytics(result.sources)){
    // Independently fence each country and data source. A timeout cannot be replayed
    // by supplying the same scope as part of a different subset on the next pass.
    for(const scope of scopes)await step("analytics-"+d+"-"+scope.split("/").slice(1).join("-"),async()=>
     invoke("analytics",d,["analytics","--start",d,"--end",d,"--scopes",scope]));
   }
   for(const d of result.sources["flatkey-traffic-summary-v1"].missing)
    await step("traffic-fill-"+d,async()=>invoke("traffic",d,[d]));
   await step("periods-before",()=>readPeriods(api,cutoff));
   const periods=result.steps["periods-before"].windows||[];
   if(periods.some(r=>r.status==="missing")&&!periods.some(r=>r.status==="unknown"))
    await step("periods-fill",async()=>invoke("traffic",cutoff,["--periods","--window-end",cutoff]));
   await step("rolling-before",()=>readRolling(api,cutoff));
   if(result.steps["rolling-before"].status==="missing")
    await step("rolling-fill",async()=>invoke("traffic",cutoff,["--rolling","--window-end",cutoff]));
   if(final&&result.sources["gsc-core-keyword-window"].missing.length)
    await step("core-fill",async()=>invoke("core",final,[final]));
  }
  // One daily path for the dashboard and the library, including weekends.
  // Keep independent evidence in a dated folder, outside sealed receipts.
  if(dashboard)await step("dashboard",async()=>{
    const ack=command("traffic",["--dashboard",write?"sync":"verify","--window-end",cutoff]);
    const file=ack.dashboard;
    ensure(file&&path.dirname(path.dirname(file))===path.join(folder,"dashboard-daily")&&
      path.basename(file)==="progress.json","dashboard_receipt");
    const report=read(file);
    ensure(report.cutoff===cutoff && report.finished && report.mode===(write?"sync":"verify"),"dashboard_scope");
    for(const item of report.issues)issue("dashboard-"+item.id,item.reason);
    ensure(report.sites.length===12&&report.periods.length===12&&report.queries.length===50,"dashboard_incomplete");
    return {status:report.status,cutoff,hash:sha(fs.readFileSync(file)),file,sites:report.sites,periods:report.periods,queries:report.queries,browserDay:report.browserDay};
  });
  // Run serially under the same collector lock, independently of Google Analytics.
  if(dashboard)await step("pagespeed",async()=>{
    const receipt=await require("./pagespeed-daily.cjs").run(["--day",day,...(write?[]:["--verify"])]);
    const folderRoot=path.join(base,"data");
    const report=require("./performance-review.cjs").review(folderRoot,day,write);
    if(receipt.status!=="verified")issue("pagespeed","missing_device");
    return {status:receipt.status,day,checkedAt:report.checkedAt,summary:{...receipt.summary,
      fieldAvailable:report.rows.filter(r=>r.field).length},hash:sha(JSON.stringify(report))};
  });
  await step("readback",readMeta);
  if(result.steps.readback.status!=="verified"){result.sources={};meta=null;}
  await step("core",async()=>{
   ensure(final,"source_unknown");
   const r=await api("/api/seo/analytics/import?"+new URLSearchParams({start:final,end:final,kind:"gsc-core-keyword-window"}));
   ensure(r.rows?.length===1&&r.rows[0].complete,"core_readback");
   return verifyCore(r.rows[0].payload,final);
  });
  await step("ga4-pages",async()=>{
   const days=[];
   const pageCache=path.join(base,"quality","page-readback.json");
   const prior=fs.existsSync(pageCache)?read(pageCache):[];
   for(const market of ["all",...markets])for(const date of dates(cutoff,7)){
    const kind=market==="all"?"ga4-pages":"ga4-pages:"+market;
    const observedAt=meta?.find(r=>r.kind===kind&&r.date===date)?.observedAt;
    const cached=prior.find(v=>reusablePage(v,observedAt,date,market));
    if(cached){days.push(cached);continue;}
    try{
     const r=await api("/api/seo/analytics/import?"+new URLSearchParams({start:date,end:date,kind}));
     days.push({...gaPageStatus(r.rows,date,market),observedAt:r.rows[0].observedAt});
    }catch(e){days.push({date,market,issue:safe(e)});}
   }
   atomic(pageCache,days);
   if(days.some(d=>!d.sessions))issue("ga4-page-sessions","unconfirmed");
   const registrations=days.filter(d=>d.registrations).length;
   return {status:days.every(d=>d.sessions&&d.registrations)?"verified":"partial",days,registrations,sessions:days.filter(d=>d.sessions).length};
  });
  await step("periods",async()=>{
   const before=result.steps["periods-before"];
   const status=before?.status==="verified"?before:await readPeriods(api,cutoff);
   for(const r of status.windows)if(r.issue)issue("period-"+r.end,r.issue);
   return status;
  });
  await step("rolling",async()=>{
   const before=result.steps["rolling-before"];
   const status=before?.status==="verified"?before:await readRolling(api,cutoff);
   if(status.issue)issue("rolling",status.issue);
   return status;
  });
  await step("market-ga4",async()=>{
   const days=[];
   for(const market of markets){
    try{
     const res=await api("/api/seo/analytics/import?"+new URLSearchParams({start:shift(cutoff,-6),end:cutoff,kind:"ga4-site:"+market,projection:"site-metrics"}));
     days.push(...gaSiteStatus(res.rows,cutoff,market));
    }catch(e){days.push(...gaSiteStatus([],cutoff,market));issue("ga4-site:"+market,safe(e));}
   }
   return {days,status:days.every(r=>!r.reason)?"verified":"partial",
     sessions:days.filter(r=>r.sessions!==null).length,registrations:days.filter(r=>r.registrations!==null).length};
  });
  await step("traffic",async()=>{
   const j=await api("/api/seo/traffic-summary?"+new URLSearchParams({start:shift(cutoff,-6),end:cutoff}));
   const rows=checkTraffic(j,cutoff),failed=rows.filter(r=>r.missing.length);
   failed.forEach(r=>issue("traffic-"+r.date,r.missing.join(",")));
   return {status:failed.length?"partial":"verified",rows};
  });
  for(const k of ["ga4-site","gsc-site"])await step(k,async()=>{
   const end=k==="ga4-site"?cutoff:final;
   ensure(end,"source_unknown");
   const r=await api("/api/seo/analytics/import?"+new URLSearchParams({start:shift(end,-6),end,kind:k,projection:"site-metrics"}));
   const ok=k==="ga4-site"?gaSiteStatus(r.rows,end,"all").every(row=>row.reason===null):
    dates(end,7).every(d=>r.rows.filter(row=>row.kind===k&&row.date===d&&row.complete&&row.payload?.date===d&&
    row.payload.property===PROPERTY&&!row.payload.country&&completeMetric(row.payload.clicks)&&completeMetric(row.payload.impressions)).length===1);
   ensure(ok,"metric_mismatch");
   return {status:"verified",end,hash:sha(JSON.stringify(r.rows))};
  });
  for(const [k,data] of Object.entries(result.sources||{}))if(!["verified","pending-final"].includes(data.status))issue(k,data.status);
  result.status=result.issues.length?"partial":"verified";result.finished=new Date().toISOString();
  if(prev?.steps?.readback?.status==="verified" && result.steps.readback.status!=="verified"){
    atomic(path.join(folder,"platform-readback-unavailable-"+sha(JSON.stringify(result)).slice(0,16)+".json"),result);
    atomic(file,prev);
  }else persist();
  return result;
 }finally{fs.unlinkSync(lock);}
}
function command(type,args){
 if(type==="core"){
  const dir=path.join(root,".local/seo-core-collection-20261214");
  const run=script=>{
   const r=spawnSync(process.execPath,[path.join(dir,script+".cjs"),"--current"],{cwd:root,encoding:"utf8",timeout:300000});
   ensure(!r.error&&r.status===0,"core_unconfirmed");
  };
  const file=path.join(dir,"core-gsc-live-source-current.json");
  const current=()=>fs.existsSync(file)&&read(file).rows?.length===11&&read(file).rows.every(r=>r.range?.end===args[0]&&r.result?.status===200);
  if(!current())run("read-core-gsc");
  ensure(current(),"core_date");
  run("check-gsc-target-pages");
  run("apply-core-gsc");
  return {status:"returned",receipt:sha(fs.readFileSync(file))};
 }
 const file=type==="analytics"?path.join(root,".local/seo-local-collector-runtime/local-collector.py"):path.join(__dirname,"traffic_reconcile.py");
 const r=spawnSync("python3",["-B",file,...args],{cwd:root,encoding:"utf8",timeout:1800000});
 ensure(!r.error&&r.status===0,r.status===75?"existing_lock":"collector_unconfirmed");
 return {status:"returned",receipt:sha(r.stdout),...(args[0]==="--dashboard"?{dashboard:r.stdout.trim().split("\n").at(-1)}:{})};
}
module.exports={collector,gaSiteStatus,readPeriods,readRolling,calendar,checkTraffic,inventory,reconcileKeywords,checkSource,run,sameDay,gaPageStatus,needsAnalytics,verifyCore,periodsFor};
if(require.main===module){
 if(process.argv.length!==3||!["--verify","--sync"].includes(process.argv[2]))throw Error("explicit_mode_required");
 const {api}=require(path.join(root,".local/seo-thursday-20261126/runtime.cjs"));
 run({write:process.argv[2]==="--sync",api,command}).then(r=>{
  console.log(JSON.stringify({day:r.day,cutoff:r.cutoff,final:r.final,status:r.status,issues:r.issues,steps:Object.keys(r.steps||{}),keywords:r.steps?.keywords}));
  if(r.status!=="verified")process.exitCode=2;
 }).catch(e=>{console.error(safe(e));process.exitCode=1});
}
