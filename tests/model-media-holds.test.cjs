"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {reconcileVideoUsage}=require("../scripts/seo-loop/model-video-accounting.cjs");

// This fixture has no production identities or accounting evidence. A matched
// charge, a refund and a polling ID must never grant settlement or a retry.
function originalSlots() {
  return Array.from({length:49},(_,i)=>({
    model:"fixture-model-"+Math.floor(i/7),generator:"fixture-generator",
    taskId:"fixture-order-"+Math.floor(i/7),providerTaskId:"fixture-video-"+i,scene:"fixture-scene-"+i%7
  }));
}

test("49 independent video tasks remain held without final accounting",()=>{
  const slots=originalSlots();
  const empty=reconcileVideoUsage(slots);
  assert.equal(empty.totalOriginalTasks,49);
  assert.equal(empty.matchedTasks,0);
  assert.equal(empty.settledTasks,0);
  assert.equal(empty.resubmitAllowed,false);
  assert.ok(empty.results.every(row=>row.observedQuota===null && row.settledCostMicros===null &&
    row.billingReconciled===false && row.resubmitAllowed===false));

  const logs=slots.map(({generator,providerTaskId},i)=>({
    id:i+1,created_at:1,type:2,quota:10,model_name:generator,request_id:"accepted-accounting:"+providerTaskId,
    other:{task_id:providerTaskId,actual_quota:10}
  }));
  const refund={...logs[0],id:50,created_at:2,type:6,quota:4,request_id:"fixture-refund",
    other:{task_id:slots[0].providerTaskId,pre_consumed_quota:10,actual_quota:6}};
  const poll={...logs[1],id:51,request_id:slots[1].providerTaskId,other:{task_id:"fixture-unrelated"}};
  const result=reconcileVideoUsage(slots,[refund,poll,...logs]);
  assert.equal(result.unmappedRows,1);
  assert.equal(result.matchedTasks,49);
  assert.equal(result.settledTasks,0);
  assert.equal(result.resubmitAllowed,false);
  assert.deepEqual(result.results.map(row=>row.providerTaskId),slots.map(slot=>slot.providerTaskId));
  assert.deepEqual(result.results[0].lines.map(line=>line.kind),["absolute","refund"]);
  assert.equal(result.results[0].observedQuota,6);
  assert.ok(result.results.slice(1).every(row=>row.observedQuota===10 && row.lines.length===1));
  assert.ok(result.results.every(row=>row.settledCostMicros===null && row.billingReconciled===false &&
    row.resubmitAllowed===false));
});

test("a duplicate or missing original ID cannot replace a video task",()=>{
  const slots=originalSlots();
  for (const providerTaskId of [slots[0].providerTaskId,undefined]) {
    const changed=[...slots.slice(0,-1),{...slots.at(-1),providerTaskId}];
    assert.throws(()=>reconcileVideoUsage(changed),/ambiguous original video task/);
  }
});

// Absence alone is optional. Existing links, corrupt bytes, missing replay
// dependencies and mismatched proofs must still fail the real checks.
const archive=path.resolve(__dirname,"../.local/cluster-reform-20261221/continue/dispatch22/36/replay-continuation.json");
const archived=fs.lstatSync(archive,{throwIfNoEntry:false});
const privateOnly={skip:archived ? false : "private media replay archive absent"};
function originalEvidence() {
  const reader=require("../scripts/seo-loop/model-media-holds.cjs");
  const handoff=reader.recoveryHandoff();
  const bytes=fs.readFileSync(archive);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),handoff.sha256);
  return {...reader,handoff,report:JSON.parse(bytes)};
}

test("known Grok social-ad rejection survives a poster rename or an asset re-encode",privateOnly,()=>{
  const {report,rejectedAsset}=originalEvidence();
  const model="grok-imagine-image-2.0";
  const originalModel=report.models.find(row=>row.id===model);
  const task=originalModel.taskId;
  const {assetHash:rejected,originalHash:original}=originalModel.slots.find(row=>row.scene==="social-ad");
  assert.ok(task && rejected && original);
  const slot={scene:"social-ad",asset:"/renamed.webp",assetHash:rejected};
  assert.equal(rejectedAsset(model,task,slot),true);
  assert.equal(rejectedAsset(model,task,{...slot,assetHash:"replacement",posterHash:rejected}),true);
  assert.equal(rejectedAsset(model,task,{...slot,assetHash:"replacement"},original),true);
  assert.equal(rejectedAsset(model,task,{...slot,assetHash:"distinct"}, "distinct-original"),false);
  assert.equal(rejectedAsset(model,task,{...slot,scene:"product-ui"}),false);
  assert.equal(rejectedAsset("other-model",task,slot),false);
});

test("the known Vietnamese label holds only the original locale, task and bound scene",privateOnly,()=>{
  const {report,rejectedLabel}=originalEvidence();
  const model="happywan",task=report.models.find(row=>row.id===model).taskId;
  assert.ok(task);
  const slot={scene:"film-concept-production",asset:"/original.mp4"};
  const view={locale:"vi",snapshots:[{cards:[{media:{src:slot.asset},label:"Đội ý tưởng điện ảnh và hậu kỳ"}]}]};
  assert.equal(rejectedLabel(model,task,slot,view),true);
  assert.equal(rejectedLabel(model,task,slot,{...view,locale:"en"}),false);
  assert.equal(rejectedLabel(model,"unrelated",slot,view),false);
  assert.equal(rejectedLabel(model,task,{...slot,asset:"/other.mp4"},view),false);
  view.snapshots[0].cards[0].label="fixture for a separately reviewed replacement";
  assert.equal(rejectedLabel(model,task,slot,view),false);
});

test("the existing launch replay carries the exact three recovery scopes without spending or resubmission",privateOnly,()=>{
  const {handoff,report}=originalEvidence();
  const projected=require("../scripts/seo-loop/recovered-inputs.cjs").project("launch");
  assert.deepEqual(projected.mediaHandoff,handoff);
  assert.equal(handoff.rejected.length,1);
  assert.equal(handoff.localization.length,7);
  assert.equal(handoff.max.model,"minimax-h3-max-uncensored");
  assert.ok(report.max.taskId);
  assert.equal(handoff.max.taskId,report.max.taskId);
  assert.deepEqual(handoff.max.slots.map(row=>row.scene),report.max.slots.map(row=>row.scene));
  assert.equal(handoff.max.resubmitAllowed,false);
  assert.equal(handoff.videoAccounting.settled,0);
  assert.equal(handoff.videoAccounting.resubmitAllowed,false);
  assert.equal(handoff.max.slots.length,7);
  assert.equal(handoff.max.generationAllowed,false);
  assert.equal(handoff.videoAccounting.slots.length,49);
  const keys=new Set(handoff.videoAccounting.slots.map(x=>x.flatkeyTaskId));
  assert.equal(keys.size,49);
  assert.ok(handoff.videoAccounting.slots.every(x=>x.submitReceiptHash&&x.downloadReceiptHash&&
    x.completionReceiptHash&&x.resubmitAllowed===false));
  assert.equal(handoff.resubmitAllowed,false);
  assert.equal(handoff.releaseAllowed,false);
  assert.equal(handoff.paidRequests,0);
});
