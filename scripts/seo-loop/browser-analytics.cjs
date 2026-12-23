"use strict";
// Translate verified UI tables into the existing local dashboard contracts.
// Full-period distinct users must come from their own aggregate report.
const {lookup,check,dateRange,marketDay,home,ga4,codes,hash,save,open,encode}=require("./browser-source.cjs");
const path=require("node:path");
const {shift,PROPERTY}=require("../lib/keyword-day.cjs");
const {isDeepStrictEqual:same}=require("node:util");
const LA="America/Los_Angeles";
const GA="541304395";
const iso=s=>s.replace(/^(\d{4})(\d\d)(\d\d)$/,"$1-$2-$3");
const quality={complete:true,reasons:[]};
const source="browser-export";
const metrics=["clicks","impressions","position"];
const geo=(country,property)=>{
  check(country===undefined||Object.hasOwn(codes,country),"browser_country");
  return {property,country:country??null};
};
function create(root=home) {
  const table=scope=>lookup(scope,root);
  const google=(property,body)=>ga4(property,body,root);
  const search=(range,opts,aggregation,dimensions)=>table({
    ...range,...geo(opts.country,opts.property),provider:"gsc",type:"web",state:"final",aggregation,dimensions,metrics
  });
  const ga=(range,property,country,dimensions,metrics,selection)=>table({
    ...range,...geo(country,property),provider:"ga4",dimensions,metrics,
    channel:"sessionDefaultChannelGroup=Organic Search",
    hosts:property===GA?["flatkey.ai","www.flatkey.ai","console.flatkey.ai"]:"site-and-www",selection
  });
  const siteSessions=(range,property,timeZone,country)=>{
    const doc=ga(range,property,country,["date"],["sessions"],"session_start");
    check(doc.timeZone===timeZone,"browser_clock");
    return {source,sourceHash:doc.ref,propertyId:property,timezone:timeZone,fetchedAt:doc.observedAt,
      quality,daily:doc.rows.map(([day,sessions])=>({date:iso(day),sessions}))};
  };
  const sitePages=(range,property,timeZone,country)=>{
    const doc=ga(range,property,country,["date","landingPage","hostName"],["sessions"],"session_start");
    check(doc.timeZone===timeZone,"browser_clock");
    const pages=doc.rows.map(([day,path,hostname,sessions])=>({date:iso(day),path,hostname,sessions}));
    check(pages.every(p=>p.path.startsWith("/")&&!p.path.startsWith("//")),"unassigned_browser_landing");
    return {source,sourceHash:doc.ref,propertyId:property,timezone:timeZone,fetchedAt:doc.observedAt,quality,pages};
  };
  function registrationRows(range,country) {
    const doc=ga(range,GA,country,["date"],["totalUsers","eventCount"],"sign_up|sign_up_success");
    check(doc.rows.every(([,users,events])=>users<=events && (!!users===!!events)),"browser_registration_conflict");
    return doc;
  }
  function organic(range,country) {
    const sessions=siteSessions(range,GA,LA,country);
    const registration=registrationRows(range,country);
    const pages=sitePages(range,GA,LA,country);
    const daily=sessions.daily.map(day=>{
      const [,registrations,registrationEvents]=registration.rows.find(r=>iso(r[0])===day.date)||[];
      check(Number.isSafeInteger(registrations)&&registrations<=registrationEvents,"browser_missing_registration");
      return {...day,registrations,registrationEvents,registrationEvidence:"reported_daily_row"};
    });
    const sums=new Map();
    for(const row of pages.pages)sums.set(row.date,(sums.get(row.date)||0)+row.sessions);
    check(daily.every(x=>(sums.get(x.date)??0)===x.sessions),"browser_landing_sessions_conflict");
    return {...range,source,sourceHashes:[sessions.sourceHash,registration.ref,pages.sourceHash],
      propertyId:GA,timezone:LA,hostScope:"production-hosts-v1",
      registrationMetric:"sign_up_or_legacy_distinct_users",
      fetchedAt:[sessions.fetchedAt,registration.observedAt,pages.fetchedAt].sort().at(-1),
      daily,pages:pages.pages,quality:{siteSessions:quality,siteRegistrations:quality,pageSessions:quality,
        pageRegistrations:{complete:false,reasons:["landing_host_attribution_unverified"]}}};
  }
  function acquisition(site,range,reportDayStart,filters) {
    const window={...range,provider:"ga4",property:site.ga4,intervalStart:reportDayStart(range.start),
      intervalEnd:reportDayStart(shift(range.end,1)),reportingZone:LA,hosts:[...site.hosts],filters,
      scope:"seo-earned-sessions-v2",registrationScope:"property-distinct-first-user-v1"};
    const reports=[
      table({...window,dimensions:[],metrics:["organic","external","owned"],selection:"sessions-by-source"}),
      table({...window,dimensions:[],metrics:["users","registrations"],selection:"unique-users-all"}),
      table({...window,dimensions:[],metrics:["organicRegistrations"],selection:"unique-users-organic-first-user"}),
    ];
    check(reports.every(r=>r.timeZone===site.ga4TimeZone&&r.rows.length===1&&
      Date.parse(r.observedAt)>=Date.parse(window.intervalEnd)),"browser_period");
    const [organic,external,owned]=reports[0].rows[0],[users,registrations]=reports[1].rows[0],
      [organicRegistrations]=reports[2].rows[0];
    check(organicRegistrations<=registrations&&registrations<=users,"browser_registration_conflict");
    return {...range,site:site.domain,property:site.ga4,sourceTimezone:site.ga4TimeZone,timezone:LA,
      intervalStart:window.intervalStart,intervalEnd:window.intervalEnd,
      scope:window.scope,registrationScope:window.registrationScope,observedAt:reports.map(r=>r.observedAt).sort().at(-1),
      organic,external,owned,users,registrations,organicRegistrations,complete:true,
      method:site.ga4TimeZone===LA?"native_scalar":"source_hour_filter_scalar",
      references:reports.map(r=>"browser-export:sha256:"+r.ref)};
  }
  function coverage(start,end,opts) {
    if(start===end&&opts.country&&opts.aggregation==="byProperty"){
      try {
        const doc=marketDay(opts.property,opts.country,start,root);
        const [clicks,impressions,position]=doc.site;
        return {[start]:{clicks,impressions,position,ctr:clicks/impressions,observedAt:doc.observedAt,sourceHash:doc.sourceHash}};
      }catch(e){if(e.message!=="missing_browser_export")throw e;}
    }
    const doc=search({start,end},opts,opts.aggregation,["date"]);
    const result=Object.fromEntries(doc.rows.map(([day,clicks,impressions,position])=>
      [day,{clicks,impressions,ctr:clicks/impressions,position,observedAt:doc.observedAt,sourceHash:doc.ref}]));
    check(dateRange(start,end).every(d=>result[d]),"browser_missing_dates");
    return result;
  }
  function pages(date,opts) {
    const totals=opts.totals||coverage(date,date,{...opts,aggregation:"byPage"})[date];
    let rows,fetchedAt,sourceHash;
    if(opts.country){
      const doc=marketDay(opts.property,opts.country,date,root);
      rows=doc.pages;fetchedAt=doc.observedAt;sourceHash=doc.sourceHash;
    }else{
      const doc=search({start:date,end:date},opts,"byPage",["page"]);
      rows=doc.rows;fetchedAt=doc.observedAt;sourceHash=doc.ref;
    }
    const visible=[1,2].map(i=>rows.reduce((s,r)=>s+r[i],0));
    check(visible[0]<=totals.clicks&&visible[1]<=totals.impressions,"page_conflict");
    const complete=same(visible,[totals.clicks,totals.impressions]);
    return {source,sourceHash,date,property:opts.property,timeZone:LA,fetchedAt,totals,
      completeness:complete?"reconciled":"totals_mismatch",state:complete?"final":"partial",
      pages:rows.map(([url,clicks,impressions,position])=>({url,clicks,impressions,position,ctr:clicks/impressions}))};
  }
  function pageQueries(date,opts) {
    const doc=search({start:date,end:date},opts,"byPage",["page","query"]);
    return {source,date,property:opts.property,observedAt:doc.observedAt,complete:true,
      rows:doc.rows.map(([url,query,clicks,impressions,position])=>({url,query,clicks,impressions,position}))};
  }
  // Registration counts in browser exports are trusted only with the exact
  // private UI selections. Never add provenance fields to strict import rows.
  function checkBinding(p,range) {
    check(p?.property===GA&&p.source==="browser-export"&&p.scope==="session-organic-search"&&
      p.hostScope==="production-hosts-v1"&&dateRange(range.start,range.end).includes(p.date),"browser_binding_scope");
    const input=organic(range,p.country);
    const day=input.daily.find(x=>x.date===p.date);
    check(p.observedAt===input.fetchedAt&&day,"browser_binding_stale");
    if(p.kind==="ga4-site") {
      check(p.registrationMetric===input.registrationMetric&&p.registrationEvidence==="reported_daily_row"&&
        p.complete===true&&p.sessions===day.sessions&&p.registrations===day.registrations,"browser_binding_counts");
    }else{
      const rows=input.pages.filter(x=>x.date===p.date).map(({path,hostname,sessions})=>
        ({path,hostname,sessions,registrations:null}));
      check(p.kind==="ga4-pages"&&p.complete===false&&p.sessionsComplete===true&&p.hostnameDimension==="hostName"&&
        p.registrationMissingReason==="landing_host_attribution_unverified"&&
        same(rows.map(encode).sort(),p.rows.map(encode).sort()),"browser_binding_paths");
    }
    return {range,refs:input.sourceHashes,payload:hash(encode(p))};
  }
  const bound=p=>path.join(root,"bindings",hash(encode(p))+".json");
  function bind(p,range) {
    const proof=checkBinding(p,range);
    save(bound(p),encode(proof));
  }
  function verified(p) {
    try {
      const proof=JSON.parse(open(bound(p)));
      return same(proof,checkBinding(p,proof.range));
    }catch{return false;}
  }
  return {bind,verified,fetchGa4Organic:organic,fetchGa4RegistrationRows:registrationRows,fetchGa4SiteSessions:siteSessions,fetchGa4SitePages:sitePages,
    fetchGa4AcquisitionPeriod:acquisition,fetchGscDateCoverage:coverage,fetchGscDailyPages:pages,
    fetchGscDailyPageQueries:pageQueries,readGa4:google};
}
module.exports={create,PROPERTY};
