"use strict";
// A numeric legacy value need not have come from an explicit daily row.
// Match the current collector's daily evidence requirement even for zero.
const hosts=new Set(["flatkey.ai","www.flatkey.ai","console.flatkey.ai"]);
const count=v=>Number.isSafeInteger(v)&&v>=0;
function verifiedSource(p) {
  return p.source==="google-api" || p.source==="browser-export" &&
    require("./browser-analytics.cjs").create().verified(p);
}
function reportedRegistration(row){
  const p=row.payload;
  return verifiedSource(p) && row.complete===true && p.complete===true &&
    (p.registrationEvidence==="reported_daily_row" ||
      (p.registrationEvidence==="single_day_scalar" && /^[a-f0-9]{64}$/.test(p.registrationProof) &&
        p.source==="google-api" && p.property==="541304395" && p.hostScope==="production-hosts-v1")) &&
    p.registrationMetric==="sign_up_or_legacy_distinct_users" &&
    count(p.sessions) && count(p.registrations);
}
function landingSessions(p){
  if(!verifiedSource(p) || (p.sessionsComplete!==true && p.complete!==true)) return false;
  const seen=new Set();
  for(const r of p.rows){
    if(!hosts.has(r?.hostname) || typeof r.path!=="string" || !r.path.startsWith("/") ||
        r.path.startsWith("//") || !count(r.sessions)) return false;
    const key=JSON.stringify([r.hostname,r.path]);
    if(seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}
function reusablePage(v,observedAt,date,market){
  // Earlier cached positives relied on the event host, not the entry host.
  return !!observedAt && v.observedAt===observedAt && v.date===date && v.market===market &&
    typeof v.hash==="string" && /^[a-f0-9]{64}$/.test(v.hash) && v.sessions===true &&
    v.registrations===false && v.reason==="unverified-landing-host";
}
module.exports={reportedRegistration,landingSessions,reusablePage,verifiedSource};
