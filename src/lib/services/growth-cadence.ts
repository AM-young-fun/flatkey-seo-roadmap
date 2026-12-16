import "server-only";
import { prisma } from "@/lib/prisma";
import { discoveryMarkets } from "@/lib/seo-discovery-scope";
import { SERP_CONFIG_ID } from "@/lib/dataforseo-serp";
import { serpPeriod,serpPeriodFromKey,nextSerpPeriodKey } from "@/lib/serp-periods";
import { periodDiscoveryIds,growthPeriodCanAdvance } from "@/lib/growth-cadence";
import { GROWTH_COLLECTION_POLICY } from "@/lib/growth-collection";
import { readGrowthCollection,saveGrowthCollection } from "./growth-collection";
import { loadGrowthDiscovery,saveGrowthDiscovery } from "./growth-discovery";
import type { GrowthDiscoveryState } from "@/lib/growth-discovery";
/** Advance only completed, independently approved exact scopes. No paid or
 * schedule switch, config revision, original manifest or source row is edited. */
export async function advanceCompletedGrowthPeriod(now=new Date()){
 return prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'serp-monitor:budget'}))`;
  const config=await tx.serpMonitorConfig.findUnique({where:{id:SERP_CONFIG_ID}});if(!config?.nextDueAt)return{advanced:false};
  const period=serpPeriod(config.nextDueAt),state=await readGrowthCollection(period.key,tx);
  const run=state?.runId?await tx.serpMonitorRun.findUnique({where:{id:state.runId},select:{id:true,status:true}}):null;
  const rows=await tx.seoWorkflowRecord.findMany({where:{key:{in:periodDiscoveryIds(period.key).map(id=>`growth-discovery:${id}`)}},select:{payload:true}});
  const labs=rows.map(row=>row.payload as unknown as GrowthDiscoveryState);
  if(!growthPeriodCanAdvance(state,run,labs,now))return{advanced:false,periodKey:period.key};
  const next=serpPeriodFromKey(nextSerpPeriodKey(period.key));
  const changed=await tx.serpMonitorConfig.updateMany({where:{id:SERP_CONFIG_ID,nextDueAt:config.nextDueAt},data:{nextDueAt:new Date(next.dueAt)}});
  if(changed.count!==1)throw Error("GROWTH_CADENCE_CAS_CONFLICT");
  const readback=await tx.serpMonitorConfig.findUnique({where:{id:SERP_CONFIG_ID}});
  if(!readback?.nextDueAt||readback.nextDueAt.toISOString()!==next.dueAt||readback.paidEnabled!==config.paidEnabled||readback.revision!==config.revision)throw Error("GROWTH_CADENCE_READBACK_CHANGED");
  return{advanced:true,periodKey:period.key,nextPeriodKey:next.key,nextDueAt:next.dueAt};
 });
}
/** Zero-charge preparation for the existing 11:00 collector and original
 * coordinator. Existing manifests, approvals and unknown ledgers stay intact. */
export async function prepareDueGrowthPeriod(now=new Date()){
 const advancement=await advanceCompletedGrowthPeriod(now);
 const config=await prisma.serpMonitorConfig.findUnique({where:{id:SERP_CONFIG_ID}});
 if(!config?.nextDueAt)return{status:"CADENCE_REVIEW_REQUIRED",paidRequests:0,prepared:false,advancement};
 const period=serpPeriod(config.nextDueAt);
 if(Date.parse(period.dueAt)>now.getTime())return{status:"NOT_DUE",periodKey:period.key,dueAt:period.dueAt,paidRequests:0,prepared:false,advancement};
 let state=await readGrowthCollection(period.key),prepared=false;const gaps:string[]=[];
 if(!state){try{state=(await saveGrowthCollection({action:"prepare",requestId:`due-prepare:${period.key}`,periodKey:period.key,expectedVersion:0},"collector",now)).state;prepared=true;}catch{state=await readGrowthCollection(period.key);if(!state)gaps.push("SERP_MANIFEST_PREPARE_UNAVAILABLE");}}
 if(state&&state.manifest.scopePolicy!==GROWTH_COLLECTION_POLICY)gaps.push("SERP_DEPRECATED_SCOPE_REQUIRES_REVIEW");
 const labs=[];
 for(const [country,language] of discoveryMarkets){
  const id=`period_${period.key}_${country}`;let s=await loadGrowthDiscovery(id);
  if(!s){try{s=(await saveGrowthDiscovery({action:"prepare",id,expectedVersion:0,periodKey:period.key,site:"flatkey.ai",country,language,limit:1000,maxPages:1},"collector",now)).state;prepared=true;}catch{s=await loadGrowthDiscovery(id);if(!s)gaps.push(`LABS_${country}_ORIGINAL_LEDGER_OR_PREPARE_REQUIRES_REVIEW`);}}
  if(s)labs.push({id:s.id,version:s.version,manifestHash:s.manifest.hash,maxCostMicros:s.manifest.maxCostMicros,approved:Boolean(s.approval),expiresAt:s.manifest.expiresAt});
 }
 return{status:gaps.length?"NEEDS_REVIEW":state?.approval&&labs.every(x=>x.approved)?"APPROVED_SCOPES_PENDING_EXECUTION":"AWAITING_EXACT_FEE_REVIEW",periodKey:period.key,dueAt:period.dueAt,prepared,notificationNeeded:prepared,paidRequests:0,advancement,gaps,serp:state?{version:state.version,manifestHash:state.manifest.hash,scopePolicy:state.manifest.scopePolicy,queryCount:state.manifest.queries.length,heldCount:state.manifest.held.length,maxCostMicros:state.manifest.maxCostMicros,approved:Boolean(state.approval),expiresAt:state.manifest.expiresAt}:null,labs};
}
