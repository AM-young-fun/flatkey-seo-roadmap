"use strict";
// No side effects. Replay UI evidence against the original, independently
// retained controls. A matched visible table is not a fully attributed one.
const path=require("node:path"), fs=require("node:fs");
const {isDeepStrictEqual:same}=require("node:util");
const {validDay,shift,PROPERTY}=require("../lib/keyword-day.cjs");
const {validMarketPages}=require("../lib/gsc-market-pages.cjs");
const {validRegistrations}=require("../lib/ga4-browser-registrations.cjs");
const {check,hash,open,marketDay,codes}=require("./browser-source.cjs");
const {pageEvidence}=require("./source-coverage.cjs");
const pair=r=>[r.clicks,r.impressions];
const table=rows=>rows.map(([url,c,i])=>[decodeURI(url),c,i]).sort((a,b)=>a[0]<b[0]?-1:a[0]===b[0]?0:1);
function compareDay(doc,report,control,expected) {
  check(doc.date===report.date&&doc.property===report.property&&doc.market===expected.market&&
    doc.date===expected.date&&doc.country===codes[doc.market]&&doc.type==="web"&&doc.pages.length<1000,
    "browser_day_mismatch");
  const archived=table(report.pages.map(r=>[r.url,r.clicks,r.impressions])),live=table(doc.pages);
  check(new Set(archived.map(r=>r[0])).size===archived.length&&same(live,archived)&&
      expected.visibleRows===live.length&&same(doc.site.slice(0,2),pair(control))&&
      same(expected.site,pair(control))&&same(expected.officialByPage,pair(report.totals))&&
      same(doc.pageView,expected.pageView)&&same(doc.pageView,[1,2].map(i=>live.reduce((s,r)=>s+r[i],0))),
      "browser_row_conflict");
  return {market:doc.market,date:doc.date,rows:doc.pages.length,queryRows:doc.queries.length,sourceHash:doc.sourceHash,
    site:expected.site,pageView:doc.pageView,officialByPage:expected.officialByPage,queryCapped:doc.queryCapped,
    rowHash:hash(JSON.stringify(live)),pageQueryAvailable:false};
}
function conflicts(original,other) {
  check(validRegistrations(original)&&validRegistrations(other)&&original.start===other.start&&
    original.end===other.end&&original.property===other.property,"browser_registration_scope");
  const out=[];
  for(const r of other.markets) {
    const a=original.markets.find(v=>v.market===r.market);
    const mismatch=other.days.filter(x=>x.market===r.market).filter(x=>{
      const y=original.days.find(y=>y.market===x.market&&y.date===x.date);
      return y&&(y.users!==x.users||y.events!==x.events);
    }).map(x=>x.date);
    if(!same(a,r)||mismatch.length)out.push({market:r.market,original:[a.events,a.users],
      comparison:[r.events,r.users],dates:mismatch,action:"preserve_original_and_check_country_filter"});
  }
  return out;
}
function run(day,base=path.resolve(__dirname,"../../.local/seo-rank-loop")) {
  check(validDay(day));
  const data=path.join(base,"data",day), report=JSON.parse(open(path.join(data,"platform-readback.json")));
  const end=report.final;
  check(report.day===day&&validDay(end)&&end<=report.cutoff&&report.releaseAllowed===false&&report.sendAllowed===false);
  const dir=path.join(data,"dashboard-sources",end),start=shift(end,-27);
  const summaries={},rows=[],gaps=[],seen=new Set(),native=[];
  const readKey=key=>{
    const name=hash(JSON.stringify([end,key]))+".json";
    const doc=JSON.parse(open(path.join(dir,name)));
    check(doc.end===end&&same(key,doc.key)&&hash(JSON.stringify(doc.data))===doc.hash,"receipt_changed");
    return doc.data;
  };
  const panel={sourceDay:day,cutoff:report.cutoff,final:end};
  require("./platform-receipts.cjs").enrich({knowledge:panel},path.join(base,"data"),day);
  const weekly=panel.browserGscPages;
  check(validMarketPages(weekly)&&weekly.end===end,"missing_browser_window");
  const files=fs.readdirSync(dir).filter(f=>/^[a-f0-9]{64}\.json$/.test(f));
  for(const file of files) {
    const {key}=JSON.parse(open(path.join(dir,file)));
    if(!key[0].startsWith("gsc-pages:"))continue;
    check(file===hash(JSON.stringify([end,key]))+".json"&&!seen.has(file),"duplicate_cache_key");
    seen.add(file);
    const [,market,site="flatkey.ai"]=key[0].split(":");
    const date=key[1],p=readKey(key);
    check(validDay(date)&&date>=start&&date<=end&&date===p.date&&Object.hasOwn(codes,market)&&
      [site,"www."+site].includes(p.property.startsWith("sc-domain:")?p.property.slice(10):new URL(p.property).hostname),
      "wrong_page_scope");
    const byPage=readKey(["control",p.property,market,start,"byPage"])[date];
    check(same(p.totals,byPage),"by_page_drift");
    const {summary:s}=pageEvidence(p);
    const siteRow=summaries[site]??={checked:0,partial:0,visibleRows:0,unassignedClicks:0,unassignedImpressions:0};
    siteRow.checked++;siteRow.visibleRows+=s.visibleRows;
    const unassignedClicks=s.clicks-s.visibleClicks,unassignedImpressions=s.impressions-s.visibleImpressions;
    if(unassignedClicks||unassignedImpressions) {
      siteRow.partial++;siteRow.unassignedClicks+=unassignedClicks;siteRow.unassignedImpressions+=unassignedImpressions;
      gaps.push({site,date,market,unassignedClicks,unassignedImpressions,hash:file.slice(0,64),state:"not_attributable_from_available_rows"});
    }
    if(p.property!==PROPERTY||date<weekly.start)continue;
    const expected=weekly.days.find(r=>r.date===date&&r.market===market);
    const control=readKey(["control",p.property,market,start,"byProperty"])[date];
    check(same(expected.site,pair(control))&&same(expected.officialByPage,pair(p.totals))&&
      same(expected.pageView,[s.visibleClicks,s.visibleImpressions])&&expected.visibleRows===s.visibleRows,
      "browser_aggregate_conflict");
    rows.push(expected);
    const root=path.join(base,"browser-sources");
    if(fs.existsSync(path.join(root,"market-days",hash([PROPERTY,market,date].join("|"))+".json")))
      native.push(compareDay(marketDay(PROPERTY,market,date,root),p,control,expected));
  }
  const original=panel.browserGa4;
  check(validRegistrations(original)&&original.end===report.cutoff,"missing_browser_registration");
  const incoming=path.resolve(base,"../browser-ga4",day+"-registration.json");
  let comparison=[];
  if(fs.existsSync(incoming))comparison=conflicts(original,JSON.parse(open(incoming)));
  const marketChecks=original.markets.map(row=>{
    const ga=readKey(["ga4",row.market,start]);
    check(ga.propertyId==="541304395"&&ga.timezone==="America/Los_Angeles"&&ga.hostScope==="production-hosts-v1",
          "invalid_registration_basis");
    const days=ga.daily.filter(d=>d.date>=original.start&&d.date<=original.end&&
      d.registrationEvidence==="reported_daily_row");
    check(days.every(d=>original.days.some(r=>r.market===row.market&&r.date===d.date&&
      d.registrations===r.users&&d.registrationEvents===r.events)),"original_ga4_conflict");
    return {market:row.market,explicitEventRows:days.length,events:row.events,users:row.users};
  });
  return {day,cutoff:report.cutoff,start,end,source:"browser UI and retained same-scope archives",releaseAllowed:false,
    writes:0,remoteRequests:0,window:weekly.start,weeklyBrowserDays:rows.length,weeklyVisibleRows:rows.reduce((s,r)=>s+r.visibleRows,0),
    observedMarketDays:seen.size,summaries,native,ga4:{marketChecks,events:original.events,users:original.users,
      days:original.days.length,comparison,landingHostVerified:false},gaps,
    sourceStatus:gaps.length||comparison.length||rows.length!==28||seen.size!==672?"partial":"verified"};
}
module.exports={compareDay,conflicts,run};
if(require.main===module)console.log(JSON.stringify(run(process.argv[2]),null,2));
