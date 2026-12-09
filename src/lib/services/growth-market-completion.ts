import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { collectionHash,GrowthCollectionError } from "@/lib/growth-collection";
import { growthMarketCompletionSchema,assertGrowthMarketCompletionScope,MARKET_COMPLETION_AUTHORIZATION } from "@/lib/growth-market-completion";
import { MARKET_ASSIGNMENT_SOURCE_ID,readKeywordMarketAssignment } from "@/lib/keyword-market-policy";
import { syncWorkflowMarketAssignment } from "./keyword-market-assignment";
import { readGrowthCollection } from "./growth-collection";
const json=(x:unknown)=>JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue;
const eventId=(id:string)=>`growth-market-completion:${id}`;
export async function readGrowthMarketCompletion(requestId:string){const event=await prisma.seoWorkflowEvent.findUnique({where:{requestId:eventId(requestId)}});if(!event)return{result:null,paidRequests:0};return{result:event.payload,paidRequests:0};}
export async function completeGrowthMarkets(raw:unknown,actor:"human"|"collector",now=new Date()){
 const command=growthMarketCompletionSchema.parse(raw),requestHash=collectionHash({actor,command});
 return prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"growth-market-completion:"+command.periodKey}))`;
  const replay=await tx.seoWorkflowEvent.findUnique({where:{requestId:eventId(command.requestId)}});if(replay){if(replay.requestHash!==requestHash)throw new GrowthCollectionError("idempotency_conflict","原请求号已用于不同补齐内容");return{result:replay.payload,replay:true,paidRequests:0};}
  const state=await readGrowthCollection(command.periodKey,tx);assertGrowthMarketCompletionScope(command,state);
  const results=[];
  for(const row of command.rows){
   const identity={siteDomain:row.site,sourceId:MARKET_ASSIGNMENT_SOURCE_ID,rowKey:`keyword:${row.keywordId}`};
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`seo-market:${row.site}:${row.keywordId}`}))`;
   const existing=await tx.keywordSourceRow.findUnique({where:{siteDomain_sourceId_rowKey:identity}}),current=readKeywordMarketAssignment(existing?.snapshot);
   if(existing){if(!current||current.primaryCountry!==row.country||current.language!==row.language)throw new GrowthCollectionError("existing_market_preserved","已有明确国家或不完整旧记录已保留，不能按缺国规则覆盖");results.push({...row,status:"REUSED",snapshotHash:existing.snapshotHash,snapshot:existing.snapshot});continue;}
   const assignment=await syncWorkflowMarketAssignment(tx,{siteDomain:row.site,keywordId:row.keywordId,keyword:row.keyword,country:row.country,language:row.language,evidence:[{label:MARKET_COMPLETION_AUTHORIZATION+": 用户明确仅对原记录缺国词按已核语种主市场补齐",artifact:"AGENTS.md:2026-12-09"},...row.evidence],reviewedAt:now.toISOString()});
   const saved=await tx.keywordSourceRow.findUnique({where:{siteDomain_sourceId_rowKey:identity}});if(!saved||collectionHash(saved.snapshot)!==collectionHash(assignment))throw new GrowthCollectionError("market_readback_failed","市场补齐读回不一致",503);results.push({...row,status:"APPLIED",snapshotHash:saved.snapshotHash,snapshot:saved.snapshot});
  }
  const after=await readGrowthCollection(command.periodKey,tx);if(collectionHash(after)!==collectionHash(state))throw new GrowthCollectionError("manifest_changed","补齐不能改原冻结清单",503);
  const result={requestId:command.requestId,version:1,periodKey:command.periodKey,manifestVersion:state!.version,manifestHash:state!.manifest.hash,authorization:command.authorization,recordedAt:now.toISOString(),rows:results,paidRequests:0};
  await tx.seoWorkflowEvent.create({data:{requestId:eventId(command.requestId),requestHash,recordKey:eventId(command.requestId),kind:"growth-market-completion",version:1,payload:json(result)}});
  return{result,replay:false,paidRequests:0};
 },{timeout:45000,maxWait:10000});
}
