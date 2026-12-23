"use strict";

// Read a sealed CTR run. Never copy the browser archive, draft or access
// material into the platform observation, and never grant a production slot.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {shift}=require("../lib/keyword-day.cjs");
const {reviewedCases}=require("./ctr-reviewed.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
function bytes(file) {
  assert(fs.lstatSync(file).isFile() && path.resolve(file)===fs.realpathSync(file),"invalid_ctr_evidence");
  return fs.readFileSync(file);
}
const key=q=>q.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");
function ctrProjection(root,day,mode="daily") {
  assert(["manual","daily"].includes(mode) && /^\d{4}-\d\d-\d\d$/.test(day) && shift(day,0)===day);
  const folder=path.join(root,mode,day);
  const latest=bytes(path.join(folder,"latest.json"));
  assert(latest.equals(bytes(path.join(folder,"runs",sha(latest)+".json"))));
  const report=JSON.parse(latest);
  assert(/^[a-f0-9]{64}$/.test(report.snapshot));
  const raw=bytes(path.join(root,"snapshots",report.snapshot+".json"));
  assert.equal(sha(raw),report.snapshot);
  const input=JSON.parse(raw);
  assert.equal(report.mode,mode);
  for(const r of [report,input]){
    assert(r.day===day && r.version==="flatkey-ctr-v1" && r.capacity==="flatkey_ctr_extra" &&
      r.final===report.final && r.minimum===15 && r.releaseAllowed===false && r.claimAllowed===false &&
      r.sendAllowed===false && (r.paidRequests===0 || (r===input && !Object.hasOwn(r,'paidRequests'))) && r.issues.length===0,"partial_ctr_evidence");
  }
  const {current,prior}=input.windows;
  assert(current.end===report.final && current.start===shift(current.end,-27) &&
    prior.end===shift(current.start,-1) && prior.start===shift(prior.end,-27));
  const state=JSON.parse(bytes(path.join(root,"state.json")));
  const done=Object.values(state.deliveries).filter(r=>r.day===day);
  assert(done.every(r=>r.state==="verified" && r.score>=90 && r.qualityPassed===true &&
    state.seenVersions[r.draftHash]===r.id && r.releaseAllowed===false && !r.failed.length));
  const delivered=new Set(done.map(r=>r.url));
  assert(report.verified===delivered.size && report.shortfall===Math.max(0,15-delivered.size));
  const originals=new Map(input.candidates.map(row=>[row.id,row]));
  assert.equal(originals.size,input.candidates.length);
  assert.equal(Object.keys(input.queries).length,report.allQueries);
  const universe=[...report.queue,...report.blocked];
  assert.equal(new Set(universe.map(r=>r.id)).size,universe.length);
  assert.equal(new Set(universe.map(r=>r.url)).size,universe.length);
  assert(universe.length===originals.size && universe.length===report.allPages &&
    universe.every(r=>originals.get(r.id)?.url===r.url));
  assert.deepEqual(report.focus,report.queue.slice(0,report.shortfall).map(r=>r.id));
  const rows=report.queue.slice(0,report.shortfall).map(row=>{
    const r=originals.get(row.id),p=r.primary;
    assert(!delivered.has(row.url) && r.state==="review" && r.country===p.country &&
      r.url===p.landing && r.language===row.language && !r.linkedTasks.scheduled &&
      p.source==="byPage.country.query" && p.start===current.start && p.end===current.end);
    assert.deepEqual(row.primary,p);
    assert.deepEqual(row.linkedTasks,r.linkedTasks);
    assert.equal(row.id,"ctr-"+sha(JSON.stringify(["flatkey.ai",r.url])).slice(0,28));
    const head=state.heads[row.id];
    assert.equal(row.status,head?.state||"discovered");
    assert.equal(row.score,head?.score??null);
    if(["passed","ready_for_original_release"].includes(row.status))
      assert(head.qualityPassed===true && head.failed.length===0 && head.score>=90);
    const matches=input.candidates.filter(x=>x.url!==r.url &&
      x.localQueries.some(y=>y.country===p.country && key(y.rawQuery)===key(p.rawQuery)));
    return {id:r.id,url:r.url,country:r.country,language:r.language,queryLanguage:p.queryLanguage,
      query:p.rawQuery,impressions:p.impressions,clicks:p.clicks,position:p.position,days:p.observedDays,
      state:row.status,score:row.score,otherPages:matches.length,
      tasks:[...(r.linkedTasks.growth||[]),...(r.linkedTasks.delivery||[])]};
  });
  const reviews=reviewedCases(root,report,originals,state);
  return {day,mode,start:current.start,end:current.end,pages:report.allPages,queries:report.allQueries,
    eligible:report.queue.length,delivered:report.verified,target:15,rows,...(reviews.length?{reviews}:{}),releaseAllowed:false};
}
module.exports={ctrProjection};
