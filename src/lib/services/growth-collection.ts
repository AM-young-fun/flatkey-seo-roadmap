import "server-only";
import { correctedRun, correctedPeriod, originalHash, initialBudget, requirePriceProof, type RemainingApproval, type FeeReview } from "@/lib/growth-cost-review";
import { assertFirstBatch } from "@/lib/serp-first-batch";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptDataForSeoCredentials } from "@/lib/dataforseo-credentials";
import { providerIdIsSafe, SERP_CONFIG_ID, SERP_DEFAULT_CONFIG, serpTaskId } from "@/lib/dataforseo-serp";
import { nextSerpPeriodKey, serpPeriod, serpPeriodFromKey } from "@/lib/serp-periods";
import { growthPublicUrl, growthWordKey } from "@/lib/growth-workspace";
import { workflowWeek } from "@/lib/seo-workflow";
import { GROWTH_COLLECTION_KIND, GROWTH_COLLECTION_MARKETS, GROWTH_COLLECTION_SCOPE, GROWTH_MOBILE_SCOPE, GrowthCollectionError, REVIEWED_DECEMBER_PERIOD, approveGrowthCollection, assertGrowthCollectionApproval, assertGrowthCollectionManifest, buildGrowthCollectionManifest, buildGrowthCollectionRequest, buildReviewedDecemberManifest, collectionHash, growthCollectionCommandSchema, type GrowthCollectionState, type GrowthCollectionManifest, type GrowthDevice, growthRunScope } from "@/lib/growth-collection";
import { loadGrowthCollectionWorkspace } from "./growth-workspace";

const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const supplementKind = "growth-collection-supplement";
const mobileKind = "growth-collection-mobile";
const collectionKind = (supplement = false, device: GrowthDevice = "desktop") =>
  supplement ? supplementKind : device==="mobile" ? mobileKind : GROWTH_COLLECTION_KIND;
export const growthCollectionRecordKey = (period: string, supplement = false, device: GrowthDevice = "desktop") =>
  `${collectionKind(supplement,device)}:${period}`;
type Reader=Pick<Prisma.TransactionClient,"seoWorkflowRecord">;
const effectiveIdentity=(manifest:GrowthCollectionManifest)=>collectionHash({
  device:manifest.device,depth:manifest.depth,maxCrawlPages:manifest.maxCrawlPages,
  ...(manifest.primaryMarketOnly?{primaryEdges:(manifest.pageEvidence??[]).filter(e=>e.primarySource)
    .map(e=>JSON.stringify([e.targetId,e.keywordId,e.url,e.source,e.primarySource])).sort()}:{}),
  sourceHash:manifest.sourceHash,reviewedCsvHash:manifest.reviewedCsvHash,configRevision:manifest.configRevision,connectionVersion:manifest.connectionVersion,targets:manifest.targets,reused:manifest.reused,held:manifest.held,queries:manifest.queries,maxCostMicros:manifest.maxCostMicros});
export async function readGrowthCollection(periodKey:string,db:Reader=prisma,supplement=false,device:GrowthDevice="desktop"):Promise<GrowthCollectionState|null>{
  serpPeriodFromKey(periodKey);
  if(device!=="desktop"&&(device!=="mobile"||supplement))throw new GrowthCollectionError("invalid_capture_profile","invalid_capture_profile",400);
  const row=await db.seoWorkflowRecord.findUnique({where:{key:growthCollectionRecordKey(periodKey,supplement,device)},select:{payload:true}});
  if(!row)return null;
  const state=row.payload as unknown as GrowthCollectionState;
  assertGrowthCollectionManifest(state.manifest);
  if(state.id!==periodKey || state.manifest.periodKey!==periodKey || state.manifest.device!==device || Boolean(state.manifest.supplemental)!==supplement || !Number.isSafeInteger(state.version))throw new GrowthCollectionError("record_invalid","已存采集清单身份无效，请核对原记录");
  return state;
}
type CostDB=Pick<Prisma.TransactionClient,"serpMonitorRun"|"serpMonitorConfig"|"serpMonitorTask">;
async function readOriginalPricing(db:CostDB,state:GrowthCollectionState){
  const [run,config]=await Promise.all([
    db.serpMonitorRun.findUniqueOrThrow({where:{id:correctedRun}}),
    db.serpMonitorConfig.findUnique({where:{id:SERP_CONFIG_ID}})
  ]);
  initialBudget(state,run,config);
  assertGrowthCollectionApproval(state,new Date(),{newSubmission:true});
  const tasks=await db.serpMonitorTask.findMany({where:{runId:correctedRun},select:{
    id:true,runId:true,region:true,queryKey:true,keyword:true,targetsJson:true,requestJson:true,state:true,
    providerTaskId:true,submissionRaw:true,rawResponse:true,normalizedJson:true,checkedAt:true,
    costMicros:true,errorCode:true,submittedAt:true,lastPolledAt:true
  }});
  const proof=assertFirstBatch(tasks,state.manifest,correctedRun);
  return {run,proof,proposal:{receiptHash:proof.receiptHash,paidCount:100 as const,remainingCount:1575 as const,
      bookedMicros:660000 as const,maxCostMicros:10110000 as const}};
}
// A single same-origin human action binds the provider's first receipt to
// the original ledger. Neither the collector nor a cron can take this action.
export async function approveRemainingCost(command:RemainingApproval,actor:"human"|"collector"){
  requirePriceProof(actor==="human");
  const key=growthCollectionRecordKey(correctedPeriod),now=new Date();
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    const state=await readGrowthCollection(correctedPeriod,tx);
    requirePriceProof(state&&state.version===command.expectedVersion&&state.runId===correctedRun&&
      state.manifest.hash===command.manifestHash&&command.maxCostMicros===10110000);
    const {run,proof,proposal}=await readOriginalPricing(tx,state);
    const config=record(run.configJson);
    const meta=record(config.growthCollection);
    requirePriceProof(!config.costReview&&proof.receiptHash===command.receiptHash&&meta.recordKey===key&&
      meta.periodKey===correctedPeriod&&meta.manifestHash===originalHash&&!meta.supplement);
    const connection=await tx.dataForSeoConnection.findUniqueOrThrow({where:{siteDomain:"flatkey.ai"}});
    requirePriceProof(connection.connectionVersion===run.connectionVersion&&config.connectionHash===
      createHash("sha256").update(connection.encryptedCredentials).digest("hex"));
    const active=await tx.serpMonitorRun.findFirst({where:{
      id:{not:correctedRun},status:{in:["PLANNED","RUNNING","UNKNOWN"]}},select:{id:true}});
    const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
    const other=await tx.serpMonitorRun.aggregate({where:{id:{not:correctedRun},OR:[
      {createdAt:{gte:start}},{completedAt:{gte:start}},{status:{in:["PLANNED","RUNNING","UNKNOWN"]}}
    ]},_sum:{reservedCostMicros:true}});
    requirePriceProof(!active&&(other._sum.reservedCostMicros??0)+proposal.maxCostMicros<=33594000);
    const costReview:FeeReview={
      ...proposal,actor:"human",approvedAt:now.toISOString(),priorError:"COST_LIMIT_EXCEEDED",
      previousVersion:state.version,priorConfigRevision:19,configRevision:20,manifestHash:originalHash,
      paidIds:proof.paidIds.slice().sort(),remainingIdsHash:collectionHash(proof.plannedIds.slice().sort()),resolvePoisonedResults:false
    };
    const amended={...state,version:state.version+1,costReview};
    const newLimit=await tx.serpMonitorConfig.updateMany({where:{id:SERP_CONFIG_ID,revision:19,
      paidEnabled:false,maxRunCostMicros:10050000,maxMonthCostMicros:33594000},
      data:{maxRunCostMicros:10110000,revision:{increment:1}}});
    requirePriceProof(newLimit.count===1);
    // Only unsubmitted requests change. Preserve every prior POST and GET.
    const updated=await tx.$executeRaw`
      UPDATE "SerpMonitorTask" SET "requestJson"="requestJson"::jsonb || '{"resolve_poisoned_results":false}'::jsonb,
        "updatedAt"=CURRENT_TIMESTAMP
      WHERE "runId"=${correctedRun} AND state='PLANNED' AND "submittedAt" IS NULL
        AND "providerTaskId" IS NULL AND "submissionRaw" IS NULL AND "rawResponse" IS NULL
        AND "costMicros" IS NULL AND "errorCode" IS NULL AND id IN (${Prisma.join(proof.plannedIds)})`;
    requirePriceProof(updated===1575);
    const update=await tx.serpMonitorRun.updateMany({where:{id:correctedRun,status:"UNKNOWN",errorCode:"COST_LIMIT_EXCEEDED",
      actualCostMicros:660000,cohortHash:originalHash,completedAt:null,reservedCostMicros:10050000},
      data:{status:"RUNNING",errorCode:null,configJson:json({...config,costReview}),
        estimatedCostMicros:10110000,reservedCostMicros:10110000}});
    requirePriceProof(update.count===1);
    const rev=await tx.seoWorkflowRecord.updateMany({where:{key,version:state.version,status:"reserved"},
      data:{version:amended.version,payload:json(amended)}});
    requirePriceProof(rev.count===1);
    await tx.seoWorkflowEvent.create({data:{
      requestId:GROWTH_COLLECTION_KIND+":"+command.requestId,
      requestHash:collectionHash({actor,command}),recordKey:key,kind:GROWTH_COLLECTION_KIND,
      version:amended.version,payload:json(amended)}});
    const result=await readGrowthCollection(correctedPeriod,tx);
    requirePriceProof(result&&collectionHash(result)===collectionHash(amended));
    return {state:result,paidRequests:0,replay:false};
  },{maxWait:10000,timeout:60000});
}

export async function loadGrowthCollection(periodKey=serpPeriod().key,supplement=false,device:GrowthDevice="desktop"){
  const state=await readGrowthCollection(periodKey,prisma,supplement,device);
  const run=state?.runId?await prisma.serpMonitorRun.findUnique({where:{id:state.runId},select:{id:true,status:true,queryCount:true,targetCount:true,reservedCostMicros:true,actualCostMicros:true,startedAt:true,completedAt:true,errorCode:true}}):null;
  const counts=(supplement||run?.id===correctedRun)&&run?await prisma.serpMonitorTask.groupBy({by:["state"],where:{runId:run.id},_count:{_all:true}}):null;
  const totals=Object.fromEntries((counts??[]).map(row=>[row.state,row._count._all]));
  let costReview,priceCheck;
  if(run?.id===correctedRun&&run.status==="UNKNOWN"&&run.errorCode==="COST_LIMIT_EXCEEDED"&&
    state&&!state.costReview&&totals.PLANNED===1575&&totals.COMPLETE===100){
    try{costReview=(await readOriginalPricing(prisma,state)).proposal;}
    catch(err){
      const code=err instanceof Error?err.message:"";
      priceCheck=/^SERP_FIRST_BATCH_[A-Z_]+$/.test(code)?code:"cost_review_unverified";
      costReview=null;
    }
  }
  return{state,costReview,priceCheck,run:run&&counts?{...run,taskCounts:Object.fromEntries(counts.map(row=>[row.state,row._count._all]))}:run,paidRequests:0,message:"清单与批准保存在原SERP账本。本次读取没有发起采集。"};
}

const record=(value: unknown): Record<string,unknown> =>
  value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : {};

export async function loadGrowthSupplementResults(periodKey:string){
  const view=await loadGrowthCollection(periodKey,true);
  if(!view.run)return {run:null,rows:[],paidRequests:0};
  const rows=await prisma.serpMonitorTask.findMany({where:{runId:view.run.id},orderBy:[{region:"asc"},{keyword:"asc"}],
    select:{queryKey:true,keyword:true,region:true,state:true,providerTaskId:true,checkedAt:true,costMicros:true,errorCode:true,targetsJson:true,normalizedJson:true}});
  return {run:view.run,paidRequests:0,rows:rows.map(({normalizedJson,targetsJson,...task})=>{
    const result=record(normalizedJson);
    const exact=result.queryStatus==="EXACT"&&result.captureComplete===true&&result.rankingVerified===true;
    const targets=(Array.isArray(targetsJson)?targetsJson:[]).map(raw=>{
      const target=record(raw);
      const site=String(target.siteDomain??"");
      const pages=(exact&&Array.isArray(result.organicResults)?result.organicResults:[]).flatMap(item=>{
        const organic=record(item);
        const url=typeof organic.url==="string"?growthPublicUrl(organic.url,site):null;
        return url&&typeof organic.rankGroup==="number"&&Number.isInteger(organic.rankGroup)&&organic.rankGroup>=1&&organic.rankGroup<=100
          ? [{url,rank:organic.rankGroup}] : [];
      }).sort((a,b)=>a.rank-b.rank);
      const outside=exact&&result.completeDepth===true&&result.organicCount===100&&result.coveredThroughRank===100;
      return {site,targetUrls:target.targetUrls,pages,outcome:pages.length?"ranked":outside?"outside100":"unconfirmed"};
    });
    return {...task,languageCode:result.languageCode??null,queryStatus:result.queryStatus??null,
      organicCount:result.organicCount??null,coveredThroughRank:result.coveredThroughRank??null,targets};
  })};
}
/** Narrow, read-only provenance for actual held target identities. This never
 * prepares/replaces a manifest and never interprets a GSC observation as market
 * assignment. Sources are returned unchanged for exact evidence review. */
export async function loadGrowthCollectionScopeGaps(periodKey=serpPeriod().key,device:GrowthDevice="desktop"){
  const state=await readGrowthCollection(periodKey,prisma,false,device);if(!state)return{stateVersion:null,manifestHash:null,rows:[],paidRequests:0};
  const held=new Set(state.manifest.held.map(row=>row.targetId)),evidence=state.manifest.pageEvidence??[];
  const identities=[...new Map(evidence.filter(e=>held.has(e.targetId)).map(e=>[e.targetId,{targetId:e.targetId,site:e.site,keywordId:e.keywordId,keyword:e.keyword}])).values()];
  if(!identities.length)return{stateVersion:state.version,manifestHash:state.manifest.hash,rows:[],paidRequests:0};
  const ids=[...new Set(identities.flatMap(x=>x.keywordId?[x.keywordId]:[]))];
  const [members,volumes,sources,tasks]=await Promise.all([
    prisma.siteKeyword.findMany({where:{OR:identities.flatMap(x=>x.keywordId?[{siteDomain:x.site,keywordId:x.keywordId}]:[])},select:{siteDomain:true,keywordId:true,origin:true,pool:true,targetUrls:true,sourceUrl:true,mappingStatus:true,auditReason:true}}),
    prisma.keywordVolume.findMany({where:{keywordId:{in:ids}},select:{id:true,keywordId:true,region:true,volume:true,source:true,observedAt:true,fetchedAt:true}}),
    prisma.$queryRaw<{siteDomain:string;sourceId:string;rowKey:string;snapshotHash:string;snapshot:unknown;observedAt:Date|null}[]>(Prisma.sql`
      WITH wanted AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(identities)}::jsonb) AS x(site text,"keywordId" text,keyword text))
      SELECT DISTINCT r."siteDomain",r."sourceId",r."rowKey",r."snapshotHash",r.snapshot,r."observedAt" FROM "KeywordSourceRow" r JOIN wanted w ON r."siteDomain"=w.site
      WHERE r."rowKey"='keyword:'||w."keywordId" OR EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.snapshot->'keywords')='array' THEN r.snapshot->'keywords' ELSE '[]'::jsonb END) k WHERE lower(k->>'keyword')=lower(w.keyword))`),
    prisma.seoWorkflowRecord.findMany({where:{kind:"task",OR:ids.map(id=>({payload:{path:["keywordId"],equals:id}}))},select:{recordId:true,version:true,payload:true}}),
  ]);
  return{stateVersion:state.version,manifestHash:state.manifest.hash,identities,members,volumes,sources,tasks,pageEvidence:evidence.filter(e=>held.has(e.targetId)),paidRequests:0};
}
/** A new exact capture in the same period changes the reviewed zero-reuse
 * scope. Retain its original result and require a fresh review before spending. */
async function assertNoNewReviewedResults(manifest: GrowthCollectionManifest, db: Prisma.TransactionClient = prisma) {
  const start = new Date(manifest.periodDueAt);
  const end = new Date(serpPeriodFromKey(nextSerpPeriodKey(manifest.periodKey)).dueAt);
  const requested = new Set(manifest.queries.map(query=>`${query.country}:${growthWordKey(query.keyword)}`));
  const rows = await db.$queryRaw<{keyword:string;region:string;providerTaskId:string;providerLanguage:string;providerLocation:number;normalizedKeyword:string}[]>`
    SELECT keyword, region, "providerTaskId", "normalizedJson"->>'languageCode' AS "providerLanguage",
      ("normalizedJson"->'locationCode')::int AS "providerLocation", "normalizedJson"->>'keyword' AS "normalizedKeyword"
    FROM "SerpMonitorTask"
    WHERE "checkedAt">=${start} AND "checkedAt"<${end} AND "providerTaskId" IS NOT NULL
      AND "requestJson"->>'device'=${manifest.device} AND ("requestJson"->>'depth')::int>=100
      AND "normalizedJson"->>'queryStatus'='EXACT' AND "normalizedJson"->'rankingVerified'='true'::jsonb
      AND "normalizedJson"->'captureComplete'='true'::jsonb
  `;
  for (const row of rows) {
    const market = GROWTH_COLLECTION_MARKETS[row.region as keyof typeof GROWTH_COLLECTION_MARKETS];
    const key = `${row.region}:${growthWordKey(row.keyword)}`;
    if (requested.has(key) && market && row.providerLocation === market.locationCode &&
        (row.providerLanguage === market.languageCode || row.providerLanguage === market.language) && row.normalizedKeyword &&
        growthWordKey(row.keyword) === growthWordKey(row.normalizedKeyword) && providerIdIsSafe(row.providerTaskId)) {
      throw new GrowthCollectionError("reviewed_reuse_changed","已出现同词同主市场的本期回执，先更新复用与费用再确认");
    }
  }
}
// The originating run stays immutable. Block another charge for a word already
// submitted in this period, including ambiguous responses without a provider ID.
async function assertSupplementIsNew(manifest:GrowthCollectionManifest,db:Prisma.TransactionClient,ownRunId?:string){
  const original=await db.serpMonitorRun.findUnique({where:{periodKey_scope:{periodKey:manifest.periodKey,scope:GROWTH_COLLECTION_SCOPE}},select:{status:true}});
  if(original?.status!=="COMPLETED")throw new GrowthCollectionError("original_not_complete","原批次尚未完成，以原账本为准");
  const submitted=await db.serpMonitorTask.findMany({where:{run:{periodKey:manifest.periodKey},
    ...(ownRunId?{runId:{not:ownRunId}}:{}),OR:[{submittedAt:{not:null}},{providerTaskId:{not:null}}]},select:{keyword:true}});
  const attempted=new Set(submitted.map(row=>growthWordKey(row.keyword)));
  if(manifest.queries.some(query=>attempted.has(growthWordKey(query.keyword))))
    throw new GrowthCollectionError("supplement_reuse_changed","补采原词已有同一期次的提交或回执。请核对原账本，避免重复付费");
}

// Preview the next round from the very same inputs and filters. No ledger,
// credentials, approvals, provider traffic or budget mutations are involved.
export async function previewFlatkeyCollection(device:GrowthDevice, now=new Date()){
  const workspace=await loadGrowthCollectionWorkspace(false,now);
  const periodKey=nextSerpPeriodKey(serpPeriod(now).key);
  const published=workspace.publishedCollection;
  if(!published || workspace.reconciliation.sources.some(s=>!s.available&&
    /^(全部已存SERP|已存域名发现|已存逐页搜索观测|现有逐页上线验收)/.test(s.name)))
    throw new GrowthCollectionError("published_sources_unavailable","原始记录暂未读齐，无法估算下期查询。",503);
  const manifest=buildGrowthCollectionManifest(workspace,periodKey,{revision:0,connectionVersion:0,device},now);
  assertGrowthCollectionManifest(manifest);
  const held=new Map(manifest.held.map(r=>[r.targetId,r.reason]));
  const candidates=manifest.targets.filter(t=>t.site==="flatkey.ai")
    .map(({keyword,country,language,publishedUrls})=>({keyword,country,language,publishedUrls}));
  const pending=published.targets.filter(t=>t.site==="flatkey.ai"&&held.has(t.id))
    .map(({id,keyword,country,language})=>({keyword,country,language,reason:held.get(id)}));
  return {periodKey,device,readOnly:true,paidRequests:0,generatedAt:now.toISOString(),candidates,pending,
    maxCostMicros:manifest.queries.filter(q=>q.targetIds.some(id=>id.startsWith("flatkey.ai:"))).reduce((sum,q)=>sum+q.maxCostMicros,0)};
}

/** Freeze, review, and reserve the exact manifest. Reservation creates normal
 * SerpMonitorRun/Task rows only: no provider request, no switch/cursor mutation. */
export async function saveGrowthCollection(raw:unknown,actor:"human"|"collector",now=new Date()){
  const command=growthCollectionCommandSchema.parse(raw),supplement=command.supplement===true;
  const device=command.device??"desktop";
  const kind=collectionKind(supplement,device),key=growthCollectionRecordKey(command.periodKey,supplement,device),scope=growthRunScope(supplement,device);
  const eventId=`${kind}:${command.requestId}`,requestHash=collectionHash({actor,command});
  if(supplement&&command.periodKey!==REVIEWED_DECEMBER_PERIOD)throw new GrowthCollectionError("supplement_period_changed","补采只能沿已审核的原期次");
  if(command.action==="prepare"&&(supplement?(!command.supplementalQuote||command.reviewedQuote):command.supplementalQuote))
    throw new GrowthCollectionError("supplement_quote_required","补采需要对应的确切逐词报价");
  // Never silently upgrade an existing quote's requested depth or fee when
  // rechecking the sources before human approval or reservation.
  const storedReviewed = command.action !== "prepare"
    ? await readGrowthCollection(command.periodKey,prisma,supplement,device) : null;
  if(supplement&&command.action!=="prepare"&&!storedReviewed)throw new GrowthCollectionError("manifest_missing","请先保存已审核补采清单");
  const quote = command.action === "prepare" ? supplement ? command.supplementalQuote : command.reviewedQuote : undefined;
  const useReviewed = Boolean(quote || storedReviewed?.manifest.reviewedCsvHash);
  const [workspace,config,connection]=await Promise.all([useReviewed ? null : loadGrowthCollectionWorkspace(false,now),prisma.serpMonitorConfig.findUnique({where:{id:SERP_CONFIG_ID}}),prisma.dataForSeoConnection.findUnique({where:{siteDomain:"flatkey.ai"}})]);
  if(workspace&&!workspace.reconciliation.sources.some(source=>source.name.startsWith("全部已存SERP")&&source.available))throw new GrowthCollectionError("saved_results_unavailable","已存SERP尚未读齐，不能丢弃已有结果重新付费",503);
  if(workspace&&(!workspace.publishedCollection||workspace.reconciliation.sources.some(source=>!source.available&&["已存域名发现","已存逐页搜索观测","现有逐页上线验收"].some(name=>source.name.startsWith(name)))))throw new GrowthCollectionError("published_sources_unavailable","全部已建页所需历史来源尚未读齐；保留原清单，不静默缩小收费范围",503);
  if(!config||!connection)throw new GrowthCollectionError("connection_missing","真实预算配置或供应商连接未就绪，未提交任何请求");
  const configuration={revision:config.revision,connectionVersion:connection.connectionVersion,device,depth:storedReviewed?.manifest.depth};
  const proposal=quote ? buildReviewedDecemberManifest(quote,command.periodKey,configuration,now,supplement)
    : workspace ? buildGrowthCollectionManifest(workspace,command.periodKey,configuration,now) : storedReviewed!.manifest;
  if (useReviewed && command.action !== "resume" && !storedReviewed?.runId) await assertNoNewReviewedResults(proposal);
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    const replay=await tx.seoWorkflowEvent.findUnique({where:{requestId:eventId}});
    if(replay){if(replay.requestHash!==requestHash)throw new GrowthCollectionError("idempotency_conflict","同一操作编号已用于不同内容或身份");return{state:replay.payload as unknown as GrowthCollectionState,replay:true,paidRequests:0};}
    const current=await readGrowthCollection(command.periodKey,tx,supplement,device);
    if((current?.version??0)!==command.expectedVersion)throw new GrowthCollectionError("version_conflict","采集清单已变化，请刷新后重试");
    if(supplement&&(command.action!=="resume"||command.allowSubmit))
      await assertSupplementIsNew(proposal,tx,current?.runId??undefined);
    let state:GrowthCollectionState;
    if(command.action==="prepare"){
      if(current?.runId)throw new GrowthCollectionError("run_exists","本期已保留原采集账本，不能重建或替换清单");
      if (current?.manifest.reviewedCsvHash && !quote) throw new GrowthCollectionError("reviewed_quote_required","已核单国报价需要使用原文件重新生成，不接受自动扩量");
      state={id:command.periodKey,version:(current?.version??0)+1,manifest:proposal,approval:null,runId:null};
    }else{
      if(!current)throw new GrowthCollectionError("manifest_missing","请先冻结完整清单和费用");
      if(current.manifest.hash!==command.manifestHash)throw new GrowthCollectionError("manifest_changed","不是当前确切清单，须重新审核");
      if(command.action==="approve"){
        if (useReviewed && (config.revision !== current.manifest.configRevision || connection.connectionVersion !== current.manifest.connectionVersion))
          throw new GrowthCollectionError("configuration_changed","预算或连接版本已变化，须重新保存同一逐词报价");
        if(effectiveIdentity(proposal)!==effectiveIdentity(current.manifest))throw new GrowthCollectionError("source_changed","页面/词库或可复用结果已变化，请先更新清单，避免重复收费");
        state=approveGrowthCollection(current,command,actor,now);
      }else{
        if(command.action==="reserve"||command.allowSubmit)assertGrowthCollectionApproval(current,now,{newSubmission:true,pageLiveChecks:workspace?.pageLiveEvidenceComplete === true ? workspace.pageLiveChecks : []});
        else if(!current.approval)throw new GrowthCollectionError("approval_required","缺少原已审记录，不能冒用采集账本",403);
        state={...current,version:current.version+1};
        if(!current.runId){
          if(command.action==="resume")throw new GrowthCollectionError("run_missing","请先将已审清单存入原SERP执行账本");
          if(effectiveIdentity(proposal)!==effectiveIdentity(current.manifest))throw new GrowthCollectionError("source_changed","已存复用结果、页面或目标已变化，未预留新费用，请更新审核清单");
          if(Date.parse(current.manifest.periodDueAt)>now.getTime())throw new GrowthCollectionError("not_due","未到原锚点对应时刻，未提前采集");
          const live=await tx.serpMonitorConfig.findUnique({where:{id:SERP_CONFIG_ID}}),liveConnection=await tx.dataForSeoConnection.findUnique({where:{siteDomain:"flatkey.ai"}});
          if(!live||!liveConnection||live.revision!==current.manifest.configRevision||liveConnection.connectionVersion!==current.manifest.connectionVersion)throw new GrowthCollectionError("configuration_changed","预算或连接版本已变化，须重新审核");
          const reserved=(await tx.serpMonitorRun.aggregate({where:{OR:[{createdAt:{gte:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1))}},{completedAt:{gte:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1))}},{status:{in:["PLANNED","RUNNING","UNKNOWN"]}}]},_sum:{reservedCostMicros:true}}))._sum.reservedCostMicros??0;
          if(current.manifest.maxCostMicros>live.maxRunCostMicros||reserved+current.manifest.maxCostMicros>live.maxMonthCostMicros)throw new GrowthCollectionError("budget_exceeded","超过原单轮/月度预算上限；未调整预算或开关");
          if (useReviewed || current.manifest.primaryMarketOnly) await assertNoNewReviewedResults(current.manifest,tx);
          if(await tx.serpMonitorRun.findFirst({where:{status:{in:["PLANNED","RUNNING","UNKNOWN"]}},select:{id:true}}))throw new GrowthCollectionError("open_run","仍有原采集账本未完成或结果不明，先续跑/核对，不重复建账");
          if(current.manifest.queries.length){
            decryptDataForSeoCredentials(liveConnection.encryptedCredentials);
            const runId=`serp-growth-${supplement?"supplement-":device==="mobile"?"mobile-":""}${command.periodKey}-${current.manifest.hash.slice(0,16)}`;
            const existing=await tx.serpMonitorRun.findUnique({where:{periodKey_scope:{periodKey:command.periodKey,scope}}});
            if(existing)throw new GrowthCollectionError("period_exists","本期已有增长采集账本，须沿原runId，不另建付费批次");
            const period=serpPeriodFromKey(command.periodKey),tasks=current.manifest.queries.map(query=>{const id=serpTaskId(runId,query.key);return{id,runId,queryKey:query.key,keyword:query.keyword,region:query.country,state:"PLANNED",targetsJson:json(query.targetIds.map(targetId=>{const target=current.manifest.targets.find(item=>item.id===targetId)!;return{siteDomain:target.site,keywordId:target.keywordId,keyword:target.keyword,targetUrls:target.publishedUrls};})),requestJson:json(buildGrowthCollectionRequest(query,id))};});
            const configJson=json({...SERP_DEFAULT_CONFIG,device,depth:current.manifest.depth,maxCrawlPages:current.manifest.maxCrawlPages,
              growthCollection:{recordKey:key,periodKey:command.periodKey,manifestHash:current.manifest.hash,...(supplement?{supplement:true}:{})},
              connectionHash:createHash("sha256").update(liveConnection.encryptedCredentials).digest("hex")});
            await tx.serpMonitorRun.create({data:{id:runId,scope,periodKey:period.key,periodLabel:period.label,periodStart:new Date(`${period.start}T00:00:00+08:00`),periodEnd:new Date(`${period.end}T23:59:59.999+08:00`),status:"PLANNED",cohortHash:current.manifest.hash,cohortJson:json(current.manifest.targets),configJson,queryCount:tasks.length,targetCount:current.manifest.targets.length,estimatedCostMicros:current.manifest.maxCostMicros,reservedCostMicros:current.manifest.maxCostMicros,connectionVersion:liveConnection.connectionVersion}});
            await tx.serpMonitorTask.createMany({data:tasks});state.runId=runId;
          }
        }
      }
    }
    const data={kind,recordId:command.periodKey,weekStart:workflowWeek(now),siteDomain:null,status:state.runId?"reserved":state.approval?"approved":"review_pending",version:state.version,payload:json(state)};
    if(current){const updated=await tx.seoWorkflowRecord.updateMany({where:{key,version:command.expectedVersion},data});if(updated.count!==1)throw new GrowthCollectionError("version_conflict","保存时清单已变化");}
    else await tx.seoWorkflowRecord.create({data:{key,...data}});
    await tx.seoWorkflowEvent.create({data:{requestId:eventId,requestHash,recordKey:key,kind,version:state.version,payload:json(state)}});
    const readback=await readGrowthCollection(command.periodKey,tx,supplement,device);if(collectionHash(readback)!==collectionHash(state))throw new GrowthCollectionError("readback_failed","采集清单保存后读回不一致",503);
    return{state:readback!,replay:false,paidRequests:0};
  },{maxWait:10000,timeout:30000});
}

/** Existing scheduled coordinator calls this instead of treating Labs success
 * as permission to spend. An approved immutable manifest is the only paid edge. */
export async function runGrowthCollectionCron(options:{deadline?:number;now?:Date}={}){
  const now=options.now??new Date();
  // Do not let older, already settled reservations hide a pending device.
  const activeRuns=await prisma.serpMonitorRun.findMany({where:{scope:{in:[GROWTH_COLLECTION_SCOPE,GROWTH_MOBILE_SCOPE]},status:{in:["PLANNED","RUNNING","UNKNOWN"]}},select:{id:true,periodKey:true,scope:true}});
  const keys=activeRuns.map(run=>growthCollectionRecordKey(run.periodKey,false,run.scope===GROWTH_MOBILE_SCOPE?"mobile":"desktop"));
  const records=await prisma.seoWorkflowRecord.findMany({where:{kind:{in:[GROWTH_COLLECTION_KIND,mobileKind]},
    OR:[{status:"approved",updatedAt:{gte:new Date(now.getTime()-86400000)}},{status:"reserved",key:{in:keys}}]},
    select:{payload:true},orderBy:{updatedAt:"asc"}});
  const states=records.map(row=>row.payload as unknown as GrowthCollectionState);
  const activeIds=new Set(activeRuns.map(run=>run.id));
  let state=states.find(state=>state.runId&&activeIds.has(state.runId)&&state.approval)??states.find(state=>!state.runId&&state.approval&&Date.parse(state.manifest.periodDueAt)<=now.getTime()&&Date.parse(state.manifest.expiresAt)>now.getTime());
  if(!state)return{status:"AWAITING_REVIEWED_MANIFEST",paidRequests:0};
  if(!state.runId){
    const saved=await saveGrowthCollection({action:"reserve",requestId:`reserve:${state.manifest.hash}`,expectedVersion:state.version,periodKey:state.id,manifestHash:state.manifest.hash,
      ...(state.manifest.device==="mobile"?{device:"mobile"}:{})},"collector",now);
    state=saved.state;
  }
  if(!state.runId)return{status:"EXISTING_RESULTS_REUSED",paidRequests:0,periodKey:state.id};
  // Dynamic import keeps the read/prepare service free of paid execution edges.
  const {resumeGrowthCollectionRun}=await import("./serp-monitor");
  const run=await resumeGrowthCollectionRun(state.runId,{allowSubmit:true,deadline:options.deadline});
  return{status:run.status,paidRequests:run.paidRequests,periodKey:state.id,runId:state.runId,run};
}
