"use strict";
// Private browser exports only. No OAuth, remote collector, or other network fallback.
const fs = require("node:fs"), path = require("node:path");
const {createHash} = require("node:crypto");
const {isDeepStrictEqual: same} = require("node:util");
const {PROPERTY, validDay, shift} = require("../lib/keyword-day.cjs");
const home = path.resolve(__dirname, "../../.local/seo-rank-loop/browser-sources");
const la = "America/Los_Angeles", bj = "Asia/Shanghai";
const sites = [
  ["flatkey.ai", PROPERTY, "541304395", la],
  ["mochichatbot.com", "sc-domain:mochichatbot.com", "561876347", la],
  ["jev-llm.com", "sc-domain:jev-llm.com", "555043733", la],
  ["rackrate.org", "https://rackrate.org/", "558899190", bj],
  ["modelfit.cc", "https://modelfit.cc/", "558978062", bj],
  ["rougecue.org", "sc-domain:rougecue.org", "565596386", la],
];
const codes = {US:"usa",ES:"esp",BR:"bra",JP:"jpn"};
const countryCodes={...codes,SG:"sgp"};
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const clean = obj => Array.isArray(obj) ? obj.map(clean) : obj && typeof obj==="object" ?
  Object.fromEntries(Object.keys(obj).sort().filter(k=>obj[k]!==undefined).map(k=>[k,clean(obj[k])])) : obj;
const encode = obj => JSON.stringify(clean(obj));
const check = (pass, reason="invalid_browser_report") => { if (!pass) throw Error(reason); };
const count = n => Number.isSafeInteger(n) && n>=0;
const on = (time, zone) => new Intl.DateTimeFormat("en-CA",{timeZone:zone}).format(new Date(time));
const digest = s=>typeof s==="string" && /^[a-f0-9]{64}$/.test(s);
function privateRoot(root) {
  const folder=path.resolve(root);
  check(!fs.existsSync(folder)||!fs.lstatSync(folder).isSymbolicLink(),"unsafe_browser_export");
  return fs.existsSync(folder)?fs.realpathSync(folder):folder;
}
function open(file, expected) {
  if (!fs.existsSync(file)) throw Error("missing_browser_export");
  const st=fs.lstatSync(file);
  check(st.isFile() && fs.realpathSync(file)===file && st.size>0 && st.size<=64_000_000, "unsafe_browser_export");
  const raw=fs.readFileSync(file);
  if (expected!==undefined) check(digest(expected) && hash(raw)===expected, "browser_export_changed");
  return raw;
}
function save(file, raw) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  check(fs.realpathSync(path.dirname(file))===path.dirname(file),"unsafe_browser_export");
  try {fs.writeFileSync(file,raw,{mode:0o600,flag:"wx",flush:true});}
  catch (e) {if (e.code!=="EEXIST") throw e;}
  check(open(file).equals(Buffer.from(raw)),"browser_evidence_conflict");
}
function dateRange(start,end) {
  check(validDay(start)&&validDay(end)&&start<=end&&shift(start,365)>=end,"browser_period");
  const out=[];
  for(let d=start;d<=end;d=shift(d,1))out.push(d);
  return out;
}
function belongs(url,site) {
  const u=new URL(url);
  check(typeof url==="string"&&![...url].some(c=>c<=" "||c==="\\")&&!u.username&&!u.password&&!u.port&&["http:","https:"].includes(u.protocol)&&
        (site[1].startsWith("https://") ? url.startsWith(site[1]) : u.hostname===site[0]||u.hostname.endsWith("."+site[0])),
        "browser_wrong_property");
}
function marketDay(property, market, day, root=home) {
  root=privateRoot(root);
  const site=sites.find(s=>s[1]===property);
  check(site && Object.hasOwn(codes,market) && validDay(day));
  const key=hash([property,market,day].join("|"));
  const ref=JSON.parse(open(path.join(root,"market-days",key+".json")));
  check(digest(ref.digest));
  const doc=JSON.parse(open(path.join(root,"reports",ref.digest+".json"),ref.digest));
  check(doc.schema==="gsc-browser-day-v1"&&doc.source==="Google Search Console browser UI"&&
    doc.type==="web"&&doc.property===property&&doc.date===day&&doc.market===market&&doc.country===codes[market]&&
    doc.timeZone===la&&Date.parse(doc.observedAt)<=Date.now()&&day<on(doc.observedAt,la)&&
    digest(doc.sourceHash)&&doc.releaseAllowed===false&&doc.pageQueryAvailable===false&&
    Array.isArray(doc.pages)&&Array.isArray(doc.queries)&&
    doc.pages.length>0&&doc.pages.length<1000&&doc.queryCapped===(doc.queries.length>=1000));
  open(path.join(root,"raw",doc.sourceHash+".zip"),doc.sourceHash);
  const url=new URL(doc.sourceUrl);
  const selected={resource_id:property,country:codes[market],time_granularity:"DAY",
    start_date:day.replaceAll("-",""),end_date:day.replaceAll("-",""),breakdown:"page"};
  check(url.origin==="https://search.google.com"&&!url.username&&!url.password&&!url.hash&&
    url.pathname==="/search-console/performance/search-analytics"&&url.searchParams.size===6&&
    same(Object.fromEntries(url.searchParams),selected),"browser_ui_filters");
  for (const table of [doc.pages,doc.queries]) {
    const keys=new Set();
    for (const [key,c,i,p] of table) {
      check(typeof key==="string"&&key.trim()&&!keys.has(key)&&count(c)&&count(i)&&i>=c&&i>0&&p>0&&Number.isFinite(p));
      keys.add(key);
      if(table===doc.pages)belongs(key,site);
    }
  }
  check(same(doc.pageView,[1,2].map(i=>doc.pages.reduce((a,r)=>a+r[i],0)))&&
    doc.site.length===3&&count(doc.site[0])&&count(doc.site[1])&&doc.site[1]>0&&doc.site[0]<=doc.site[1]&&
    Number.isFinite(doc.site[2])&&doc.site[2]>0);
  return doc;
}
function verifyWebSelection(url,scope,labels={}) {
  const params=url.searchParams;
  check(!url.hash&&url.pathname==="/search-console/performance/search-analytics"&&
    params.size===new Set(params.keys()).size&&params.get("start_date")===scope.start.replaceAll("-","")&&
    params.get("end_date")===scope.end.replaceAll("-","")&&
    (!params.has("search_type")||params.get("search_type")==="WEB")&&
    (!params.has("time_granularity")||params.get("time_granularity")==="DAY"),"browser_ui_dates");
  const exact=Object.create(null);
  function set(dimension,expression,operator="equals") {
    check(["page","country","query","device"].includes(dimension)&&
      ["equals","includingRegex"].includes(operator)&&typeof expression==="string"&&
      expression.trim()&&!/[\r\n]/.test(expression)&&!expression.includes("\0"),"browser_ui_filters");
    const text=["query","page"].includes(dimension);
    check(text||operator==="equals","browser_ui_filters");
    if(dimension==="page"&&operator==="equals")
      belongs(expression,sites.find(s=>s[1]===scope.property));
    if(dimension==="country")check(/^[a-z]{3}$/.test(expression),"browser_country");
    // GSC's current UI uses ! for exact matches and ~ for RE2 matches.
    // A literal star at the start of a query remains part of that query.
    const value=(text?(operator==="equals"?"!":"~"):"")+expression;
    check(!Object.hasOwn(exact,dimension)||exact[dimension]===value,"browser_ui_filters");
    exact[dimension]=value;
  }
  for(const [dim,label] of Object.entries(labels))set(dim,label);
  if(scope.country) {
    check(Object.hasOwn(countryCodes,scope.country),"browser_country");
    set("country",countryCodes[scope.country]);
  }
  if(scope.query!==undefined)set("query",scope.query);
  for(const group of scope.filters||[]) {
    check((!group.groupType||group.groupType==="and")&&Array.isArray(group.filters),"browser_ui_filters");
    for(const filter of group.filters) {
      const {dimension,expression,operator}=filter;
      set(dimension,expression,operator);
    }
  }
  for(const key of params.keys())check(["resource_id","start_date","end_date","time_granularity","breakdown","search_type"].includes(key)||
    Object.hasOwn(exact,key),"browser_ui_filters");
  for(const [key,value] of Object.entries(exact))check(params.get(key)===value,"browser_ui_filters");
  const dim=scope.dimensions.at(-1);
  if(dim&&dim!=="date")check((params.get("breakdown")||"query")===dim,"browser_ui_breakdown");
  return exact;
}
function verifyCapture(doc,root) {
  // Independently retain the UI's selected filters, dates, raw table and row
  // count. A hash of a request or the link alone cannot attest a selection.
  check(digest(doc.captureHash),"browser_capture_missing");
  const original=JSON.parse(open(path.join(root,"captures",doc.captureHash+".json"),doc.captureHash));
  check(original.sourceUrl===doc.sourceUrl&&original.observedAt===doc.observedAt&&
    original.timeZone===doc.timeZone&&same(original.selection,doc.scope)&&
    original.method==="browser-ui"&&typeof original.visibleFilters==="string"&&
    original.visibleFilters.trim().length>=4,"browser_capture_scope");
  if(doc.scope.provider==="inspection"){
    check(original.visibleEvidence===doc.visibleEvidence&&same(original.result,doc.result),"browser_inspection");
    return;
  }
  check(original.complete===true&&original.truncated===false&&original.thresholded===false&&
    original.sampled===false&&original.otherRow===false&&
    same(original.rows,doc.rows)&&same(original.headers,doc.headers)&&
    original.visibleRows===doc.visibleRows&&original.availablePercent===100&&
    same(original.partitions,doc.partitions)&&original.finalThrough===doc.finalThrough,"browser_capture_rows");
  const parts=doc.partitions||[];
  if(parts.length) {
    const dim=doc.scope.dimensions.slice(0,-1);
    const byKey=new Map();
    for(const row of doc.rows) {
      const key=encode(row.slice(0,dim.length));
      if(!byKey.has(key))byKey.set(key,[]);
      byKey.get(key).push(row.slice(dim.length));
    }
    for(const part of parts){
      const detail=JSON.parse(open(path.join(root,"captures",part.sourceHash+".json"),part.sourceHash));
      check(detail.method==="browser-ui"&&detail.sourceUrl===part.sourceUrl&&
        detail.timeZone===doc.timeZone&&typeof detail.visibleFilters==="string"&&detail.visibleFilters.trim().length>=4&&
        detail.observedAt===part.observedAt&&Date.parse(detail.observedAt)<=Date.parse(doc.observedAt)&&
        doc.scope.end<on(detail.observedAt,la)&&
        detail.visibleRows===part.visibleRows&&detail.finalThrough===doc.scope.end&&
        detail.availablePercent===100&&detail.truncated===false&&same(detail.rows,byKey.get(encode(part.labels)))&&
        same(detail.headers,["query",...doc.scope.metrics]),"browser_partition_unbound");
    }
  }
}
// A capture describes one selected UI table. Values are the visible dimension
// labels followed by the unrounded values exported for its selected metrics.
// Grouped GSC cross-tabs require evidence for each filtered detail table.
function validate(doc,scope,now=Date.now()) {
  check(doc?.schema==="seo-browser-table-v1" && doc.releaseAllowed===false && same(doc.scope,clean(scope)),
    "browser_scope_mismatch");
  const {provider,property,start,end,dimensions,metrics}=scope;
  const ga=provider==="ga4",gsc=provider==="gsc";
  const site=sites.find(s=>s[ga?2:1]===property);
  check(site&&(ga||gsc||provider==="inspection"),"browser_wrong_property");
  const url=new URL(doc.sourceUrl);
  check(url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&
        (ga ? url.hostname==="analytics.google.com"&&url.pathname==="/analytics/web/"&&
          new RegExp("^#/(?:analysis/)?a[0-9]+p"+property+"(?:/|$)").test(url.hash) :
          url.hostname==="search.google.com"&&url.pathname.startsWith("/search-console/")&&
          url.searchParams.get("resource_id")===property),"browser_wrong_property");
  check(typeof doc.observedAt==="string"&&Date.parse(doc.observedAt)<=now&&
    new Date(doc.observedAt).toISOString()===doc.observedAt&&
    doc.timeZone===(ga?site[3]:la),"browser_clock");
  if(provider==="inspection") {
    belongs(scope.inspectionUrl,site);
    check(validDay(scope.day)&&on(doc.observedAt,bj)===scope.day&&url.pathname.includes("inspect")&&doc.inspectionUrl===scope.inspectionUrl&&
      doc.result&&typeof doc.result.verdict==="string"&&doc.result.verdict&&typeof doc.result.coverageState==="string"&&doc.result.coverageState&&
      typeof doc.visibleEvidence==="string"&&doc.visibleEvidence.includes(scope.inspectionUrl),"browser_inspection");
    return doc;
  }
  const days=dateRange(start,end);
  check(end<on(doc.observedAt,doc.timeZone)&&doc.complete===true&&doc.truncated===false&&
    doc.thresholded===false && doc.sampled===false && doc.otherRow===false&&
    doc.availablePercent===100&&Array.isArray(doc.rows)&&doc.rows.length>0&&doc.rows.length===doc.visibleRows&&
    Array.isArray(dimensions)&&Array.isArray(metrics)&&metrics.length>0,"browser_partial");
  const names=new Set([...dimensions,...metrics]);
  check(names.size===dimensions.length+metrics.length&&names.size>0&&
        same(doc.headers,[...dimensions,...metrics]),"browser_columns");
  if(ga){
    check(!scope.country||Object.hasOwn(codes,scope.country),"browser_country");
    if(scope.request){
      const q=scope.request;
      check(same(q.dateRanges,[{startDate:start,endDate:end}])&&same(dimensions,(q.dimensions||[]).map(x=>x.name))&&
        same(metrics,q.metrics.map(x=>x.name)),"browser_scope_mismatch");
    }
    if(scope.reportingZone)check(scope.reportingZone===la&&
      new Date(scope.intervalStart).getTime()<Date.parse(scope.intervalEnd)&&
      Date.parse(doc.observedAt)>=Date.parse(scope.intervalEnd)&&
      on(scope.intervalStart,la)===start&&on(Date.parse(scope.intervalEnd)-1,la)===end&&
      [scope.intervalStart,scope.intervalEnd].every(t=>new Intl.DateTimeFormat("en-GB",
        {timeZone:la,hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(new Date(t))==="00:00:00"),"browser_interval");
  }
  let selected;
  if (gsc) {
    selected=verifyWebSelection(url,scope);
    check(scope.type==="web"&&scope.state==="final"&&doc.finalThrough===end&&
      ["byProperty","byPage"].includes(scope.aggregation)&&same(metrics,["clicks","impressions","position"])&&
      dimensions.every(x=>["date","country","device","query","page"].includes(x))&&
      (scope.aggregation==="byPage"||(!dimensions.includes("page")&&!selected.page)),"invalid_browser_aggregation");
    if (dimensions.length>1) {
      check(["country,query","page,query","country,page,query"].includes(dimensions.join(","))&&
            Array.isArray(doc.partitions)&&doc.partitions.length>0&&
            doc.partitionCount===doc.partitions.length&&doc.allPartitionsVisible===true,"browser_cross_tab_missing");
      const parts=new Map();
      const sources=new Set();
      for (const part of doc.partitions) {
        const k=encode(part.labels);
        check(Array.isArray(part.labels)&&part.labels.length===dimensions.length-1&&!parts.has(k)&&
          count(part.visibleRows)&&part.visibleRows>0&&part.visibleRows<1000&&digest(part.sourceHash)&&
          !sources.has(part.sourceHash)&&typeof part.sourceUrl==="string","browser_partition");
        const u=new URL(part.sourceUrl);
        check(!u.username&&!u.password&&u.origin===url.origin&&u.searchParams.get("resource_id")===property,
          "browser_wrong_property");
        verifyWebSelection(u,scope,Object.fromEntries(part.labels.map((v,i)=>[dimensions[i],v])));
        sources.add(part.sourceHash);
        parts.set(k,part.visibleRows);
      }
      for(const row of doc.rows) {
        const k=encode(row.slice(0,dimensions.length-1));
        check(parts.has(k)&&parts.get(k)>0,"browser_partition");
        parts.set(k,parts.get(k)-1);
      }
      check([...parts.values()].every(n=>n===0),"browser_partition");
    } else check(doc.visibleRows<1000&&doc.partitions===undefined,"browser_row_cap");
  }
  const seen=new Set();
  for(const row of doc.rows) {
    check(Array.isArray(row)&&row.length===names.size,"browser_columns");
    const labels=row.slice(0,dimensions.length),key=encode(labels);
    check(!seen.has(key),"duplicate_browser_row");
    seen.add(key);
    for (const [i,label] of labels.entries()) {
      check(typeof label==="string"&&label.trim()&&!["(other)","(其他)"].includes(label),"browser_dimension");
      const dim=dimensions[i];
      if(gsc&&selected[dim]&&!selected[dim].startsWith("~")){
        check(selected[dim]===(["query","page"].includes(dim)?"!":"")+label,"browser_filtered_row");
      }
      if(dim==="date")check(days.includes(ga?label.replace(/^(\d{4})(\d\d)(\d\d)$/,"$1-$2-$3"):label)&&
        (!ga||/^\d{8}$/.test(label)),"browser_wrong_day");
      if(dim==="page")belongs(label,site);
      if(dim==="country")check(/^[a-z]{3}$/.test(label)&&(!scope.country||countryCodes[scope.country]===label),"browser_country");
      if(dim==="countryId")check(/^[A-Z]{2}$/.test(label)&&(!scope.country||scope.country===label),"browser_country");
      if(dim==="pagePath"||dim==="landingPage")check(/^\/(?!\/)/.test(label)||label==="(not set)","browser_path");
      if(dim==="hostName")check(label===site[0]||label==="www."+site[0]||site[0]==="flatkey.ai"&&label==="console.flatkey.ai","browser_host");
    }
    const values=row.slice(dimensions.length);
    for (const [i,value] of values.entries())check(metrics[i]==="position"?Number.isFinite(value)&&value>0:count(value),"browser_metric");
    if(gsc)check(values[0]<=values[1]&&values[1]>0,"browser_metric");
  }
  if(dimensions.length===1&&dimensions[0]==="date")check(seen.size===days.length,"browser_missing_dates");
  return doc;
}
function archive(file,root=home,captureFile) {
  root=privateRoot(root);
  const raw=open(path.resolve(file)),doc=JSON.parse(raw);
  validate(doc,doc.scope);
  const ref=hash(raw);
  if(captureFile) {
    const bytes=open(path.resolve(captureFile),doc.captureHash);
    save(path.join(root,"captures",hash(bytes)+".json"),bytes);
    for(const part of doc.partitions||[]){
      const name=part.sourceHash+".json";
      save(path.join(root,"captures",name),open(path.resolve(path.dirname(captureFile),name),part.sourceHash));
    }
  }
  verifyCapture(doc,root);
  save(path.join(root,"tables",ref+".json"),raw);
  const key=hash(encode(doc.scope));
  save(path.join(root,"index",key+".json"),encode({ref}));
  return {key,ref,releaseAllowed:false};
}
function lookup(scope,root=home) {
  root=privateRoot(root);
  const key=hash(encode(scope)),file=path.join(root,"index",key+".json");
  if(!fs.existsSync(file)) {
    // This is a list of missing selections for the original browser operator.
    // It never dispatches any work or reserves an operation ID.
    save(path.join(root,"needed",key+".json"),encode({scope,releaseAllowed:false}));
    throw Error("missing_browser_export");
  }
  const {ref}=JSON.parse(open(file));
  check(digest(ref));
  const doc=validate(JSON.parse(open(path.join(root,"tables",ref+".json"),ref)),scope);
  verifyCapture(doc,root);
  return {...doc,ref};
}
function ga4(property,body,root=home) {
  check(body.dateRanges.length===1);
  const [{startDate:start,endDate:end}]=body.dateRanges;
  const dimensions=(body.dimensions||[]).map(h=>h.name),metrics=body.metrics.map(h=>h.name);
  const doc=lookup({provider:"ga4",property,start,end,dimensions,metrics,request:body},root);
  return {source:"browser-export",sourceHash:doc.ref,observedAt:doc.observedAt,
    metadata:{timeZone:doc.timeZone},rowCount:doc.rows.length,
    dimensionHeaders:dimensions.map(name=>({name})),metricHeaders:metrics.map(name=>({name})),
    rows:doc.rows.map(r=>({dimensionValues:r.slice(0,dimensions.length).map(value=>({value})),
      metricValues:r.slice(dimensions.length).map(n=>({value:String(n)}))}))};
}
function gsc(property,request,root=home) {
  const {startDate:start,endDate:end,type,dataState:state,aggregationType:aggregation,dimensions,
    dimensionFilterGroups:filters=[],rowLimit:limit,startRow:offset=0}=request;
  check(count(limit)&&limit>0&&count(offset)&&offset%limit===0);
  const doc=lookup({provider:"gsc",property,start,end,type,state,aggregation,dimensions,filters,
    metrics:["clicks","impressions","position"]},root);
  check(doc.rows.length<50000,"browser_row_cap");
  return {source:"browser-export",sourceHash:doc.ref,observedAt:doc.observedAt,responseAggregationType:aggregation,
    rows:doc.rows.slice(offset,offset+limit).map(r=>{
      const [clicks,impressions,position]=r.slice(dimensions.length);
      return {keys:r.slice(0,dimensions.length),clicks,impressions,position,ctr:clicks/impressions};
    })};
}
function inspection(req,day,root=home) {
  const scope={provider:"inspection",property:req.siteUrl,inspectionUrl:req.inspectionUrl,day};
  const doc=lookup(scope,root);
  check(on(doc.observedAt,bj)===day,"browser_wrong_day");
  return {property:req.siteUrl,inspectionUrl:req.inspectionUrl,source:"browser-export",sourceHash:doc.ref,
    observedAt:doc.observedAt,status:"browser-observed",result:doc.result};
}
module.exports={archive,lookup,marketDay,validate,dateRange,ga4,gsc,inspection,home,hash,open,save,encode,check,codes};
if(require.main===module) {
  const [mode,file,capture]=process.argv.slice(2);
  check(mode==="--record"&&file,"expected_browser_file");
  console.log(JSON.stringify(archive(file,home,capture)));
}
