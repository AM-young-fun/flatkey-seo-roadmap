const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
require("./register-ui-modules.cjs");
const {clusterInput,prepareDisposition,claimId,receipt}=require("../src/lib/cluster-disposition.ts");
const now=new Date("2026-12-24T09:26:00Z"),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
function fixture(){
 const tasks=Array.from({length:4},(_,i)=>({id:"task"+i,dueAt:"2026-12-25T1"+i+":00:00+08:00",kind:"landing",status:"ready",siteDomain:"modelfit.cc",version:1}));
 const plan={id:"p",version:43,taskIds:tasks.map(t=>t.id),status:"scheduled",targets:{executionRange:{start:"2026-12-25",end:"2026-12-31"}}};
 const sites=["rackrate.org","modelfit.cc","rougecue.org"].map((siteDomain,i)=>({
   siteDomain,target:i===2?2:15,daily:i===2?null:3,weekly:i===2?2:null,vacant:[15,12,2][i],
   rows:i!==1?[]:tasks.map(({id,version,dueAt},j)=>({id,version,dueAt,sourceHash:hash(id),action:j===3?"waitlist":"research",slot:j===3?null:{date:"2026-12-25",index:j+1},checks:[]}))
 }));
 const proposal={schema:"cluster-adjustment-v1",day:"2026-12-24",week:"2026-12-25",planId:"p",version:43,agendaVersion:1,agendaSha256:hash(1),calendarSha256:hash(2),sites,claimAllowed:false,releaseAllowed:false};
 return {tasks,plan,proposal};
}
function run(f,busy=new Set()){
 const {tasks,plan,proposal}=f;
 const input=clusterInput.parse({proposal:{...proposal,digest:hash(proposal)},expectedRevision:0,expectedPlanDigest:hash(plan)});
 return prepareDisposition(input,plan,tasks,1,hash(plan),busy,now);
}
test("waitlist is limited to genuine overflow with no transfer across sites",()=>{
 const f=fixture(),before=structuredClone(f);
 // An empty day later in the same week must be considered before demotion.
 assert.throws(()=>run(f));
 assert.deepEqual(f,before);
});
function full(){
 const f=fixture(),s=f.proposal.sites[1];
 for(const day of [28,29,30,31])for(const i of [1,2,3]){
   const date="2026-12-"+day,id="next"+day+i,dueAt=date+"T1"+i+":00:00+08:00";
   f.tasks.push({...f.tasks[0],id,dueAt});f.plan.taskIds.push(id);
   s.rows.push({...s.rows[0],id,dueAt,slot:{date,index:i}});
 }
 s.vacant=0;return f;
}
test("one excess task, immutable source, separate readback, no permission",()=>{
 const f=full(),before=structuredClone(f),r=run(f);
 assert.deepEqual(r.waitlist,["task3"]);assert.deepEqual(f,before);
 assert.equal(receipt(r.week,r).revision,1);assert.equal(receipt(r.week).digest,null);
 assert.equal(receipt(r.week,r).claimAllowed,false);
});
test("version drift, started tasks, wrong sites, forged slots and live leases are rejected",()=>{
 for(const mutate of [f=>f.plan.version++,f=>f.proposal.agendaVersion++,f=>f.tasks[3].status="drafting",
  f=>f.tasks[3].contentVersion="v1",f=>f.tasks[0].siteDomain="flatkey.ai",f=>f.tasks[3].version++,
  f=>f.proposal.sites[1].rows[0].action="waitlist",f=>f.proposal.sites[1].rows.pop(),
  f=>f.proposal.sites[1].rows[3].slot={date:"2026-12-25",index:1},f=>f.proposal.claimAllowed=true]){
  const f=full();mutate(f);assert.throws(()=>run(f));
 }
 assert.throws(()=>run(full(),new Set([claimId("task3")])));
});
