const test=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {reservations}=require("../scripts/seo-loop/cluster-workflow.cjs");
const {projectReservations}=require("../src/lib/services/cluster-reservations.ts");
const {clusterWeek}=require("../src/lib/cluster-week.ts");
const {advanceSignal,signalSchema}=require("../src/lib/seo-signals.ts");
const {overviewPeriod}=require("../src/lib/library-overview.ts");
const start="2026-12-25",end="2026-12-31",now=new Date("2026-12-24T12:20:00Z");
const sites=["rackrate.org","modelfit.cc","rougecue.org"];
function input(){
 const rows=[0,1,2,3,4,5].map(i=>({
  id:"id"+i,siteDomain:i===5?sites[1]:sites[0],version:1,kind:"landing",status:"ready",
  weekStart:i>=4?"2026-12-28":"2026-12-21",dueAt:(i>=4?"2026-12-28":start)+"T10:30:00+08:00",
  pageUrl:"https://"+(i===5?sites[1]:sites[0])+"/page/"+i,keyword:"private",title:"private"
 }));
 const plan={id:"plan",version:43,weekStart:"2026-12-28",targets:{executionRange:{start,end}},status:"scheduled",taskIds:rows.map(r=>r.id)};
 const wait={week:start,revision:1,digest:"c".repeat(64),waitlist:["id3"]};
 return {plan,rows,wait};
}
const view=({plan,rows,wait})=>reservations(start,plan,1,rows,wait,now);
const record=(kind,payload)=>({kind,payload,recordId:payload.id??start,weekStart:payload.weekStart??start,version:payload.version??payload.revision});
function records(){
 const {plan,rows,wait}=input();
 return [record("plan",plan),record("flatkey_editorial_v2",{version:1,start}),record("cluster_waitlist_v1",wait),
  ...rows.map(r=>record("task",r))];
}
test("one Friday plan includes two Monday buckets, distinguishes waitlist and reservations, no draft details",()=>{
 const r=view(input());
 assert.deepEqual(projectReservations(start,records(),now),r);
 assert.deepEqual(r.sites.map(s=>[s.target,s.reserved,s.remaining,s.allocation.research,s.allocation.waitlist]),
   [[15,4,11,4,1],[15,1,14,1,0],[2,0,2,0,0]]);
 assert.equal(r.sites[0].tasks.find(t=>t.id==="id3").action,"waitlist");
 assert.equal(r.sites[0].tasks.find(t=>t.id==="id3").counted,false);
 assert.equal(r.write||r.claimAllowed||r.releaseAllowed,false);
 assert.doesNotMatch(JSON.stringify(r),/private|https:|keyword|draftStartedAt|sourceHash|contentVersion/);
 const p=clusterWeek(overviewPeriod(start,now),[],r);
 assert.equal(p.sites.filter(s=>s.plan).length,3);
 assert.deepEqual(p.sites.find(s=>s.domain===sites[0]).plan,r.sites[0]);
});
test("an ambiguous, deleted, overlaid or misdated task cannot produce a verified plan",()=>{
 for(const mutate of [
  x=>x.rows.pop(),x=>x.rows.push(x.rows[0]),x=>x.plan.taskIds.push("id1"),x=>x.rows[0].version=0,
  x=>x.rows[0].deletedAt="2026-12-23",x=>x.rows[0].weekStart="2026-12-28",
  x=>x.rows[3].status="drafting",x=>x.rows[3].contentVersion="v",x=>x.rows[3].pageUrl=x.rows[2].pageUrl,
  x=>x.plan.status="draft",x=>x.plan.targets.executionRange.end="2027-01-01",
  x=>x.rows[0].dueAt="2026-12-27T10:00:00+08:00",x=>x.wait.waitlist.push("id3"),x=>x.wait.waitlist=["missing"],
  x=>x.wait.waitlist=["id2"],x=>x.wait.revision=0,x=>x.rows[0].siteDomain="private.test",
 ]){
  const x=input();mutate(x);assert.throws(()=>view(x),/unverified_cluster_week/);
 }
 const a=records();a[1].version++;
 assert.throws(()=>projectReservations(start,a,now),/invalid_workflow_row/);
 assert.equal(projectReservations(start,records().slice(1),now),null);
 assert.equal(projectReservations(start,[...records(),records()[0]],now),null);
});
test("existing drafts keep their priority, excess without a verified waitlist remains under review",()=>{
 const x=input();x.wait={week:start,revision:0,digest:null,waitlist:[]};
 x.rows[3].status="drafting";
 const t=view(x).sites[0];
 assert.equal(t.tasks.find(t=>t.id==="id3").action,"preserve");
 assert.equal(t.tasks.filter(r=>r.action==="over-capacity").length,1);
 assert.equal(t.allocation.waitlist,0);assert.equal(t.allocation.research,3);
});
function baseline(){
 return {channel:"cluster-baseline",site:"flatkey.ai",day:"2026-12-24",observedAt:now.toISOString(),
  source:"a".repeat(64),projection:"b".repeat(64),acceptance:"c".repeat(64),releaseAllowed:false,
  window:{start:"2026-11-22",end:"2026-12-19",cutoff:"2026-12-19",asOf:"2026-12-21"},
  rows:sites.map(siteDomain=>({siteDomain,phase:"before-readback",readbackDay:"2026-12-21",firstFullDay:"2026-12-22",
   links:2,taggedLinks:1,outboundClicks:0,taggedSessions:1,referralSessions:null,
   baseline:{sessions:6,organicSessions:0,pageViews:9,clicks:1,impressions:47,position:8.8,indexSample:3,
    indexPass:2,rankedTargets:null,top10:null}}))};
}
test("a historical pre-launch baseline survives a missing live panel without manufacturing today's traffic or plan",()=>{
 const report=baseline(),stored=advanceSignal(null,{expectedRevision:0,report},now);
 const result=clusterWeek(overviewPeriod(null,now),[],undefined,[],null,stored);
 for(const s of result.sites){
  assert.equal(s.current.sessions,null);assert.equal(s.plan,null);
  if(s.monitor) {assert.equal(s.coldStart,null);continue;}
  assert.equal(s.coldStart.sourceDay,"2026-12-21");assert.equal(s.coldStart.stale,true);
  assert.equal(s.coldStart.migration,null);assert.equal(s.coldStart.evidence.baseline.organicSessions,0);
  assert.equal(s.coldStart.evidence.attribution.referralSessions,null);
  assert.equal(s.coldStart.evidence.attribution.conversionRate,null);
 }
 const older=clusterWeek(overviewPeriod("2026-12-11",now),[],undefined,[],null,stored);
 assert(older.sites.every(s=>!s.coldStart));
 assert.doesNotMatch(JSON.stringify(result),/a{64}|b{64}|c{64}/);
 assert.throws(()=>advanceSignal(stored,{expectedRevision:1,report:{...report,source:"d".repeat(64)}},now),/source_conflict/);
});
test("baseline input rejects foreign sites, invalid periods, attribution inflation and private fields",()=>{
 for(const mutate of [
  r=>r.rows[1].siteDomain=sites[0],r=>r.rows[0].siteDomain="flatkey.ai",r=>r.rows[2].joinedRegistrations=1,
  r=>r.rows[2].phase="after-readback",r=>r.window.start="2026-11-23",r=>r.rows[0].baseline.indexPass=4,
  r=>r.rows[1].baseline.top10=1,r=>r.rows[0].readbackDay="2026-12-19",r=>r.rows[0].baseline.organicSessions=7,
  r=>r.rows[0].taggedLinks=4,r=>r.rows[1].baseline.sessions=undefined,r=>r.projection=r.acceptance,
  r=>r.window.asOf="2026-12-25",r=>r.releaseAllowed=true,r=>r.rows[0].email="private",
 ]){
  const r=baseline();mutate(r);assert.equal(signalSchema.safeParse(r).success,false);
 }
});
