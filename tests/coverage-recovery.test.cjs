"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {gaSiteStatus,gaPageStatus}=require("../scripts/seo-loop/platform-sync.cjs");
const {reusablePage}=require("../scripts/seo-loop/coverage-recovery.cjs");
const date="2026-12-19";
const observedAt="2026-12-21T03:14:40.237Z";
const common={date,observedAt,country:"BR",property:"541304395",scope:"session-organic-search",
  source:"google-api",hostScope:"production-hosts-v1",complete:true};
const site=(overrides={},outer={})=>({date,observedAt,kind:"ga4-site:BR",complete:true,
  payload:{...common,kind:"ga4-site",registrationMetric:"sign_up_or_legacy_distinct_users",
    registrationEvidence:"reported_daily_row",registrations:0,sessions:7,...overrides},...outer});
const read=(...rows)=>gaSiteStatus(rows,date,"BR").at(-1);
const landing={hostname:"flatkey.ai",path:"/pt",sessions:4,registrations:1};
const page=(rows,overrides={})=>gaPageStatus([{date,observedAt,kind:"ga4-pages:BR",complete:true,
  payload:{...common,kind:"ga4-pages",hostnameDimension:"hostName",rows,...overrides}}],date,"BR");
test("explicit daily distinct-user rows preserve both measured zero and positive registrations",()=>{
  for(const registrations of [0,2]){
    const result=read(site({registrations}));
    assert.equal(result.registrations,registrations);
    assert.equal(result.reason,null);
    assert.equal(result.sessions,7);
  }
});
test("legacy daily registration values without a reported row remain unknown",()=>{
  for(const registrationEvidence of [undefined,null,"missing_daily_row","legacy"]){
    for(const registrations of [0,2]){
      const result=read(site({registrationEvidence,registrations}));
      assert.equal(result.registrations,null);
      assert.notEqual(result.reason,null);
      assert.equal(result.sessions,7);
    }
  }
});
test("partial registration evidence never enters verified coverage or overwrites valid sessions",()=>{
  for(const record of [site({complete:false}),site({},{complete:false}),site({registrationMetric:"sign_up_success"})]){
    const result=read(record);
    assert.equal(result.registrations,null);
    assert.equal(result.sessions,7);
  }
  assert.equal(read(site({registrationEvidence:"missing_daily_row",registrations:null,complete:false},
    {complete:false})).reason,"missing-registration-row");
});
test("cross-market, duplicate and mismatched site metrics cannot certify a registration",()=>{
  for(const row of [site({country:"US"}),site({source:"browser-export"}),site({property:"1"}),
    site({hostScope:undefined}),site({date:"2026-12-18"}),site({kind:"gsc-site"})])
    assert.equal(read(row).registrations,null);
  assert.equal(read(site(),site()).registrations,null);
});
test("the global registration view requires its own reported row and excludes country slices",()=>{
  const globalRow=site({country:undefined},{kind:"ga4-site"});
  const globalRead=r=>gaSiteStatus([r],date,"all").at(-1);
  assert.equal(globalRead(globalRow).registrations,0);
  assert.equal(globalRead({...globalRow,payload:{...globalRow.payload,country:"BR"}}).registrations,null);
  delete globalRow.payload.registrationEvidence;
  assert.equal(globalRead(globalRow).registrations,null);
});
test("cached legacy attribution positives cannot bypass the landing evidence gate",()=>{
  const cached={...page([landing]),observedAt};
  const accepts=v=>reusablePage(v,observedAt,date,"BR");
  assert.equal(accepts(cached),true);
  for(const change of [{registrations:true,reason:null},{market:"US"},{hash:"x"},{observedAt:null},{sessions:false}])
    assert.equal(accepts({...cached,...change}),false);
});
test("an event host never proves the signup landing host, even with complete counters or an empty list",()=>{
  for(const rows of [[landing],[],[{...landing,registrations:0}]]){
    const entry=page(rows);
    assert.equal(entry.registrations,false);
    assert.equal(entry.reason,"unverified-landing-host");
    assert.equal(entry.sessions,true);
  }
});
test("an unrecognized subdomain and duplicated page cannot inflate session coverage",()=>{
  for(const rows of [[{...landing,hostname:"staging.flatkey.ai"}],[landing,landing]])
    assert.equal(page(rows).sessions,false);
  assert.equal(page([{...landing,hostname:"console.flatkey.ai",registrations:null}],{
    registrationMissingReason:"landing_host_attribution_unverified",sessionsComplete:true,complete:false}).sessions,true);
});
