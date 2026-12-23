"use strict";
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const {shift,validDay}=require("../lib/keyword-day.cjs");
const digest=value=>crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const count=n=>Number.isSafeInteger(n)&&n>=0;
const days=(start,end)=>Array.from({length:1+(Date.parse(end)-Date.parse(start))/86400000},(_,i)=>shift(start,i));
function dashboardWindows(end){
  if(!validDay(end))throw Error("invalid_cutoff");
  const start=shift(end,-((new Date(end).getUTCDay()+2)%7));
  return [{start,end},{start:shift(start,-7),end:shift(end,-7)}];
}
function inspectSite(rows,site,kind,dates){
  const key=kind+(site.domain==="flatkey.ai"?"":":"+site.domain);
  const missing=[],partial=[];
  for(const date of dates){
    const found=rows.filter(r=>r.kind===key&&r.date===date);
    if(!found.length){missing.push(date);continue;}
    const p=found[0].payload;
    if(found.length!==1||p?.date!==date||p.kind!==kind||p.country||
        !(kind==="gsc-site"?p.property===site.gsc&&p.complete&&found[0].complete&&count(p.clicks)&&count(p.impressions)&&
          (!p.impressions||Number.isFinite(p.position)&&p.position>0):
          p.property===site.ga4&&p.scope==="session-organic-search"&&count(p.sessions)&&
          (site.domain!=="flatkey.ai"||p.hostScope==="production-hosts-v1")))partial.push(date);
  }
  return {site:site.domain,kind,missing,partial,expected:dates.length,received:dates.length-missing.length-partial.length};
}
async function pool(items,task){
  const pending=items.slice();
  await Promise.all(Array.from({length:Math.min(6,pending.length)},async()=>{
    while(pending.length)await task(pending.shift());
  }));
}
async function main(){
  const [end,out,mode]=process.argv.slice(2);
  const ranges=dashboardWindows(end), write=mode==="sync";
  if(!path.isAbsolute(out)||!["sync","verify"].includes(mode))throw Error("invalid_arguments");
  const root=path.resolve(__dirname,"../.."), runtime=path.join(root,".local/seo-local-collector-runtime");
  require(runtime+"/scripts/server-seo-report-scalars.cjs").bootstrap();
  const {CLUSTER_SITES}=require(runtime+"/src/lib/seo-cluster-sites.ts");
  const {seoAcquisitionSites,seoAcquisitionFilters}=require(runtime+"/src/lib/seo-earned-acquisition.ts");
  const {acquisitionPeriodSchema}=require(runtime+"/src/lib/seo-acquisition-period.ts");
  const {analyticsObservationSchema}=require(runtime+"/src/lib/seo-analytics.ts");
  const {fetchGa4AcquisitionPeriod,fetchGa4SiteSessions,fetchGscDateCoverage,fetchGscDailyPageQueries,
    fetchGscDailyPages}=require("./browser-analytics.cjs").create();
  const {reportDayStart}=require(runtime+"/src/lib/seo-report-time.cjs");
  const sites=[{domain:"flatkey.ai",ga4:"541304395",gsc:"sc-domain:flatkey.ai"},...CLUSTER_SITES];
  const stamp=new Date().toISOString(), start=shift(end,-27), dates=days(start,end);
  const state={newSource:"browser-export",cutoff:end,started:stamp,mode,releaseAllowed:false,sendAllowed:false,ranges,sites:[],periods:[],queries:[],issues:[],writes:[]};
  const save=()=>{fs.writeFileSync(out+"/progress.tmp",JSON.stringify(state,null,2));fs.renameSync(out+"/progress.tmp",out+"/progress.json");};
  const issue=(id,reason)=>state.issues.push({id,code:"platform-readback",reason});
  const step=async(id,fn)=>{try{await fn();}catch(e){issue(id,/^[a-z0-9_-]{1,60}$/.test(e.message)?e.message:"unavailable");}save();};
  const endpoint="/api/seo/analytics/import",acquisition="/api/seo/acquisition-period";
  const api=async(route,params,body)=>{
    const res=await fetch("https://flatkey-seo-roadmap.vercel.app"+route+(params?"?"+new URLSearchParams(params):""),{
      method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(45000),
      headers:{...(body && route===endpoint && !body.action?{"if-none-match":"*"}:{}),authorization:"Bearer "+process.env.SEO_IMPORT_TOKEN,"content-type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    if(!res.ok)throw Error("platform_"+res.status);
    return res.json();
  };
  // Persistent per-destination intent. A timeout is reconciled by GET only,
  // including when another invocation changes its date or batching.
  const ledger=path.join(root,".local/seo-rank-loop/quality/dashboard-operations");
  if(write)fs.mkdirSync(ledger,{recursive:true,mode:0o700});
  async function insert(route,key,record,verify){
    const file=path.join(ledger,digest([route,key])+".json");
    const receipt={key,started:new Date().toISOString(),hash:digest(record)};
    if(!write||fs.existsSync(file))throw Error("reconcile_original_write");
    fs.writeFileSync(file,JSON.stringify(receipt),{flag:"wx",mode:0o600});
    fs.writeFileSync(out+"/"+receipt.hash+".json",JSON.stringify(record),{mode:0o600});
    try{await api(route,null,record);}catch{ /* GET is authoritative even on timeout. */ }
    if(!await verify())throw Error("readback_mismatch");
    state.writes.push(receipt);
  }
  async function batchInsert(kind,records,verify){
    const receipts=records.map(record=>{
      const key=[kind,record.date];
      return {file:path.join(ledger,digest([endpoint,key])+".json"),key,started:new Date().toISOString(),hash:digest(record)};
    });
    if(!write||receipts.some(r=>fs.existsSync(r.file)))throw Error("reconcile_original_write");
    for(const [i,{file,...receipt}] of receipts.entries()){
      fs.writeFileSync(file,JSON.stringify(receipt),{flag:"wx",mode:0o600});
      fs.writeFileSync(out+"/"+receipt.hash+".json",JSON.stringify(records[i]),{flag:"wx",mode:0o600});
    }
    try{await api(endpoint,null,records);}catch{ /* Only reconcile by GET. */ }
    if(!await verify())throw Error("batch_readback_mismatch");
    for(const {key,started,hash} of receipts)state.writes.push({key,started,hash});
  }
  async function putDay(input,site){
    const record=analyticsObservationSchema.parse(input);
    const kind=[record.kind,record.country,site.domain].filter(Boolean).join(":");
    const params={start:record.date,end:record.date,kind};
    if((await api(endpoint,params)).rows.length)throw Error("existing_record");
    await insert(endpoint,[kind,record.date],record,async()=>{
      const {rows}=await api(endpoint,params);
      return rows.length===1&&rows[0].kind===kind&&rows[0].date===record.date&&
        require("./analytics-readback.cjs").matchesPayload(rows[0].payload,record);
    });
  }
  process.env.SEO_ACQUISITION_SOURCE_DIR=out+"/raw";
  const periodCache=new Map();
  for(const range of ranges)for(const site of seoAcquisitionSites)await step(site.domain+":"+range.start,async()=>{
    const read=async(fresh=false)=>{
      if(fresh||!periodCache.has(range))periodCache.set(range,api(acquisition,range));
      const archive=await periodCache.get(range);
      const rows=archive.sites.filter(row=>row.site===site.domain);
      if(rows.length>1||(!rows.length&&!archive.missingSites?.includes(site.domain)))throw Error("period_conflict");
      if(!rows.length)return null;
      const row=acquisitionPeriodSchema.parse(rows[0]);
      if(row.start!==range.start||row.end!==range.end||row.property!==site.ga4||row.sourceTimezone!==site.ga4TimeZone||
          row.method!==(site.ga4TimeZone===row.timezone?"native_scalar":"source_hour_filter_scalar")||
          row.intervalStart!==reportDayStart(range.start)||row.intervalEnd!==reportDayStart(shift(range.end,1)))throw Error("period_scope");
      return row;
    };
    let row=await read();
    if(!row&&write){
      const record=acquisitionPeriodSchema.parse(await fetchGa4AcquisitionPeriod(site,range,reportDayStart,seoAcquisitionFilters(site.domain)));
      if(record.organicRegistrations===null||record.registrations===null)throw Error("registration_unavailable");
      row=await read(true);
      if(!row)await insert(acquisition,[site.domain,range.start,range.end],record,async()=>{
        row=await read(true);
        return require("node:util").isDeepStrictEqual(row,record);
      });
    }
    if(!row||!count(row.organicRegistrations)||!count(row.registrations))throw Error("missing_registration");
    state.periods.push({...range,site:site.domain,hash:digest(row),organicRegistrations:row.organicRegistrations,registrations:row.registrations});
  });
  for(const site of sites)for(const kind of ["gsc-site","ga4-site"])await step(site.domain+":"+kind,async()=>{
    const key=kind+(site.domain==="flatkey.ai"?"":":"+site.domain);
    const read=async()=> (await api(endpoint,{start,end,kind:key,projection:"site-metrics"})).rows;
    let rows=await read();
    const before=inspectSite(rows,site,kind,dates);
    if(write&&site.domain!=="flatkey.ai"&&before.missing.length){
      const gsc=kind==="gsc-site";
      const source=gsc?await fetchGscDateCoverage(start,end,{property:site.gsc,aggregation:"byProperty"}):
        await fetchGa4SiteSessions({start,end},site.ga4,site.ga4TimeZone);
      await pool(before.missing.slice().reverse(),date=>step(key+":"+date,async()=>{
        const base={kind,date,observedAt:gsc?source[date]?.observedAt:source.fetchedAt,source:"browser-export"};
        if(gsc){
          if(!source[date])throw Error("no_final_row");
          const {clicks,impressions,position}=source[date];
          await putDay({...base,complete:true,property:site.gsc,clicks,impressions,position:impressions?position:null},site);
        }else{
          const day=source.daily.find(d=>d.date===date);
          if(!source.quality.complete||!count(day?.sessions))throw Error("missing_sessions");
          await putDay({...base,complete:false,scope:"session-organic-search",property:site.ga4,sessions:day.sessions,registrations:null},site);
        }
      }));
      rows=await read();
    }
    const check=inspectSite(rows,site,kind,dates);
    state.sites.push({...check,hash:digest(rows)});
    if(check.received!==check.expected)issue(key,"missing_or_partial");
  });
  const day=path.basename(path.dirname(path.dirname(out)));
  const folder=path.join(root,".local/seo-rank-loop/browser-gsc-markets");
  await step("browser-market-day",async()=>{
    const source=path.join(root,".local/browser-gsc",day,end+"-single-day-full-pages.json");
    const dir=path.join(folder,"daily");
    const existing=fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>f.startsWith(end+"-")):[];
    if(existing.length===1){
      const raw=fs.readFileSync(path.join(dir,existing[0]));
      const proof=JSON.parse(raw);
      const original=path.join(root,".local/browser-gsc",proof.day,end+"-single-day-full-pages.json");
      const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
      if(!validDay(proof.day)||proof.day>day||proof.date!==end||proof.days.length!==4||
          existing[0]!==end+"-"+sha(raw)+".json"||sha(fs.readFileSync(original))!==proof.sourceHash)
        throw Error("invalid_market_day");
      state.browserDay=sha(raw);
      return;
    }
    if(existing.length)throw Error("conflicting_market_day");
    if(!fs.existsSync(source)||!write)throw Error("missing_browser_day");
    const controls={};
    for(const country of ["US","ES","BR","JP"]){
      const opts={country,property:sites[0].gsc};
      const p=await fetchGscDailyPages(end,opts);
      const site=(await fetchGscDateCoverage(end,end,{...opts,aggregation:"byProperty"}))[end];
      controls[country]={p,site};
    }
    fs.writeFileSync(out+"/controls.json",JSON.stringify(controls),{flag:"wx",mode:0o600});
    const proof=require("./market-page-day.cjs").saveDay(folder,fs.readFileSync(source),controls,end,day);
    state.browserDay=digest(proof);
  });
  const meta=(await api(endpoint,{start,end})).rows;
  if(write)await step("source-coverage",async()=>{
    const folder=path.join(root,".local/seo-rank-loop/data",day,"dashboard-sources",end);
    state.coverage=await require("./source-coverage.cjs").collect({runtime,folder,end,start,dates,sites,api,endpoint,insert,step,pool,meta,batchInsert});
    if(state.coverage.pages.length!==sites.length*4*dates.length || state.coverage.registrations.length!==35)
      issue("source-coverage","incomplete");
  });
  const current=write?(await api(endpoint,{start,end})).rows:meta;
  const archived=new Map(current.map(r=>[r.kind+"/"+r.date,r]));
  for(const site of CLUSTER_SITES)for(const country of [undefined,"US","ES","BR","JP"]){
    const id=site.domain+":"+(country||"all");
    await step(id,async()=>{
      const opts={country,property:site.gsc,aggregation:"byPage"};
      const kinds=["gsc-page-queries","gsc-pages"];
      const key=k=>[k,country,site.domain].filter(Boolean).join(":");
      const wanted=dates.filter(date=>kinds.some(k=>!archived.has(key(k)+"/"+date)));
      if(write&&!country&&wanted.length){
        const coverage=await fetchGscDateCoverage(start,end,opts);
        await pool(wanted.reverse(),async date=>{
          if(!coverage[date])return;
          for(const kind of kinds){
            if(archived.has(key(kind)+"/"+date))continue;
            await step(key(kind)+":"+date,async()=>{
              const base={date,kind,source:"browser-export",...(country?{country}:{})};
              if(kind==="gsc-pages"){
                const p=await fetchGscDailyPages(date,{...opts,totals:coverage[date]});
                if(p.state!=="final"){
                  // Preserve visible rows and the byPage control independently.
                  // A discrepancy never authorizes a complete import.
                  fs.writeFileSync(out+"/"+digest([key(kind),date])+".partial.json",
                    JSON.stringify({key:key(kind),date,report:p}),{flag:"wx",mode:0o600});
                  throw Error(p.completeness);
                }
                await putDay({...base,property:site.gsc,complete:true,observedAt:p.fetchedAt,
                  rows:p.pages.map(({url,clicks,impressions,position})=>({url,clicks,impressions,position}))},site);
              }else{
                const q=await fetchGscDailyPageQueries(date,opts);
                if(!q.complete)throw Error("query_limit");
                await putDay({...base,...q},site);
              }
            });
          }
        });
      }
      for(const kind of kinds){
        const rows=write&&!country&&wanted.length?(await api(endpoint,{start,end,kind:key(kind)})).rows:current;
        const same=rows.filter(r=>r.kind===key(kind));
        const missing=dates.filter(date=>!same.some(r=>r.date===date&&r.complete));
        const partial=missing.filter(date=>same.some(r=>r.date===date));
        state.queries.push({kind:key(kind),missing,partial});
        if(missing.length)issue(key(kind),"missing_or_partial");
      }
    });
  }
  state.finished=new Date().toISOString();
  state.status=state.issues.length?"partial":"verified";
  save();
  console.log(JSON.stringify({status:state.status,issues:state.issues.length,sites:state.sites.length,periods:state.periods.length,writes:state.writes.length}));
}
module.exports={dashboardWindows,inspectSite};
if(require.main===module)main().catch(()=>{console.error("dashboard_read_failed");process.exitCode=1;});
