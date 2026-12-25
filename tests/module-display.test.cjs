"use strict";
require("./register-ui-modules.cjs");
const {test}=require("node:test"),assert=require("node:assert/strict");
const {signalSchema}=require("../src/lib/seo-signals.ts");
const {trafficDisplay}=require("../src/lib/traffic-display.ts");
const at="2026-03-09T10:00:00Z";
function sample(){
 const peers=["jev-llm.com","mochichatbot.com","modelfit.cc","rackrate.org","rougecue.org"].map((site,i)=>({
 site,sessions:null,source:null,at:null,sourceTimezone:i===2||i===3?"Asia/Shanghai":"America/Los_Angeles",
 method:null,freshness:null,reason:"missing_aligned_window"}));
 const w={start:"2026-03-02",end:"2026-03-08",intervalStart:"2026-03-02T08:00:00Z",intervalEnd:"2026-03-09T07:00:00Z",landing:null,peers,organic:{source:"b".repeat(64),at,freshness:"observed",currency:"USD",payers:1,events:2,micros:12345678},all:null};
 return {site:"flatkey.ai",channel:"module-traffic",day:"2026-03-09",cutoff:w.end,observedAt:at,source:"a".repeat(64),releaseAllowed:false,reportingZone:"America/Los_Angeles",scope:"ga4-organic-landing-purchase-v1",windows:[w,{...w,start:"2026-02-23",end:"2026-03-01",intervalStart:"2026-02-23T08:00:00Z",intervalEnd:w.intervalStart,organic:null}]};
}
test("LA spring boundary and private proof suppression",()=>{
 const r=signalSchema.parse(sample()),view=trafficDisplay(r,"2026-03-02",r.cutoff);
 assert.equal(view[0].organic.micros,12345678);
 assert.equal(JSON.stringify(view).includes("source"),false);
 assert.equal(trafficDisplay(r,"2026-03-03",r.cutoff),null);
});
for(const [name,change] of Object.entries({
 "wrong DST":w=>w.intervalEnd="2026-03-09T08:00:00Z",
 "empty treated as zero":w=>w.peers[0].sessions=0,
 "wrong property clock":w=>w.peers[2].sourceTimezone="America/Los_Angeles",
 "wrong cohort":w=>w.organic.payers=3,
 "duplicate proof":w=>w.all=w.organic
}))test(name,()=>{const r=sample();change(r.windows[0]);assert.equal(signalSchema.safeParse(r).success,false);});
