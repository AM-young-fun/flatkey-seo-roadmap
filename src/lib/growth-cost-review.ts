import {z} from "zod";
import {collectionHash,GrowthCollectionError,type GrowthCollectionState} from "./growth-collection";

export const correctedPeriod="2026-12-15";
export const originalHash="29236926b939dabc9da56b9e309c1095ba25ad49a0f0401b193cabeb2f9a539d";
export const correctedRun="serp-growth-"+correctedPeriod+"-"+originalHash.slice(0,16);
export const remainingApproval=z.object({
  action:z.literal("approveRemaining"),periodKey:z.literal(correctedPeriod),
  requestId:z.string().min(1).max(200),expectedVersion:z.number().int().min(8),
  manifestHash:z.literal(originalHash),receiptHash:z.string().regex(/^[a-f0-9]{64}$/),
  maxCostMicros:z.literal(10110000)
}).strict();
export type RemainingApproval=z.infer<typeof remainingApproval>;
export type FeeReview={
  actor:"human";approvedAt:string;previousVersion:number;priorConfigRevision:19;configRevision:20;
  manifestHash:string;receiptHash:string;paidIds:string[];remainingIdsHash:string;
  paidCount:100;remainingCount:1575;bookedMicros:660000;maxCostMicros:10110000;
  resolvePoisonedResults:false;priorError:"COST_LIMIT_EXCEEDED";
};
export function requirePriceProof(ok:unknown):asserts ok {
  if(!ok)throw new GrowthCollectionError("cost_review_mismatch","cost_review_mismatch",409);
}
type Run={
  id:string;periodKey:string;scope:string;cohortHash:string;queryCount:number;targetCount:number;
  estimatedCostMicros:number;reservedCostMicros:number;connectionVersion:number;configJson:unknown;
};
function isOriginal(run:Run){
  return run.id===correctedRun&&run.periodKey===correctedPeriod&&run.scope==="GROWTH_APPROVED"&&
    run.cohortHash===originalHash&&run.queryCount===1675&&run.targetCount===1680&&run.connectionVersion===3;
}
type Config={revision:number;paidEnabled:boolean;maxRunCostMicros:number;maxMonthCostMicros:number};
export function initialBudget(state:GrowthCollectionState,run:Run&{
  status:string;errorCode:string|null;completedAt:Date|null;actualCostMicros:number|null
},cfg:Config|null){
  const m=state.manifest;
  requirePriceProof(isOriginal(run)&&state.id===correctedPeriod&&state.runId===correctedRun&&
    state.version>=8&&!state.costReview&&m.hash===originalHash&&m.configRevision===19&&m.primaryMarketOnly&&
    m.maxCostMicros===10050000&&m.connectionVersion===3&&state.approval?.actor==="human"&&
    state.approval.manifestHash===originalHash&&state.approval.maxCostMicros===10050000&&
    run.status==="UNKNOWN"&&run.errorCode==="COST_LIMIT_EXCEEDED"&&run.completedAt===null&&
    run.reservedCostMicros===10050000&&run.estimatedCostMicros===10050000&&run.actualCostMicros===660000&&
    cfg?.revision===19&&!cfg.paidEnabled&&cfg.maxRunCostMicros===10050000&&cfg.maxMonthCostMicros===33594000);
}
export function verifiedPriceReview(run:Run):FeeReview|null{
  const review=(run.configJson as {costReview?:FeeReview}|null)?.costReview;
  if(!review)return null;
  requirePriceProof(isOriginal(run)&&review.actor==="human"&&review.manifestHash===originalHash&&
    review.priorConfigRevision===19&&review.configRevision===20&&review.previousVersion>=8&&
    Number.isFinite(Date.parse(review.approvedAt))&&review.priorError==="COST_LIMIT_EXCEEDED"&&
    /^[0-9a-f]{64}$/.test(review.receiptHash)&&/^[0-9a-f]{64}$/.test(review.remainingIdsHash)&&
    review.bookedMicros===660000&&review.maxCostMicros===10110000&&review.resolvePoisonedResults===false&&
    review.paidCount===100&&review.remainingCount===1575&&Array.isArray(review.paidIds)&&
    review.paidIds.length===100&&new Set(review.paidIds).size===100&&
    run.estimatedCostMicros===10110000&&run.reservedCostMicros===10110000);
  return review;
}
type ReviewedTask={id:string;state:string;providerTaskId:string|null;costMicros:number|null};
export function checkUnsent(task:ReviewedTask&{
  submittedAt:unknown;submissionRaw:unknown;rawResponse:unknown;normalizedJson:unknown;
  lastPolledAt:unknown;checkedAt:unknown;errorCode:unknown
}){
  requirePriceProof(task.state==="PLANNED"&&[task.providerTaskId,task.costMicros,task.submittedAt,
    task.submissionRaw,task.rawResponse,task.normalizedJson,task.lastPolledAt,task.checkedAt,task.errorCode].every(value=>value===null));
}
export function checkRemainingBudget(state:GrowthCollectionState,run:Run&{
    status:string;errorCode:string|null;completedAt:Date|null;actualCostMicros:number|null
  },cfg:Config|null,tasks:ReviewedTask[]){
  const review=verifiedPriceReview(run);
  if(!review){requirePriceProof(!state.costReview);return null;}
  requirePriceProof(run.status==="RUNNING"&&run.errorCode===null&&run.completedAt===null&&
    run.actualCostMicros!==null&&Number.isSafeInteger(run.actualCostMicros)&&run.actualCostMicros>=0&&run.actualCostMicros<=10110000);
  requirePriceProof(state.costReview&&collectionHash(review)===collectionHash(state.costReview)&&
    state.version>review.previousVersion&&state.manifest.hash===originalHash&&state.runId===correctedRun&&
    cfg?.revision===20&&!cfg.paidEnabled&&cfg.maxRunCostMicros===10110000&&cfg.maxMonthCostMicros===33594000);
  const paid=new Set(review.paidIds);
  const first=tasks.filter(t=>paid.has(t.id)),remaining=tasks.filter(t=>!paid.has(t.id));
  requirePriceProof(tasks.length===1675&&new Set(tasks.map(t=>t.id)).size===1675&&first.length===100&&
    first.every(t=>t.state==="COMPLETE"&&!!t.providerTaskId&&t.costMicros!==null&&t.costMicros>=0&&t.costMicros<=6600)&&
    remaining.length===1575&&collectionHash(remaining.map(t=>t.id).sort())===review.remainingIdsHash&&
    remaining.every(t=>t.state==="PLANNED"?t.providerTaskId===null&&t.costMicros===null:
      !!t.providerTaskId&&["QUEUED","RECEIVED","COMPLETE","INCOMPLETE"].includes(t.state)&&
      t.costMicros!==null&&t.costMicros>=0&&t.costMicros<=6000));
  return review;
}
