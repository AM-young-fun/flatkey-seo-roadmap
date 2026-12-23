const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {dashboardWindows,inspectSite}=require("../scripts/seo-loop/dashboard-daily.cjs");
const {calendar,run}=require("../scripts/seo-loop/platform-sync.cjs");
require("./register-ui-modules.cjs");
const {dashboardRange}=require("../src/lib/seo-date-range.ts");
const {exactRegistration}=require("../src/lib/dashboard-registration.ts");
const {buildOverview,overviewPeriod}=require("../src/lib/library-overview.ts");
const {buildLibrary}=require("../src/lib/keyword-library.ts");
const {libraryPage}=require("../src/lib/keyword-library-view.ts");
test("LA midnight never advances the dashboard past the Beijing slot, including weekends and DST",()=>{
 for(const date of ["2026-03-09","2026-11-02","2026-12-19","2026-12-20","2026-12-23"]){
  for(const hour of ["11","16","23"]){
   const now=new Date(date+"T"+hour+":05:00+08:00");
   assert.equal(dashboardRange(28,now).end,calendar(now).cutoff);
  }
 }
 assert.equal(dashboardRange(28,new Date("2026-12-23T10:59:59+08:00")).end,"2026-12-20");
 assert.deepEqual(dashboardWindows("2026-12-21"),[{start:"2026-12-18",end:"2026-12-21"},{start:"2026-12-11",end:"2026-12-14"}]);
 assert.throws(()=>dashboardWindows("2026-02-29"));
});
test("independent sessions retain verified zero, reject cross-property, duplicate, missing and unscoped rows",()=>{
 const site={domain:"flatkey.ai",ga4:"541304395"},date="2026-12-21",kind="ga4-site";
 const row={kind,date,complete:false,payload:{date,kind,property:site.ga4,scope:"session-organic-search",hostScope:"production-hosts-v1",sessions:0,registrations:null}};
 const inspect=rows=>inspectSite(rows,site,kind,[date]);
 assert.equal(inspect([row]).received,1);
 assert.deepEqual(inspect([]).missing,[date]);
 assert.deepEqual(inspect([row,row]).partial,[date]);
 for(const edit of [{property:"other"},{country:"US"},{hostScope:undefined},{sessions:null}]){
   assert.equal(inspect([{...row,payload:{...row.payload,...edit}}]).received,0);
 }
});
test("exact periods are deduplicated independently of daily sums and never override conflicts",()=>{
 const [range,prior]=dashboardWindows("2026-12-21");
 const period=overviewPeriod(range.start,new Date("2026-12-23T18:00:00+08:00"));
 const acquire=(r,n)=>({...r,site:"flatkey.ai",property:"541304395",sourceTimezone:"America/Los_Angeles",
  timezone:"America/Los_Angeles",method:"native_scalar",complete:true,scope:"seo-earned-sessions-v2",
  registrationScope:"property-distinct-first-user-v1",registrations:50,organicRegistrations:n,
  intervalStart:r.start+"T08:00:00Z",intervalEnd:new Date(Date.parse(r.end)+32*3600000).toISOString(),observedAt:"2026-12-23T03:00:00Z"});
 const input={daily:new Map(),periods:[],keywords:new Map(),acquisitions:[acquire(range,38),acquire(prior,37)]};
 assert.deepEqual(buildOverview(period,input).metrics.organicRegistrations,{current:38,previous:37,range});
 input.periods.push({...range,organicRegistrations:{value:11}});
 assert.equal(buildOverview(period,input).metrics.organicRegistrations.current,null);
 const dst={start:"2026-03-08",end:"2026-03-08"},site={domain:"flatkey.ai",ga4:"541304395",ga4TimeZone:"America/Los_Angeles"};
 const row=acquire(dst,2);
 assert.equal(exactRegistration([row],dst,site),null);
 assert.equal(exactRegistration([{...row,intervalEnd:"2026-03-09T07:00:00Z"}],dst,site).organicRegistrations,2);
});
test("global cluster observations sort by leading page while property totals remain unknown",()=>{
 const day={date:"2026-12-21",observedAt:"2026-12-23T03:00:00Z",property:"https://rackrate.org/",complete:true,
  kind:"gsc-page-queries",rows:[["a","first",1],["a","next",5],["b","last",4]].map(([query,p,clicks])=>({
   url:"https://rackrate.org/"+p,query,clicks,impressions:12,position:3}))};
 const data=buildLibrary([],{targets:[],site:"rackrate.org",asOf:null,pageDays:[day]});
 const page=libraryPage(data,new URLSearchParams("collection=global&sort=clicks"));
 assert.equal(page.rows[0].name,"全球");
 assert.equal(page.rows[0].pageSample.clicks,5);
 assert.equal(page.rows[0].stats,null);
 assert.equal(page.matched,2);
});
test("network failures keep the previous verified readback and the failed attempt",async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),"dashboard-"));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const folder=path.join(base,"data/2026-12-23");
 fs.mkdirSync(folder,{recursive:true});
 const before={steps:{readback:{status:"verified"}}};
 fs.writeFileSync(path.join(folder,"platform-readback.json"),JSON.stringify(before));
 const result=await run({now:new Date("2026-12-23T03:01:00Z"),base,api:async()=>{throw Error("unavailable");}});
 assert.equal(result.status,"partial");
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder,"platform-readback.json"))),before);
 assert.ok(fs.readdirSync(folder).some(f=>f.startsWith("platform-readback-unavailable-")));
});
