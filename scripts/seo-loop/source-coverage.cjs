"use strict";
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const {shift} = require("../lib/keyword-day.cjs");
const {isDeepStrictEqual:same} = require("node:util");
const hash = obj=>crypto.createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const canonical = obj=>Array.isArray(obj)?obj.map(canonical):obj && typeof obj==="object"?
  Object.fromEntries(Object.entries(obj).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):obj;
const {verifyDays,matchesPayload}=require("./analytics-readback.cjs");
const markets=["US","ES","BR","JP"];
function check(ok,code="invalid_source"){if(!ok)throw Error(code);}
function metrics(r,dims){
  const m=r.metadata;
  check(m?.timeZone==="America/Los_Angeles" && !m.emptyReason && !m.subjectToThresholding && !m.dataLossFromOtherRow &&
    !m.dataTruncationReasons?.length && !m.samplingMetadatas?.some(x=>x.samplesReadCount!==x.samplingSpaceSize) &&
    !m.schemaRestrictionResponse?.activeMetricRestrictions?.length &&
    same((r.dimensionHeaders||[]).map(x=>x.name),dims) && same(r.metricHeaders?.map(x=>x.name),["totalUsers","eventCount"]) &&
    (r.rowCount??0)===(r.rows||[]).length && (dims.length || r.rowCount===1),"report_incomplete");
  return (r.rows||[]).map(row=>{
    check((row.dimensionValues||[]).length===dims.length && row.metricValues.length===2);
    const [users,events]=row.metricValues.map(x=>{
      check(typeof x.value==="string" && /^\d+$/.test(x.value) && Number.isSafeInteger(Number(x.value)));
      return Number(x.value);
    });
    check(events>=users && (users>0 || !events));
    return {users,events,keys:(row.dimensionValues||[]).map(k=>k.value)};
  });
}
function pageEvidence(p){
  check(p.totals && ["reconciled","totals_mismatch"].includes(p.completeness));
  const rows=p.pages.map(({url,clicks,impressions,position})=>({url,clicks,impressions,position}));
  const {clicks,impressions}=p.totals;
  const visibleClicks=rows.reduce((a,r)=>a+r.clicks,0), visibleImpressions=rows.reduce((a,r)=>a+r.impressions,0);
  check(visibleClicks<=clicks && visibleImpressions<=impressions && (p.state==="final")===(visibleClicks===clicks && visibleImpressions===impressions),"page_conflict");
  return {rows,pageControl:{clicks,impressions,aggregation:"byPage"},summary:{clicks,impressions,visibleClicks,visibleImpressions,visibleRows:rows.length}};
}
function canUpgrade(old,record){
  if(!old || old.complete || !record.complete || old.source!=="google-api" ||
      ["kind","property","date","country","source"].some(k=>old[k]!==record[k]))return false;
  if(record.kind==="ga4-site")return old.registrationEvidence==="missing_daily_row" && old.registrations===null &&
    old.sessions===record.sessions && old.hostScope===record.hostScope && old.registrationMetric===record.registrationMetric &&
    record.registrationEvidence==="single_day_scalar";
  if(record.kind==="gsc-site")return old.clicks===record.clicks && old.impressions===record.impressions && old.position===record.position;
  if(!["gsc-page-queries","gsc-pages"].includes(record.kind))return false;
  const rows=new Set(record.rows.map(r=>hash(canonical(r))));
  return (!old.pageControl || same(old.pageControl,record.pageControl)) && old.rows.every(r=>rows.has(hash(canonical(r))));
}
// Deployment and dry runs share immutable, date-bound source receipts. Never cache a failed request.
async function collect({runtime,folder,end,start,dates,sites,api,endpoint,insert,step,pool,meta,plan,batchInsert}){
  const {analyticsObservationSchema}=require(runtime+"/src/lib/seo-analytics.ts");
  const {fetchGa4Organic,fetchGa4SiteSessions,fetchGa4SitePages}=require(runtime+"/src/lib/services/ga4-organic.ts");
  const {getGoogleReadAccessToken}=require(runtime+"/src/lib/google-read-auth.ts");
  const {ga4RegistrationFilter,ga4HostFilter,FLATKEY_ENTRY_HOSTS}=require(runtime+"/src/lib/ga4-host-scope.ts");
  const {fetchGscDailyPageQueries,fetchGscDailyPages,fetchGscDateCoverage}=require(runtime+"/src/lib/gsc-source.ts");
  const archive=new Map(meta.map(r=>[r.kind+"/"+r.date,r]));
  const pending=new Map();
  const report={start,end,registrations:[],paths:[],pages:[],sessionDifferences:[],planned:0};
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const cached=async(key,load)=>{
    const file=path.join(folder,hash([end,key])+".json");
    if(fs.existsSync(file)){
      const v=JSON.parse(fs.readFileSync(file));
      check(v.end===end && same(key,v.key) && v.hash===hash(v.data),"receipt_changed");return v.data;
    }
    const data=JSON.parse(JSON.stringify(await load()));
    fs.writeFileSync(file,JSON.stringify({end,key,data,hash:hash(data)}),{flag:"wx",mode:0o600});
    return data;
  };
  async function save(kind,input,proof){
    const record=analyticsObservationSchema.parse(input),date=record.date,params={kind,start:date,end:date};
    const read=async()=>{const {rows}=await api(endpoint,params);check(rows.length<=1 && rows.every(r=>r.kind===kind&&r.date===date&&r.payload),"read_conflict");return rows[0];};
    if(!archive.has(kind+"/"+date) && batchInsert){
      if(!pending.has(kind))pending.set(kind,[]);
      pending.get(kind).push(record);report.planned++;
      return;
    }
    const before=await read();
    if(before?.complete){check(same(before.payload,record),"archive_changed");return;}
    if(before && !record.complete){
      check(before.payload.source===record.source && before.payload.property===record.property && before.payload.country===record.country &&
        before.payload.date===date && before.payload.kind===record.kind && (!before.payload.pageControl || same(before.payload.pageControl,record.pageControl)) &&
        matchesPayload({kind:record.kind,rows:[...before.payload.rows].sort((a,b)=>a.url.localeCompare(b.url))},
          {kind:record.kind,rows:[...record.rows].sort((a,b)=>a.url.localeCompare(b.url))}),"partial_conflict");
      return;
    }
    if(before && record.kind==="ga4-site" && before.payload.sessions!==record.sessions){
      check(Number.isSafeInteger(before.payload.sessions) && before.payload.sessions>=0,"missing_prior_sessions");
      // Only append signup evidence. Do not revise previously observed sessions.
      report.sessionDifferences.push({kind,date,archived:before.payload.sessions,current:record.sessions});
      record.sessions=before.payload.sessions;
    }
    const evidenceHash=hash(proof);
    if(before)check(canUpgrade(before.payload,record),"archive_conflict");
    const body=before?{action:"complete_observation",requestId:"analytics-correction:"+hash([kind,date,before.observedAt,evidenceHash]),
      reason:"Verified independent source readback",evidenceHash,expectedObservedAt:before.observedAt,
      expectedPayloadHash:hash(canonical(before.payload)),observation:record}:record;
    report.planned++;
    if(plan)return;
    await insert(endpoint,before?[kind,date,"complete",before.observedAt]:[kind,date],body,async()=>{
      const after=await read();
      return after?.complete===record.complete && matchesPayload(after.payload,record);
    });
  }
  const recent=shift(end,-6);
  const exact=(fieldName,value)=>({filter:{fieldName,stringFilter:{matchType:"EXACT",value,caseSensitive:true}}});
  async function registration(country,date,dims){
    const body={dateRanges:[{startDate:date||recent,endDate:date||end}],dimensions:dims.map(name=>({name})),
      metrics:["totalUsers","eventCount"].map(name=>({name})),keepEmptyRows:true,limit:"25000",
      dimensionFilter:{andGroup:{expressions:[exact("sessionDefaultChannelGroup","Organic Search"),ga4HostFilter(FLATKEY_ENTRY_HOSTS),
        ...(country?[exact("countryId",country)]:[]),ga4RegistrationFilter()]}}};
    const raw=await cached(["signup",body],async()=>{
      const token=await getGoogleReadAccessToken("https://www.googleapis.com/auth/analytics.readonly");
      const response=await fetch("https://analyticsdata.googleapis.com/v1beta/properties/541304395:runReport",{
        method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},redirect:"error",
        body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
      check(response.ok,"ga4_unavailable");
      const r=await response.json();metrics(r,dims);
      return {body,r,at:new Date().toISOString()};
    });
    check(same(raw.body,body));
    return {raw,rows:metrics(raw.r,dims)};
  }
  async function landingScope(property,country,date,rows,sessions){
    if(rows.length || sessions===0)return {sessionsComplete:true};
    check(Number.isSafeInteger(sessions) && sessions>0,"unverified_session");
    const body={dateRanges:[{startDate:date,endDate:date}],dimensions:["date","landingPage","hostName"].map(name=>({name})),
      metrics:[{name:"sessions"}],keepEmptyRows:true,dimensionFilter:{andGroup:{expressions:[
        exact("sessionDefaultChannelGroup","Organic Search"),...(property==="541304395"?[ga4HostFilter(FLATKEY_ENTRY_HOSTS)]:[]),
        ...(country?[exact("countryId",country)]:[]),exact("eventName","session_start")]}}};
    const r=await cached(["landing",property,body],async()=>{
      const token=await getGoogleReadAccessToken("https://www.googleapis.com/auth/analytics.readonly");
      const res=await fetch("https://analyticsdata.googleapis.com/v1beta/properties/"+property+":runReport",{
        method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},redirect:"error",
        body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
      check(res.ok,"ga4_unavailable");return res.json();
    });
    const site=sites.find(s=>s.ga4===property);
    const m=r.metadata;
    check(m?.timeZone===(site?.ga4TimeZone||"America/Los_Angeles") && !m.emptyReason && !m.subjectToThresholding && !m.dataLossFromOtherRow &&
      !m.samplingMetadatas?.length && !m.dataTruncationReasons?.length && !m.schemaRestrictionResponse?.activeMetricRestrictions?.length &&
      same(r.dimensionHeaders?.map(h=>h.name),body.dimensions.map(h=>h.name)) && same(r.metricHeaders?.map(h=>h.name),["sessions"]) &&
      r.rowCount>0 && r.rows?.length===r.rowCount && r.rows.every(row=>{
        const [d,p,h]=row.dimensionValues.map(x=>x.value);
        return d===date.replaceAll("-","") && p==="(not set)" && [site.domain,"www."+site.domain,...(property==="541304395"?FLATKEY_ENTRY_HOSTS:[])].includes(h) &&
          /^\d+$/.test(row.metricValues[0].value);
      }) && r.rows.reduce((a,x)=>a+Number(x.metricValues[0].value),0)===sessions,"unverified_landing");
    return {sessionsComplete:false,unassignedSessions:sessions};
  }
  for(const country of [null,...markets])await step("ga4-"+(country||"all"),async()=>{
    const c=country?{country}:{},market=country||"all",suffix=country?":"+country:"";
    const data=await cached(["ga4",country,start],()=>fetchGa4Organic({start,end},country||undefined));
    check(data.propertyId==="541304395" && data.timezone==="America/Los_Angeles" && data.hostScope==="production-hosts-v1" &&
      data.quality.siteSessions.complete && data.quality.siteRegistrations.complete && data.registrationMetric==="sign_up_or_legacy_distinct_users");
    const base={...c,property:data.propertyId,hostScope:data.hostScope,scope:"session-organic-search",source:"google-api",observedAt:data.fetchedAt};
    await pool(dates,date=>step("ga4-site"+suffix+":"+date,async()=>{
      const day=data.daily.find(r=>r.date===date);
      check(Number.isSafeInteger(day?.sessions));
      const site="ga4-site"+suffix,old=archive.get(site+"/"+date);
      let users=day.registrations,events=day.registrationEvents,proof=data,observedAt=data.fetchedAt;
      const scalar=day.registrationEvidence==="missing_daily_row";
      if(scalar && (!old?.complete || date>=recent)){
        const {raw,rows}=await registration(country,date,[]);
        ({users,events}=rows[0]);proof=raw;observedAt=raw.at;
      }
      if(!old?.complete)await save(site,{...base,date,kind:"ga4-site",observedAt,sessions:day.sessions,registrations:users,
        complete:true,registrationMetric:data.registrationMetric,registrationEvidence:scalar?"single_day_scalar":"reported_daily_row",
        ...(scalar?{registrationProof:hash(proof)}:{})},proof);
      if(date>=recent)report.registrations.push({market,date,users,events,scalar});
    }));
    if(data.quality.pageSessions.complete)await pool(dates.filter(date=>!archive.has("ga4-pages"+suffix+"/"+date)),date=>step("ga4-pages"+suffix+":"+date,async()=>{
      const rows=data.pages.filter(r=>r.date===date && FLATKEY_ENTRY_HOSTS.includes(r.hostname))
        .map(({hostname,path,sessions})=>({hostname,path,sessions,registrations:null}));
      const scope=await landingScope(data.propertyId,country,date,rows,data.daily.find(r=>r.date===date)?.sessions);
      await save("ga4-pages"+suffix,{...base,kind:"ga4-pages",date,hostnameDimension:"hostName",...scope,complete:false,
        registrationMissingReason:"landing_host_attribution_unverified",rows},data);
    }));
    const paths=await registration(country,null,["date","landingPage"]);
    for(const {keys:[d,p],users,events} of paths.rows){
      const date=d.slice(0,4)+"-"+d.slice(4,6)+"-"+d.slice(6);
      check(dates.includes(date) && date>=recent);
      // Only expose plain paths. Never use hostName from a signup event as the entry host.
      const safe=/^\/(?!\/)[a-z0-9/-]{0,255}$/.test(p) && !/[0-9]{8,}|[a-f0-9]{24,}/.test(p);
      report.paths.push({market,date,path:safe?p:null,users,events});
    }
  });
  for(const site of sites.slice(1))for(const country of [null,...markets])await step("cluster-ga4-"+site.domain+country,async()=>{
    const suffix=(country?":"+country:"")+":"+site.domain,siteKey="ga4-site"+suffix,pageKey="ga4-pages"+suffix;
    if(dates.every(date=>archive.has(siteKey+"/"+date) && archive.has(pageKey+"/"+date)))return;
    const args=[{start,end},site.ga4,site.ga4TimeZone,country||undefined];
    const data=await cached([siteKey,start],()=>fetchGa4SiteSessions(...args));
    const pages=await cached([pageKey,start],()=>fetchGa4SitePages(...args));
    const base={...(country?{country}:{}),property:site.ga4,scope:"session-organic-search",source:"google-api",complete:false};
    await pool(dates,date=>step("cluster-ga4"+suffix+date,async()=>{
      const sessions=data.daily.find(r=>r.date===date)?.sessions;
      if(!archive.has(siteKey+"/"+date)){
        check(data.quality.complete && Number.isSafeInteger(sessions),"unverified_session");
        await save(siteKey,{...base,date,kind:"ga4-site",observedAt:data.fetchedAt,sessions,registrations:null},data);
      }
      if(!archive.has(pageKey+"/"+date)){
        const rows=pages.pages.filter(r=>r.date===date && [site.domain,"www."+site.domain].includes(r.hostname))
          .map(({hostname,path,sessions})=>({hostname,path,sessions,registrations:null}));
        check(pages.quality.complete && data.quality.complete,"unverified_landing");
        const scope=await landingScope(site.ga4,country,date,rows,sessions);
        await save(pageKey,{...base,date,kind:"ga4-pages",observedAt:pages.fetchedAt,hostnameDimension:"hostName",
          ...scope,registrationMissingReason:"cluster_registration_event_unverified",rows},pages);
      }
    }));
  });
  for(const site of sites)for(const country of markets)await step("gsc-"+site.domain+country,async()=>{
    const opts={country,property:site.gsc}, key=k=>[k,country,...(site.domain==="flatkey.ai"?[]:[site.domain])].join(":");
    const query=key("gsc-page-queries"),page=key("gsc-pages"),total=key("gsc-site");
    const coverage=async aggregation=>cached(["control",site.gsc,country,start,aggregation],
      ()=>fetchGscDateCoverage(start,end,{...opts,aggregation}));
    const byPage=await coverage("byPage");
    const base={...opts,source:"google-api"};
    if(dates.some(d=>!archive.get(total+"/"+d)?.complete))await step(total,async()=>{
      const bySite=await coverage("byProperty");
      await pool(dates.filter(d=>!archive.get(total+"/"+d)?.complete),date=>step(total+date,async()=>{
        check(bySite[date],"property_missing");const {clicks,impressions,position}=bySite[date];
        await save(total,{...base,date,kind:"gsc-site",complete:true,observedAt:new Date().toISOString(),clicks,impressions,position:impressions || archive.has(total+"/"+date)?position:null},bySite);
      }));
    });
    await pool(dates,date=>step(page+":"+date,async()=>{
      check(byPage[date],"no_final_row");
      if(!archive.get(query+"/"+date)?.complete)await step(query+":"+date,async()=>{
        const q=await cached([query,date],()=>fetchGscDailyPageQueries(date,opts));
        check(q.complete && q.property===site.gsc,"query_limit");
        await save(query,{...base,date,kind:"gsc-page-queries",...q},q);
      });
      const p=await cached([page,date],()=>fetchGscDailyPages(date,{...opts,totals:byPage[date]}));
      check(same(p.totals,byPage[date]) && p.property===site.gsc && p.date===date);
      const {rows,pageControl,summary}=pageEvidence(p);
      if(!archive.get(page+"/"+date)?.complete)await save(page,{...base,date,kind:"gsc-pages",observedAt:p.fetchedAt,
        complete:p.state==="final",rows,pageControl},p);
      report.pages.push({site:site.domain,market:country,date,...summary});
    }));
  });
  if(!plan && batchInsert)await pool([...pending],([kind,records])=>step("import-"+kind,async()=>{
    const read=async()=> (await api(endpoint,{start,end,kind,projection:"evidence-hashes"})).rows;
    const before=await read();
    check(before.every(r=>r.kind===kind && /^[a-f0-9]{64}$/.test(r.hash)),"invalid_projection");
    const missing=records.filter(r=>!before.some(x=>x.date===r.date));
    const matches=(r,rows)=>rows.some(x=>x.kind===kind && x.date===r.date && x.complete===r.complete && x.hash===hash(canonical(r)));
    check(records.every(r=>missing.includes(r)||matches(r,before)),"archive_changed");
    let batch=[],bytes=2;
    async function flush(){
      const values=batch;batch=[];bytes=2;
      await batchInsert(kind,values,async()=>{
        const after=await read();
        const proof=await verifyDays(kind,values,after,async date=>(await api(endpoint,{kind,start:date,end:date})).rows);
        return proof.every(day=>day.status!=="conflict");
      });
    }
    for(const record of missing){
      const size=Buffer.byteLength(JSON.stringify(record))+1;
      check(size<3900000,"oversize");
      if(bytes+size>3900000)await flush();
      bytes+=size;batch.push(record);
    }
    if(batch.length)await flush();
  }));
  for(const list of [report.registrations,report.paths,report.pages])list.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return report;
}
module.exports={collect,metrics,pageEvidence,canUpgrade};
