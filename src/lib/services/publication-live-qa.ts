import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { publicationLiveQaCommand,publicationWithFreshQa } from "@/lib/publication-live-qa";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { collectionHash } from "@/lib/growth-collection";
import type { WorkflowPublication } from "@/lib/seo-workflow";
const json=(x:unknown)=>JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue;
/** Same normal workflow authorization, a live technical QA lease and original
 * publication CAS. No publication identity/version of content is caller-writable. */
export async function recheckPublicationLiveQa(raw:unknown){
 const c=publicationLiveQaCommand.parse(raw),requestId=`publication-qa:${c.requestId}`,requestHash=collectionHash(c),key=`publication:${c.publicationId}`;
 return prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-v1'))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-claims-v1'))`;
  const replay=await tx.seoWorkflowEvent.findUnique({where:{requestId}});
  if(replay){if(replay.requestHash!==requestHash)throw new WorkflowError("idempotency_conflict","同一QA请求已有不同内容");return{record:replay.payload,replay:true};}
  const [clock]=await tx.$queryRaw<{now:Date}[]>`SELECT CURRENT_TIMESTAMP AS now`;
  const lease=await tx.seoWorkflowLease.findUnique({where:{runId:c.claim.runId}});
  if(!lease||lease.stage!=="TECHNICAL_QA"||lease.status!=="running"||lease.owner!==c.claim.owner||lease.fencingToken!==c.claim.fencingToken||lease.leaseUntil<=clock.now)throw new WorkflowError("lease_lost","需要本轮有效TECHNICAL_QA租约；不能借用原制作或其他运行",409);
  const row=await tx.seoWorkflowRecord.findUnique({where:{key}});
  if(!row||row.kind!=="publication"||row.version!==c.expectedVersion)throw new WorkflowError("version_conflict","原发布记录已变化，请读取最新同页版本",409);
  const prior=row.payload as unknown as WorkflowPublication;
  const content=publicationWithFreshQa(prior,c,clock.now);
  const record={...content,version:row.version+1,recordedAt:(prior as unknown as {recordedAt:string}).recordedAt,updatedAt:clock.now.toISOString()};
  const changed=await tx.seoWorkflowRecord.updateMany({where:{key,version:c.expectedVersion},data:{version:record.version,payload:json(record)}});
  if(changed.count!==1)throw new WorkflowError("version_conflict","保存QA时原发布已更新，未覆盖新版本",409);
  await tx.seoWorkflowEvent.create({data:{requestId,requestHash,recordKey:key,kind:"publication",version:record.version,payload:json(record)}});
  const readback=await tx.seoWorkflowRecord.findUnique({where:{key},select:{payload:true}});
  if(collectionHash(readback?.payload)!==collectionHash(record))throw new WorkflowError("readback_failed","QA保存读回不一致，先核原记录",503);
  return{record:readback!.payload,replay:false,paidRequests:0};
 },{maxWait:10000,timeout:30000});
}
