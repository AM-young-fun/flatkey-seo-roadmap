"use strict";
const {createHash}=require("node:crypto");
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const quota=value=>Number.isSafeInteger(value)&&value>=0;

function accountingRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload?.success===true&&Array.isArray(payload.data?.items)) return payload.data.items;
  throw Error("unrecognized local usage log envelope");
}

function decodeOther(raw) {
  try { return typeof raw==="string"?JSON.parse(raw):raw; }
  catch { return null; }
}

// Do not use fuzzy IDs, the polling request ID, model plus time, or usage
// counts for the join. Even an absolute quota line is only the captured
// observation until the operator binds owner, coverage and final settlement.
function reconcileVideoUsage(slots,payload) {
  const byTask=new Map();
  for (const slot of slots) {
    if (!slot.providerTaskId || byTask.has(slot.providerTaskId)) throw Error("ambiguous original video task");
    byTask.set(slot.providerTaskId,{slot,rows:[]});
  }
  const logs=payload===undefined?[]:accountingRows(payload);
  const ownersByLog=new Map(),conflictingLogs=new Set();
  let unmapped=0;
  for (const row of logs) {
    const other=decodeOther(row?.other);
    const task=byTask.get(other?.task_id);
    if (!task || ![2,6].includes(row.type)) {unmapped++;continue;}
    if (ownersByLog.has(row.id)&&ownersByLog.get(row.id)!==other.task_id) conflictingLogs.add(row.id);
    ownersByLog.set(row.id,other.task_id);
    task.rows.push({row,other});
  }
  const results=[];
  for (const {slot,rows} of byTask.values()) {
    const issues=new Set(),lines=[],seen=new Map();
    for (const {row,other} of rows) {
      if (conflictingLogs.has(row.id)) {
        issues.add("log-id-bound-to-other-task");
        continue;
      }
      if (row.model_name!==slot.generator ||
          !Number.isSafeInteger(row.id)||row.id<=0||!quota(row.quota)||!quota(row.created_at)||row.created_at===0) {
        issues.add("mismatched-usage-row");
        continue;
      }
      const digest=hash(row);
      if (seen.has(row.id)) {
        if (seen.get(row.id)!==digest) issues.add("conflicting-log-id");
        continue;
      }
      seen.set(row.id,digest);
      const prefix="accepted-accounting:";
      const acceptedId=prefix+slot.providerTaskId.slice(-(64-prefix.length));
      const absolute=row.request_id===acceptedId&&row.type===2;
      const signed=row.type===6?-row.quota:row.quota;
      const before=other.pre_consumed_quota,after=other.actual_quota;
      if (absolute && (!quota(after)||after!==row.quota) ||
          !absolute && (before!==undefined||after!==undefined) &&
          (!quota(before)||!quota(after)||before+signed!==after)) issues.add("quota-reconciliation-mismatch");
      lines.push({id:row.id,sha256:digest,createdAt:row.created_at,kind:absolute?"absolute":
        row.type===6?"refund":"consume",quota:row.quota,signedQuota:absolute?null:signed,
        actualQuota:quota(after)?after:null,previousQuota:quota(before)?before:null,
        videoBillingFields:["video_billing","video_billing_units"].filter(key=>Object.hasOwn(other,key))});
    }
    lines.sort((a,b)=>a.createdAt-b.createdAt||a.id-b.id);
    let observedQuota=null;
    for (const line of lines) {
      if (line.kind==="absolute") {
        if (observedQuota!==null) issues.add("duplicate-absolute-quota");
        observedQuota=line.actualQuota;
      } else if (line.actualQuota!==null) {
        if (observedQuota!==null&&observedQuota!==line.previousQuota) issues.add("disconnected-quota-adjustment");
        observedQuota=line.actualQuota;
      } else if (observedQuota!==null) {
        // A later row with no start/end amounts may be a full refund or
        // another event. Keep the line without guessing a final balance.
        observedQuota=null;
        issues.add("unclassified-accounting-line");
      }
    }
    results.push({model:slot.model,scene:slot.scene,taskId:slot.taskId,providerTaskId:slot.providerTaskId,
      exactRows:rows.length,lines,issues:[...issues],observedQuota:issues.size?null:observedQuota,
      settledCostMicros:null,billingReconciled:false,resubmitAllowed:false});
  }
  return {totalOriginalTasks:results.length,localLogRows:logs.length,unmappedRows:unmapped,
    matchedTasks:results.filter(row=>row.lines.length&&!row.issues.length).length,
    settledTasks:0,results,resubmitAllowed:false};
}
module.exports={reconcileVideoUsage};
