const {test}=require("node:test"),assert=require("node:assert/strict");
const {metrics,pageEvidence,canUpgrade}=require("../scripts/seo-loop/source-coverage.cjs");
const {reportedRegistration}=require("../scripts/seo-loop/coverage-recovery.cjs");
require("./register-ui-modules.cjs");
const {analyticsHash,prepareAnalyticsCorrection}=require("../src/lib/analytics-correction.ts");
const {analyticsObservationSchema}=require("../src/lib/seo-analytics.ts");
const {sourceCoverageSchema}=require("../src/lib/source-coverage.ts");
const {CLUSTER_SITES}=require("../src/lib/seo-cluster-sites.ts");
const old={date:"2026-11-25",observedAt:"2026-11-27T12:00:00.000Z",source:"google-api",country:"US",complete:false};
const at="2026-12-20T10:00:00.000Z", proof="a".repeat(64);
function correction(before,observation){
  return prepareAnalyticsCorrection({requestId:"analytics-correction:verified-test",action:"complete_observation",
    evidenceHash:proof,expectedPayloadHash:analyticsHash(before),expectedObservedAt:before.observedAt,
    reason:"Independent readback of original scope",observation},{payload:before,observedAt:new Date(before.observedAt),complete:before.complete});
}
test("a single daily scalar requires an explicit, unthresholded row in the property timezone",()=>{
 const r={metadata:{timeZone:"America/Los_Angeles"},rowCount:1,metricHeaders:[{name:"totalUsers"},{name:"eventCount"}],
  rows:[{metricValues:[{value:"0"},{value:"0"}]}]};
 assert.equal(metrics(r,[])[0].users,0);
 for(const edit of [{rows:[]},{metadata:{timeZone:"UTC"}},{metadata:{...r.metadata,subjectToThresholding:true}},
    {rowCount:0,rows:[]},{rows:[{dimensionValues:[{value:"0"}],...r.rows[0]}]}])assert.throws(()=>metrics({...r,...edit},[]));
});
test("only signup fields can be upgraded, proof cannot be dropped or used to replace sessions",()=>{
 const before={...old,kind:"ga4-site",scope:"session-organic-search",property:"541304395",hostScope:"production-hosts-v1",sessions:8,
  registrations:null,registrationEvidence:"missing_daily_row",registrationMetric:"sign_up_or_legacy_distinct_users"};
 const after={...before,complete:true,observedAt:at,registrationEvidence:"single_day_scalar",registrationProof:proof,registrations:0};
 assert.deepEqual(correction(before,after).payload,after);
 assert.ok(reportedRegistration({complete:true,payload:after}));
 assert.ok(canUpgrade(before,after));
 for(const edit of [{sessions:9},{country:"BR"},{registrationProof:undefined},{registrationProof:"b".repeat(64)},{observedAt:old.observedAt}])
   assert.throws(()=>correction(before,{...after,...edit}));
 assert.throws(()=>correction(after,after));
});
test("query readback cannot drop or change original search rows",()=>{
 const before={...old,kind:"gsc-page-queries",property:"https://rackrate.org/",rows:[{url:"https://rackrate.org/test",query:"a",clicks:1,impressions:3,position:2}]};
 const after={...before,complete:true,observedAt:at};
 assert.deepEqual(correction(before,after).payload,after);
 for(const rows of [[],[{...before.rows[0],clicks:2}]]){
   assert.equal(canUpgrade(before,{...after,rows}),false);
   assert.throws(()=>correction(before,{...after,rows}));
 }
});
test("visible rows never inherit the official byPage difference",()=>{
 const p={state:"partial",totals:{clicks:2,impressions:5},completeness:"totals_mismatch",pages:[]};
 const {rows,pageControl}=pageEvidence(p);
 const record={...old,kind:"gsc-pages",property:"sc-domain:flatkey.ai",rows,pageControl};
 assert.ok(analyticsObservationSchema.safeParse(record).success);
 assert.throws(()=>analyticsObservationSchema.parse({...record,complete:true}));
 assert.throws(()=>pageEvidence({...p,state:"final"}));
 assert.throws(()=>pageEvidence({...p,completeness:"row_limit"}));
});
test("no unknown path can be promoted into a URL or a complete landing report",()=>{
 const r={...old,kind:"ga4-pages",property:"541304395",scope:"session-organic-search",unassignedSessions:1,rows:[],sessionsComplete:false};
 assert.ok(analyticsObservationSchema.safeParse(r).success);
 assert.throws(()=>analyticsObservationSchema.parse({...r,sessionsComplete:true}));
});
test("the display requires each site, market and date, matched event totals and safe paths",()=>{
 const days=Array.from({length:28},(_,i)=>new Date(Date.UTC(2026,10,i+1)).toISOString().slice(0,10));
 const m=["US","JP","BR","ES"];
 const pages=["flatkey.ai",...CLUSTER_SITES.map(r=>r.domain)].flatMap(site=>m.flatMap(market=>days.map(date=>({
  site,market,date,clicks:0,impressions:1,visibleClicks:0,visibleImpressions:0,visibleRows:0}))));
 const registrations=[...m,"all"].flatMap(market=>days.slice(-7).map(date=>({market,date,users:1,events:1,scalar:false})));
 const paths=registrations.map(({market,date,users,events})=>({market,date,users,events,path:"/blog/test"}));
 const input={start:days[0],end:days.at(-1),observedAt:at,pages,registrations,paths};
 assert.ok(sourceCoverageSchema.safeParse(input).success);
 for(const edit of [{pages:[pages[1],...pages.slice(1)]},{paths:[]},{paths:[{...paths[0],path:"/?key=hidden"},...paths.slice(1)]}])
  assert.equal(sourceCoverageSchema.safeParse({...input,...edit}).success,false);
});

test("an incomplete site control can only be confirmed with identical metrics",()=>{
 const before={...old,kind:"gsc-site",property:"https://rackrate.org/",clicks:3,impressions:15,position:3.2};
 const after={...before,complete:true,observedAt:at};
 assert.deepEqual(correction(before,after).payload,after);
 assert.equal(canUpgrade(before,after),true);
 for(const edit of [{clicks:4},{impressions:16},{position:3.1}]){
   assert.throws(()=>correction(before,{...after,...edit}));
   assert.equal(canUpgrade(before,{...after,...edit}),false);
 }
});
test("JSON roundtrip compares full records after hash disagreement, only bounded average position noise is accepted",async()=>{
 const {matchesPayload,verifyDays}=require("../scripts/seo-loop/analytics-readback.cjs");
 const a={...old,kind:"gsc-site",property:"https://rackrate.org/",clicks:3,impressions:34,position:10.441176470588236};
 const b={...a,position:10.44117647058824},kind="gsc-site:US:rackrate.org";
 assert.ok(matchesPayload(b,a));
 for(const edit of [{clicks:4},{country:"BR"},{position:10.4411764705885},{position:null}])assert.ok(!matchesPayload({...b,...edit},a));
 const row={date:a.date,kind,complete:false,hash:analyticsHash(b)};
 const run=payload=>verifyDays(kind,[a],[row],async()=>[{...row,payload}]);
 assert.equal((await run(b))[0].status,"position_precision");
 assert.equal((await run({...b,clicks:4}))[0].status,"conflict");
});
