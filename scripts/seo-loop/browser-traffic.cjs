"use strict";
// Local, read-only browser evidence for the existing daily traffic collector.
// The original importers own any authorized writes. A successful lookup is
// never equivalent to a stored or verified production record.
const fs = require("node:fs"), path = require("node:path");
const {check, home, hash, ga4, lookup} = require("./browser-source.cjs");
const {validDay, shift, PROPERTY} = require("../lib/keyword-day.cjs");
const {create} = require("./browser-analytics.cjs");
const LA = "America/Los_Angeles", GA = "541304395";
const base = path.resolve(__dirname,"../../.local");
const hosts = ["flatkey.ai","www.flatkey.ai","console.flatkey.ai"];
const groups = ["home","blog","models","gpu","prompts","modelDetail","blogArticle"];
const pairs = ["totalSessions","organicSessions"];
const scalars = [...pairs,"totalRegistrations","organicRegistrations"];
const exact = (fieldName,value)=>({filter:{fieldName,stringFilter:{matchType:"EXACT",value,caseSensitive:true}}});
const hostFilter = {filter:{fieldName:"hostName",inListFilter:{values:hosts,caseSensitive:false}}};
const organic = exact("sessionDefaultChannelGroup","Organic Search");
function intervalJobs(start,end,rolling=false) {
  const session=[hostFilter,exact("eventName","session_start")];
  const signup=[exact("eventName","sign_up_success")];
  // The rolling report uses session channel and entry hosts. The first-user
  // registration report is property-wide and does not use the signup hostname.
  const selections=rolling ? [["sessions","sessions",[organic,hostFilter]]] : [
    ["totalSessions","sessions",session],["organicSessions","sessions",[...session,organic]],
    ["totalRegistrations","totalUsers",signup],
    ["organicRegistrations","totalUsers",[...signup,exact("firstUserPrimaryChannelGroup","Organic Search")]]];
  return selections.map(([key,metric,expressions])=>({key,metric,request:{
    dateRanges:[{startDate:start,endDate:end}],metrics:[{name:metric}],
    dimensionFilter:{andGroup:{expressions}},keepEmptyRows:true,limit:"1",
    ...(!rolling?{metricAggregations:["TOTAL"]}:{})
  }}));
}
function dailyJobs(day) {
  // Only reuse the pure route definitions of the installed reporting runtime.
  const runtime=path.join(base,"seo-local-collector-runtime");
  require(path.join(runtime,"scripts/server-seo-report-scalars.cjs")).bootstrap();
  const lib=name=>require(path.join(runtime,"src/lib",name+".ts"));
  const definitions={pillars:lib("weekly-page-visitors").PILLAR_PAGE_GROUPS,
    pageGroups:lib("daily-seo-page-groups").DAILY_SEO_PAGE_GROUPS,entryHosts:hosts};
  const {trafficJobs}=require(path.join(runtime,"scripts/server-seo-traffic-summary.cjs"));
  const jobs=trafficJobs(day,definitions,new Date());
  const expected=new Set([...scalars,...groups.flatMap(g=>pairs.map(k=>g+"."+k))]);
  for(const j of jobs)check(expected.delete(j.module?j.module+"."+j.key:j.key),"module_definition_changed");
  check(!expected.size,"module_definition_changed");
  return jobs;
}
function coreTargets(){
  const quarter=path.join(base,"seo-quarter-full-pool-20261127");
  require(path.join(quarter,"tests/register-ui-modules.cjs"));
  return require(path.join(quarter,"src/lib/seo-quarter-targets.ts")).closeoutCoreKeywords;
}
function capture({mode,end,root=home,scope,periods,targets,jobs}) {
  check(validDay(end),"browser_period");
  const report={source:"browser-export",mode,end,timezone:LA,releaseAllowed:false,sendAllowed:false,
    productionWrite:false,paidRequests:0,rows:[],missing:[]};
  function observe(id,fn) {
    try { report.rows.push({id,...fn()}); }
    catch(e) {report.missing.push({id,reason:/^[a-z0-9_-]{1,60}$/.test(e.message)?e.message:"incomplete_browser_report"});}
  }
  function readScalar(job,start,end) {
    const id=[start,end,job.module||"site",job.key].join("/");
    observe(id,()=>{
      const res=ga4(GA,job.request,root);
      check(res.rowCount===1&&res.metadata.timeZone===LA&&!res.dimensionHeaders.length&&
        res.metricHeaders.length===1&&res.metricHeaders[0].name===job.metric,"browser_scalar_scope");
      const value=Number(res.rows[0].metricValues[0].value);
      check(Number.isSafeInteger(value)&&value>=0,"browser_scalar_value");
      return {start,end,group:job.module||"site",key:job.key,value,
        observedAt:res.observedAt,sourceHash:res.sourceHash};
    });
  }
  if(mode==="day")for(const j of jobs||dailyJobs(end))readScalar(j,end,end);
  else if(mode==="periods"||mode==="rolling") {
    const windows=mode==="rolling"?[{start:shift(end,-6),end}]:
      (periods||require("./platform-sync.cjs").periodsFor(end));
    check(windows.length>0&&windows.every(w=>validDay(w.start)&&validDay(w.end)&&w.start<=w.end&&w.end<=end),"browser_period");
    for(const w of windows)for(const j of intervalJobs(w.start,w.end,mode==="rolling"))readScalar(j,w.start,w.end);
  } else if(mode==="analytics"){
    const market=scope?.match(/^flatkey\.ai\/(all|US|ES|BR|JP)\/(GA4|GSC)$/);
    check(market,"browser_scope_mismatch");
    const country=market[1]==="all"?undefined:market[1];
    const reader=create(root),opts={property:PROPERTY,country},window={start:end,end};
    report.scope=scope;
    if(market[2]==="GA4"){
      observe("site",()=>reader.fetchGa4SiteSessions(window,GA,LA,country));
      observe("registration",()=>reader.fetchGa4RegistrationRows(window,country));
      observe("pages",()=>reader.fetchGa4SitePages(window,GA,LA,country));
    } else {
      observe("site",()=>reader.fetchGscDateCoverage(end,end,{...opts,aggregation:"byProperty"})[end]);
      observe("pages",()=>{
        const page=reader.fetchGscDailyPages(end,opts);
        check(page.state==="final","page_totals_mismatch");
        return page;
      });
      observe("page-queries",()=>reader.fetchGscDailyPageQueries(end,opts));
    }
  } else if(mode==="core") {
    const list=targets||coreTargets(),start=shift(end,-27);
    check(list.length===11&&new Set(list.map(t=>JSON.stringify([t.country,t.keyword,t.path]))).size===11,"core_scope");
    for(const t of list) {
      const url="https://flatkey.ai"+t.path;
      check(/^[A-Z]{2}$/.test(t.country)&&/^\/(?!\/)/.test(t.path)&&t.keyword.trim(),"core_scope");
      observe([t.country,t.keyword,url].join("|"),()=>{
        const doc=lookup({provider:"gsc",property:PROPERTY,type:"web",state:"final",start,end,
          aggregation:"byPage",dimensions:["page"],metrics:["clicks","impressions","position"],
          country:t.country,query:t.keyword},root);
        const found=doc.rows.find(r=>r[0]===url);
        return {country:t.country,keyword:t.keyword,url,start,end,sourceHash:doc.ref,observedAt:doc.observedAt,
          clicks:found?.[1]??null,impressions:found?.[2]??null,position:found?.[3]??null,
          otherPages:doc.rows.filter(r=>r[0]!==url)};
      });
    }
  } else throw Error("invalid_browser_mode");
  for(const r of report.rows.filter(r=>r.key==="totalSessions"||r.key==="totalRegistrations")) {
    const other=report.rows.find(o=>o.key===r.key.replace("total","organic")&&o.group===r.group&&o.start===r.start&&o.end===r.end);
    if(other&&other.value>r.value)report.missing.push({id:other.id,reason:"browser_metric_conflict"});
  }
  report.status=report.missing.length?"partial":"source-ready";
  return report;
}
function prepare(kind,args,folder,root=home){
  let opts;
  if(kind==="core"&&args.length===1)opts={mode:"core",end:args[0]};
  else if(kind==="analytics"&&args.length===7&&args[0]==="analytics"&&args[1]==="--start"&&
    args[3]==="--end"&&args[2]===args[4]&&args[5]==="--scopes")opts={mode:kind,end:args[4],scope:args[6]};
  else if(kind==="traffic"&&args.length===1)opts={mode:"day",end:args[0]};
  else if(kind==="traffic"&&args.length===3&&["--periods","--rolling"].includes(args[0])&&
    args[1]==="--window-end")opts={mode:args[0].slice(2),end:args[2]};
  check(opts,"invalid_browser_mode");
  const doc=capture({...opts,root}), bytes=Buffer.from(JSON.stringify(doc));
  const receipt=hash(bytes),dest=path.join(folder,"browser-traffic",receipt+".json");
  fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
  try {fs.writeFileSync(dest,bytes,{mode:0o600,flag:"wx"});} catch(e){if(e.code!=="EEXIST")throw e;}
  check(fs.lstatSync(dest).isFile()&&hash(fs.readFileSync(dest))===receipt,"browser_evidence_conflict");
  return {status:doc.status,receipt,rows:doc.rows.length,missing:doc.missing,productionWrite:false};
}
module.exports={capture,prepare,intervalJobs,dailyJobs};
if(require.main===module) {
  const [folder,...args]=process.argv.slice(2);
  check(path.isAbsolute(folder)&&path.resolve(folder).startsWith(path.join(base,"seo-rank-loop","data")+path.sep));
  const result=prepare("traffic",args,folder);
  console.log(JSON.stringify(result));
  if(result.status!=="source-ready")process.exitCode=2;
}
