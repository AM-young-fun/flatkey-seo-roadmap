import { checkRemainingBudget,checkUnsent,requirePriceProof,verifiedPriceReview,correctedRun } from "@/lib/growth-cost-review";
import { observationStamp } from "@/lib/reporting-clock";
import { createHash } from "node:crypto";
import { Prisma, type SerpMonitorConfig, type SerpMonitorRun, type SerpMonitorTask } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptDataForSeoCredentials } from "@/lib/dataforseo-credentials";
import { envBool } from "@/lib/env";
import { ImportRequestError } from "@/lib/ranking-import";
import { loadScheduledSerpMonitoringCohort as loadSerpTargetCohort } from "@/lib/services/serp-targets";
import { nextSerpPeriodKey, periodDue, scheduledSerpDue, SERP_SCHEDULE_LOCAL_TIME } from "@/lib/serp-periods";
import { buildSerpTask, groupSerpMarketQueries, configForSerpRegion, isSerpRegion, normalizeSerpAdvanced, normalizeSerpAtExplicitMarket, providerCostMicros, providerIdIsSafe, providerTaskEnvelope,
  quoteSerpTargets, SERP_CONFIG_ID, SERP_DEFAULT_CONFIG, SERP_MARKETS, SERP_NORMALIZATION_VERSION, SERP_PRICE_PER_QUERY_MICROS, SERP_TASK_GET_URL, SERP_TASK_POST_URL,
  serpTaskId, type SerpMonitorMutation } from "@/lib/dataforseo-serp";
import { parseSerpSampleBalance, SERP_USER_DATA_URL, SERP_SAMPLE_AUTHORIZATION_HASH, SERP_SAMPLE_MAX_QUERIES, SERP_SAMPLE_MAX_BUDGET_MICROS, SERP_SAMPLE_SAFETY_MARGIN_MICROS } from "@/lib/serp-sample";
import type { SerpMonitorConfiguration, SerpMonitorPreview, SerpMonitorRunDto, SerpMonitorStatus, SerpRunState, SerpTaskState } from "@/lib/serp-monitor-types";
import { OPTIMIZED_PAGE_SCOPE, OPTIMIZED_PAGE_MAX_QUERIES, optimizedPageUrl, optimizedPageId, monitorDay, optimizedPagePeriod } from "@/lib/optimized-page-monitor";
import { PAID_QUERY_POLICY_VERSION } from "@/lib/keyword-market-policy";
import type { SerpTarget } from "@/lib/serp-targets";
import { APPROVED_KEYWORD_REVIEW_SCOPE, APPROVED_KEYWORD_REVIEW_RUN_ID, assertApprovedKeywordReviewRun } from "@/lib/approved-keyword-review";
import { APPROVED_OTHER_KEYWORD_REVIEW_SCOPE, APPROVED_OTHER_KEYWORD_REVIEW_RUN_ID,
  assertApprovedOtherKeywordReviewRun, getApprovedOtherKeywordReviewPlan, approvedOtherTask, normalizeApprovedOtherSerpResult, type ApprovedOtherCountry } from "@/lib/approved-other-keyword-review";
import { EXTENDED_GROWTH_REQUEST, GROWTH_COLLECTION_MARKETS, GROWTH_MOBILE_SCOPE, GROWTH_SUPPLEMENT_SCOPE, growthRunScope, assertGrowthCollectionApproval, buildGrowthCollectionRequest, collectionHash, type GrowthCollectionCountry, type GrowthCollectionQuery } from "@/lib/growth-collection";
import { growthPageAuditChecks } from "@/lib/growth-live-page-evidence";

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const OPEN_RUNS = ["PLANNED", "RUNNING", "UNKNOWN"];
const TERMINAL_TASKS = ["COMPLETE", "INCOMPLETE", "FAILED"];
// A new depth is authorized only on its own growth ledger. Legacy/SAMPLE
// and one-off approvals retain their original prices and validation.
function growthCapture(configJson: unknown) {
  const config=rawRecord(configJson);
  if (config.growthCollection && config.depth===EXTENDED_GROWTH_REQUEST.depth &&
      config.maxCrawlPages===EXTENDED_GROWTH_REQUEST.maxCrawlPages &&
      (config.device==="mobile"||config.device==="desktop"))
    return {device:config.device as "desktop"|"mobile",...EXTENDED_GROWTH_REQUEST};
  return {device:"desktop",depth:100,maxCrawlPages:10,maxCostMicros:SERP_PRICE_PER_QUERY_MICROS} as const;
}
const hasTime = (deadline: number | undefined, reserveMs = 15_000) => deadline === undefined || Date.now() + reserveMs < deadline;
const requestTimeout = (deadline: number | undefined, maximum: number) => Math.max(1, Math.min(maximum, (deadline ?? Infinity) - Date.now() - 10_000));
// All 402xx account/limit failures stop further paid submission. Keep the
// ledger paused for review rather than burning through later batches.
const accountCode = (code: number) => [40100, 40104].includes(code) || (code >= 40200 && code < 40300);
const connectionFingerprint = (ciphertext: string) => createHash("sha256").update(ciphertext).digest("hex");
// The authenticated management page owns normal authorization. Deployment
// configuration retains the emergency stop, not a second hidden paid switch.
export const isSerpPaidEnvironmentEnabled = () => !envBool("DISABLE_EXTERNAL_FETCH");
export const isSerpScheduleAuthorized = (row: { paidEnabled: boolean; authorizationVersion?: number } | null) => row?.paidEnabled === true && row.authorizationVersion === 1;
function configuration(row: SerpMonitorConfig | null): SerpMonitorConfiguration {
  if (!row) return { ...SERP_DEFAULT_CONFIG };
  return { region: "US", regions: [...SERP_MARKETS], languageCode: "en", locationCode: 2840,
    device: row.device as "desktop", depth: row.depth as 100, intervalDays: row.intervalDays as 14, paidEnabled: row.paidEnabled,
    schedule: "BIWEEKLY_TUESDAY", scheduleDays: [4], timezone: "Asia/Shanghai", localTime: SERP_SCHEDULE_LOCAL_TIME,
    maxRunCostMicros: row.maxRunCostMicros, maxMonthCostMicros: row.maxMonthCostMicros, revision: row.revision,
    nextDueAt: row.nextDueAt ? scheduledSerpDue(row.nextDueAt).toISOString() : null };
}
const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
async function monthReserved(tx: Prisma.TransactionClient = prisma) {
  return (await tx.serpMonitorRun.aggregate({ where: { OR: [{ createdAt: { gte: monthStart() } }, { completedAt: { gte: monthStart() } }, { status: { in: OPEN_RUNS } }] }, _sum: { reservedCostMicros: true } }))._sum.reservedCostMicros ?? 0;
}
async function runDto(run: SerpMonitorRun): Promise<SerpMonitorRunDto> {
  const groups = await prisma.serpMonitorTask.groupBy({ by: ["state"], where: { runId: run.id }, _count: true });
  return { id: run.id, scope: (run.scope ?? "SCHEDULED") as SerpMonitorRunDto["scope"], status: run.status as SerpRunState, targetCount: run.targetCount, queryCount: run.queryCount,
    estimatedCostMicros: run.estimatedCostMicros, reservedCostMicros: run.reservedCostMicros, actualCostMicros: run.actualCostMicros,
    startedAt: run.startedAt.toISOString(), completedAt: run.completedAt?.toISOString() ?? null, errorCode: run.errorCode,
    periodKey: run.periodKey, periodLabel: run.periodLabel, periodStart: run.periodStart.toISOString(), periodEnd: run.periodEnd.toISOString(),
    taskCounts: Object.fromEntries(groups.map(group => [group.state, group._count])) as Partial<Record<SerpTaskState, number>> };
}
export async function loadSerpMonitorStatus(): Promise<SerpMonitorStatus> {
  const [row, connection, cohort, runs, reserved] = await Promise.all([
    prisma.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } }),
    prisma.dataForSeoConnection.findUnique({ where: { siteDomain: "flatkey.ai" }, select: { loginMasked: true } }),
    loadSerpTargetCohort(), prisma.serpMonitorRun.findMany({ where: { scope: { in: ["SCHEDULED", "SAMPLE"] } }, orderBy: { createdAt: "desc" }, take: 10 }), monthReserved(),
  ]);
  const config = configuration(row), quote = quoteSerpTargets(cohort.targets, SERP_MARKETS), environmentEnabled = isSerpPaidEnvironmentEnabled();
  const bySite: Record<string, number> = {};
  for (const target of cohort.targets) bySite[target.siteDomain] = (bySite[target.siteDomain] ?? 0) + 1;
  return { config, cronConfigured: Boolean(process.env.CRON_SECRET), gate: { environmentEnabled, persistedEnabled: isSerpScheduleAuthorized(row), canSpend: environmentEnabled && isSerpScheduleAuthorized(row) },
    connection: { configured: Boolean(connection), loginMasked: connection?.loginMasked ?? null },
    cohort: { hash: cohort.hash, targetCount: quote.targetCount, queryCount: quote.queryCount, allTargetCount: cohort.allTargetCount, heldTargetCount: cohort.heldTargetCount, bySite }, quote,
    budget: { monthReservedCostMicros: reserved, monthLimitMicros: config.maxMonthCostMicros }, runs: await Promise.all(runs.map(runDto)) };
}
export async function previewSerpMonitor(): Promise<SerpMonitorPreview> {
  const [row, cohort] = await Promise.all([prisma.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } }), loadSerpTargetCohort()]);
  const config = configuration(row);
  const due = config.nextDueAt ? `下一期计划于洛杉矶时间 ${observationStamp(config.nextDueAt)} 采集。` : "下次采集时间待确认。";
  return { action: "preview", cohortHash: cohort.hash, quote: quoteSerpTargets(cohort.targets, SERP_MARKETS), configuration: config, paidEnabled: false,
    message: `仅预览目标、去重查询及费用；未提交供应商任务。${due}本次预览不会触发付费抓取。` };
}
async function configureDisabled(input: Extract<SerpMonitorMutation, { action: "configure" }>) {
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    const current = await tx.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } });
    if (input.expectedRevision !== undefined && input.expectedRevision !== (current?.revision ?? 0)) throw new ImportRequestError("配置已变化，请刷新后重试", 409);
    // The legacy setup route can only pause. Enabling requires a signed fee
    // preview through the authenticated operations controls.
    const values = { paidEnabled: false, region: "US", languageCode: "en", locationCode: 2840, device: "desktop", depth: 100, schedule: "BIWEEKLY_TUESDAY", intervalDays: 14,
      maxRunCostMicros: input.maxRunCostMicros ?? current?.maxRunCostMicros ?? SERP_DEFAULT_CONFIG.maxRunCostMicros,
      maxMonthCostMicros: input.maxMonthCostMicros ?? current?.maxMonthCostMicros ?? SERP_DEFAULT_CONFIG.maxMonthCostMicros };
    await tx.serpMonitorConfig.upsert({ where: { id: SERP_CONFIG_ID }, create: { id: SERP_CONFIG_ID, ...values }, update: { ...values, revision: { increment: 1 } } });
  });
  return loadSerpMonitorStatus();
}
function requirePaidEnvironment() {
  if (!isSerpPaidEnvironmentEnabled()) throw new ImportRequestError("付费SERP抓取尚未启用，本次未请求供应商", 409);
}
async function credentials() {
  const connection = await prisma.dataForSeoConnection.findUnique({ where: { siteDomain: "flatkey.ai" } });
  if (!connection) throw new ImportRequestError("DataForSEO连接不存在", 409);
  return { ...decryptDataForSeoCredentials(connection.encryptedCredentials), connectionVersion: connection.connectionVersion, connectionHash: connectionFingerprint(connection.encryptedCredentials) };
}
const basicHeader = (value: { apiLogin: string; apiPassword: string }) => `Basic ${Buffer.from(`${value.apiLogin}:${value.apiPassword}`).toString("base64")}`;
const rawRecord = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

type BalanceVerification = { connectionHash: string; expiresAt: number };
type BatchContext = { balance?: BalanceVerification };

async function readSubmissionBalance(connection: Awaited<ReturnType<typeof credentials>>, deadline?: number) {
  async function read() {
    const response = await fetch(SERP_USER_DATA_URL, { method: "GET", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(requestTimeout(deadline, 12_000)), headers: { Authorization: basicHeader(connection) } });
    if (!response.ok) throw new Error(`BALANCE_HTTP_${response.status}`);
    return parseSerpSampleBalance(await response.json());
  }
  try { return await read(); }
  catch (error) {
    if (!hasTime(deadline, 75_000)) throw error;
    // This endpoint is read-only. Retrying a paid POST remains forbidden.
    return read();
  }
}

async function submitOneBatch(runId: string, sampleAuthorizationHash?: string, deadline?: number, manualPageId?: string, worker?: BatchContext, approvedReview?: "original" | "other", growthApproved = false): Promise<number> {
  // Leave room for balance lookup, reservation, one non-retryable POST, raw
  // persistence and its atomic receipt association before the worker exits.
  if (!hasTime(deadline, 75_000)) return 0;
  if (!sampleAuthorizationHash) requirePaidEnvironment();
  else if (sampleAuthorizationHash !== SERP_SAMPLE_AUTHORIZATION_HASH || envBool("DISABLE_EXTERNAL_FETCH")) throw new ImportRequestError("小批抓取授权无效或外部请求已暂停", 409);
  const connection = await credentials();
  if (!sampleAuthorizationHash) {
    const run = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: runId } });
    if (run.status === "UNKNOWN" || run.errorCode?.startsWith("ACCOUNT_")) return 0;
    if (worker?.balance?.connectionHash !== connection.connectionHash || worker.balance.expiresAt <= Date.now()) {
      const planned = await prisma.serpMonitorTask.count({ where: { runId, state: "PLANNED" } });
      if (!planned) return 0;
      let available: number | null = null;
      try { available = await readSubmissionBalance(connection, deadline); }
      catch (error) {
        const reason = error instanceof Error && /^(BALANCE_HTTP_\d{3}|BALANCE_NOT_VERIFIED)$/.test(error.message)
          ? error.message : error instanceof Error ? error.name : "UnknownError";
        console.warn("DataForSEO balance check failed before paid SERP submission", { runId, reason });
      }
      if (available === null || available < planned * growthCapture(run.configJson).maxCostMicros + SERP_SAMPLE_SAFETY_MARGIN_MICROS) {
        await prisma.serpMonitorRun.updateMany({ where: { id: runId, status: { in: ["PLANNED", "RUNNING"] }, errorCode: null },
          data: { status: "UNKNOWN", errorCode: available === null ? "ACCOUNT_BALANCE_UNVERIFIED" : "ACCOUNT_BALANCE_INSUFFICIENT" } });
        return 0;
      }
      // The original reservation already covers all remaining tasks. Reuse
      // this check briefly within one worker as that task list shrinks.
      if (worker) worker.balance = { connectionHash: connection.connectionHash, expiresAt: Date.now() + 60_000 };
    }
  }
  if (!hasTime(deadline, 60_000)) return 0;
  const batch = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    const config = await tx.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } });
    const run = await tx.serpMonitorRun.findUniqueOrThrow({ where: { id: runId } });
    let growthQueries:Map<string,GrowthCollectionQuery>|null=null;
    if (sampleAuthorizationHash) {
      if (process.env.DATAFORSEO_SERP_PAID_ENABLED === "true" || config?.paidEnabled || run.scope !== "SAMPLE" || run.sampleAuthorizationHash !== sampleAuthorizationHash) throw new ImportRequestError("小批授权不匹配，或全量计划未保持关闭", 409);
      const approved = rawRecord(run.configJson), cap = approved.sampleMaxBudgetMicros, balance = approved.sampleBalanceBeforeMicros;
      const expiration = Date.parse(String(approved.sampleAuthorizationExpiresAt ?? ""));
      if (approved.sampleAuthorizationHash !== sampleAuthorizationHash || !Number.isFinite(expiration) || expiration < Date.now() ||
        !Number.isSafeInteger(cap) || Number(cap) > SERP_SAMPLE_MAX_BUDGET_MICROS || !Number.isSafeInteger(balance) ||
        run.queryCount < 1 || run.queryCount > SERP_SAMPLE_MAX_QUERIES || run.estimatedCostMicros !== run.queryCount * SERP_PRICE_PER_QUERY_MICROS ||
        run.reservedCostMicros !== run.estimatedCostMicros || run.reservedCostMicros > Number(cap) || run.reservedCostMicros + SERP_SAMPLE_SAFETY_MARGIN_MICROS > Number(balance)) throw new ImportRequestError("小批授权已过期或超出余额预算，未提交任务", 409);
      const allTasks = await tx.serpMonitorTask.findMany({ where: { runId } });
      if (allTasks.length !== run.queryCount) throw new ImportRequestError("小批任务清单与授权不一致", 409);
      const targetIds = new Set<string>();
      const frozen = new Map<string, Record<string, unknown>>((Array.isArray(run.cohortJson) ? run.cohortJson : []).map(raw => {
        const item = rawRecord(raw); return [`${item.siteDomain}:${item.keywordId}`, item] as const;
      }));
      for (const task of allTasks) {
        if (!isSerpRegion(task.region) || task.queryKey !== `${task.region}:${task.keyword.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()}`) throw new ImportRequestError("小批国家或查询标识不一致", 409);
        const keywordKey = task.queryKey.slice(3);
        if (!Array.isArray(task.targetsJson)) throw new ImportRequestError("小批目标清单无效", 409);
        const taskTargetIds: string[] = [];
        for (const raw of task.targetsJson) {
          const target = rawRecord(raw), id = `${target.siteDomain}:${target.keywordId}`, original = frozen.get(id);
          if (!original || typeof original.keyword !== "string" || original.keyword.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() !== keywordKey ||
            typeof target.keyword !== "string" || target.keyword.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() !== keywordKey ||
            !Array.isArray(target.targetUrls) || !Array.isArray(original.targetUrls) ||
            JSON.stringify([...target.targetUrls].sort()) !== JSON.stringify([...original.targetUrls].sort())) throw new ImportRequestError("小批目标与冻结的正式词库不一致", 409);
          targetIds.add(id); taskTargetIds.push(id);
        }
        if (!taskTargetIds.length || new Set(taskTargetIds).size !== taskTargetIds.length) throw new ImportRequestError("关键词国家目标集合无效", 409);
        const expected = buildSerpTask({ keyword: task.keyword, queryKey: task.queryKey, targets: [] }, task.id, configForSerpRegion(task.region));
        const saved = rawRecord(task.requestJson);
        if (Object.keys(saved).length !== Object.keys(expected).length || Object.entries(expected).some(([key, value]) => saved[key] !== value)) throw new ImportRequestError("小批查询参数已变化，未提交任务", 409);
      }
      const allowed = Array.isArray(approved.selectedTargetIds) ? approved.selectedTargetIds : [];
      if (allowed.length !== targetIds.size || new Set(allowed).size !== targetIds.size || run.targetCount !== targetIds.size || allowed.some(id => typeof id !== "string" || !targetIds.has(id))) throw new ImportRequestError("小批目标超出授权范围", 409);
      const expectedQueries = groupSerpMarketQueries([...frozen.entries()].filter(([id]) => targetIds.has(id)).map(([, value]) => value as unknown as SerpTarget));
      if (expectedQueries.length !== allTasks.length || allTasks.some(task => {
        const query = expectedQueries.find(item => item.queryKey === task.queryKey);
        const keys = (rows: unknown) => Array.isArray(rows) ? rows.map(raw => { const row = rawRecord(raw); return `${row.siteDomain}:${row.keywordId}`; }).sort().join("\n") : "";
        return !query || keys(query.targets) !== keys(task.targetsJson);
      })) throw new ImportRequestError("小批国家范围与已审核主国家/额外国家不一致，未提交任务", 409);
    } else if (approvedReview) {
      if (config?.paidEnabled) throw new ImportRequestError("本次一次性授权不改变常设付费计划，请先核对配置", 409);
      const allTasks = await tx.serpMonitorTask.findMany({ where: { runId }, select: {
        id: true, runId: true, queryKey: true, keyword: true, region: true, targetsJson: true,
        requestJson: true, state: true, costMicros: true,
      } });
      if (approvedReview === "other") assertApprovedOtherKeywordReviewRun(run, allTasks);
      else assertApprovedKeywordReviewRun(run, allTasks);
    } else if (growthApproved) {
      const {growthCollectionRecordKey,readGrowthCollection}=await import("./growth-collection");
      const meta=rawRecord(rawRecord(run.configJson).growthCollection),periodKey=typeof meta.periodKey==="string"?meta.periodKey:"";
      const supplement=meta.supplement===true;
      const device=run.scope===GROWTH_MOBILE_SCOPE?"mobile":"desktop";
      const approval=await readGrowthCollection(periodKey,tx,supplement,device);
      if(!approval)throw new ImportRequestError("本轮缺少真实人工批准的冻结清单",403);
      // New charges consume current normal QA counterevidence too. A REVIEW
      // may retain old READY/targetUrls, so inventory flags cannot bypass it.
      const liveTargets=approval.manifest.targets;
      const audits=await tx.keywordSourceRow.findMany({where:{sourceId:"page_audit",OR:liveTargets.filter(target=>target.keywordId).map(target=>({siteDomain:target.site,rowKey:`keyword:${target.keywordId}`}))},select:{siteDomain:true,sourceId:true,rowKey:true,snapshotHash:true,snapshot:true}});
      assertGrowthCollectionApproval(approval,new Date(),{newSubmission:true,pageLiveChecks:[...(approval.manifest.pageLiveChecks??[]),...growthPageAuditChecks(audits,liveTargets)]});
      const manifest=approval.manifest,allTasks=await tx.serpMonitorTask.findMany({where:{runId},select:{
        id:true,keyword:true,queryKey:true,region:true,targetsJson:true,requestJson:true,state:true,providerTaskId:true,costMicros:true
      }});
      const corrected=checkRemainingBudget(approval,run,config,allTasks);
      const booked=new Set(corrected?.paidIds??[]);
      const ceiling=corrected?.maxCostMicros??manifest.maxCostMicros;
      const revision=corrected?.configRevision??manifest.configRevision;
      growthQueries=new Map(manifest.queries.map(query=>[query.key,query]));
      const frozen=rawRecord(run.configJson);
      if(approval.runId!==runId||run.periodKey!==periodKey||run.scope!==growthRunScope(supplement,device)||
        frozen.device!==manifest.device||frozen.depth!==manifest.depth||frozen.maxCrawlPages!==manifest.maxCrawlPages||
        meta.recordKey!==growthCollectionRecordKey(periodKey,supplement,device)||meta.manifestHash!==manifest.hash||
        run.cohortHash!==manifest.hash||run.queryCount!==manifest.queries.length||run.reservedCostMicros!==ceiling||run.estimatedCostMicros!==ceiling||
        allTasks.length!==manifest.queries.length||config?.revision!==revision)throw new ImportRequestError("执行账本与已批清单、版本或费用不一致",409);
      for(const task of allTasks){
        const query=manifest.queries.find(query=>query.key===task.queryKey);
        if(!query||task.id!==serpTaskId(runId,query.key)||task.keyword!==query.keyword||task.region!==query.country)throw new ImportRequestError("任务国家或原词扩大了人工批准范围",409);
        const expectedTargets=query.targetIds.map(targetId=>{const target=manifest.targets.find(target=>target.id===targetId)!;return{siteDomain:target.site,keywordId:target.keywordId,keyword:target.keyword,targetUrls:target.publishedUrls};});
        if(collectionHash(task.targetsJson)!==collectionHash(expectedTargets))throw new ImportRequestError("任务页面或站点范围与批准清单不符",409);
        const expected:Record<string,unknown>=buildGrowthCollectionRequest(query,task.id),saved=rawRecord(task.requestJson);
        // A completed pre-change request is immutable and can never be selected.
        if(booked.has(task.id))delete expected.resolve_poisoned_results;
        if(Object.keys(saved).length!==Object.keys(expected).length||Object.entries(expected).some(([key,value])=>saved[key]!==value))throw new ImportRequestError("任务市场语言、深度或收费参数已变化",409);
      }
    } else if (manualPageId) {
      const approved = rawRecord(run.configJson), pageUrl = typeof approved.optimizedPageUrl === "string" ? optimizedPageUrl(approved.optimizedPageUrl) : null;
      if (run.scope !== OPTIMIZED_PAGE_SCOPE || !pageUrl || optimizedPageId(pageUrl) !== manualPageId || approved.optimizedPageId !== manualPageId ||
        approved.optimizedDay !== monitorDay() || run.periodKey !== optimizedPagePeriod(manualPageId, monitorDay()) ||
        run.queryCount < 1 || run.queryCount > OPTIMIZED_PAGE_MAX_QUERIES || run.reservedCostMicros !== run.queryCount * SERP_PRICE_PER_QUERY_MICROS)
        throw new ImportRequestError("页面当日抓取授权不匹配，未提交任务", 409);
    } else throw new ImportRequestError("旧SCHEDULED新增付费已退役；请先审核本期确切清单和费用，原已付providerId仍可免费读取", 410);
    if (run.status === "UNKNOWN") throw new ImportRequestError("供应商接收结果不明，禁止重复提交", 409);
    if (run.connectionVersion !== connection.connectionVersion || rawRecord(run.configJson).connectionHash !== connection.connectionHash) throw new ImportRequestError("采集期间连接已变化，请先核对原账本", 409);
    if (worker?.balance && worker.balance.expiresAt <= Date.now()) return [];
    const active = await tx.serpMonitorTask.findFirst({ where: { runId, state: { in: ["SUBMITTING", "UNKNOWN"] } } });
    if (active) return [];
    const selected = await tx.serpMonitorTask.findMany({ where: { runId, state: "PLANNED" }, orderBy: [{ keyword: "asc" }, { region: "asc" }], take: 100 });
    if (!selected.length) return [];
    if (!growthApproved && !approvedReview && run.scope !== OPTIMIZED_PAGE_SCOPE && rawRecord(run.configJson).paidQueryPolicyVersion !== PAID_QUERY_POLICY_VERSION) throw new ImportRequestError("旧四国广播批次已停止新增付费提交；保留已提交结果，重新核对国家范围与费用", 409);
    const approvedOtherQueries = approvedReview === "other" ? new Map(getApprovedOtherKeywordReviewPlan().queries.map(query => [query.queryKey, query])) : null;
    for (const task of selected) {
      if(runId===correctedRun)checkUnsent(task);
      const otherQuery = approvedOtherQueries?.get(task.queryKey);
      if (approvedReview === "other" && !otherQuery) throw new ImportRequestError("此词不在已批准的其他国家补采清单", 409);
      const growthQuery=growthQueries?.get(task.queryKey);
      if(growthApproved&&!growthQuery)throw new ImportRequestError("任务不在已审增长清单中",409);
      const expected = growthQuery ? buildGrowthCollectionRequest(growthQuery,task.id) : approvedReview === "other"
        ? approvedOtherTask(otherQuery!, task.id)
        : buildSerpTask({ keyword: task.keyword, queryKey: task.queryKey, targets: [] }, task.id, configForSerpRegion(task.region as SerpMonitorConfiguration["region"]));
      const saved = rawRecord(task.requestJson);
      if (Object.keys(saved).length !== Object.keys(expected).length || Object.entries(expected).some(([key, value]) => saved[key] !== value)) throw new ImportRequestError("国家、语言或查询参数与冻结账本不一致", 409);
      if (!growthApproved && !approvedReview && run.scope !== OPTIMIZED_PAGE_SCOPE) {
        const assigned = groupSerpMarketQueries((Array.isArray(task.targetsJson) ? task.targetsJson : []) as unknown as SerpTarget[]);
        if (!assigned.some(query => query.queryKey === task.queryKey && query.region === task.region)) throw new ImportRequestError("缺少此关键词国家的明确研究证据，未提交付费任务", 409);
      }
    }
    const claimed=await tx.serpMonitorTask.updateMany({ where: { id: { in: selected.map(task => task.id) }, state: "PLANNED",
      ...(runId===correctedRun?{runId,submittedAt:null,providerTaskId:null,submissionRaw:null,rawResponse:null,
        normalizedJson:{equals:Prisma.DbNull},lastPolledAt:null,checkedAt:null,errorCode:null,costMicros:null}:{}) },
      data: { state: "SUBMITTING", submittedAt: new Date() } });
    if(runId===correctedRun)requirePriceProof(claimed.count===selected.length);
    await tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "RUNNING" } });
    return selected;
  }, { maxWait: 10_000, timeout: 20_000 });
  if (!batch.length) return 0;
  let raw: string;
  try {
    // The reservation above is durable. Exactly one POST for this batch, no
    // retries/redirects: a lost response is UNKNOWN, never PLANNED again.
    const response = await fetch(SERP_TASK_POST_URL, { method: "POST", redirect: "error", signal: AbortSignal.timeout(requestTimeout(deadline, 12_000)),
      headers: { "Content-Type": "application/json", Authorization: basicHeader(connection) }, body: JSON.stringify(batch.map(task => task.requestJson)) });
    raw = await response.text();
    // Even HTTP errors may follow accepted tasks. Preserve the response and
    // decide each task using its echoed tag, never assume a free retry.
  } catch {
    await markUnknown(runId, batch.map(task => task.id), "SUBMISSION_OUTCOME_UNKNOWN");
    return batch.length;
  }
  await prisma.serpMonitorTask.updateMany({ where: { id: { in: batch.map(task => task.id) }, state: "SUBMITTING" }, data: { submissionRaw: raw } });
  await associateSubmissionReceipt(runId, batch, raw);
  return batch.length;
}
// One fixed, single-use user authorization can submit only its small reserved
// ledger. It never changes either scheduled spending gate or its due date.
export async function submitSerpSampleBatch(runId: string, authorizationHash: string) {
  return submitOneBatch(runId, authorizationHash);
}
// Only the authenticated single-page start path calls this, after committing
// its unique daily ledger. Neither cron nor free polling can submit it again.
export async function submitOptimizedPageBatch(runId: string, pageId: string) {
  return submitOneBatch(runId, undefined, undefined, pageId);
}
async function enforceCostBoundsInTransaction(tx: Prisma.TransactionClient, runId: string, batchIds?: string[], batchReportedCost: number | null = null) {
    const run = await tx.serpMonitorRun.findUniqueOrThrow({ where: { id: runId } });
    const total = (await tx.serpMonitorTask.aggregate({ where: { runId }, _sum: { costMicros: true } }))._sum.costMicros ?? 0;
    const batchTotal = batchIds ? (await tx.serpMonitorTask.aggregate({ where: { id: { in: batchIds } }, _sum: { costMicros: true } }))._sum.costMicros ?? 0 : 0;
    const observed = Math.max(total, run.actualCostMicros ?? 0, batchIds && batchReportedCost != null ? total - batchTotal + batchReportedCost : 0);
    const amendment=verifiedPriceReview(run);
    const taskLimit=growthCapture(run.configJson).maxCostMicros;
    const excessiveTask = await tx.serpMonitorTask.findFirst({ where: amendment ? {runId, OR:[
      {id:{in:amendment.paidIds},costMicros:{gt:6600}},
      {id:{notIn:amendment.paidIds},costMicros:{gt:SERP_PRICE_PER_QUERY_MICROS}}
    ]}:{ runId, costMicros: { gt: taskLimit } }, select: { id: true } });
    if (excessiveTask || observed > run.reservedCostMicros || (batchIds && batchReportedCost != null && batchReportedCost > batchIds.length * taskLimit) || run.errorCode?.startsWith("COST_")) {
      // Keep every accepted provider ID available for free retrieval. Preserve
      // the original reservation, raising it if the already-paid receipt is
      // higher; no subsequent paid batch may proceed without manual review.
      await tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "UNKNOWN", errorCode: "COST_LIMIT_EXCEEDED",
        actualCostMicros: observed, reservedCostMicros: Math.max(run.reservedCostMicros, observed) } });
    }
}
async function enforceCostBounds(runId: string, batchIds?: string[], batchReportedCost: number | null = null) {
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    await enforceCostBoundsInTransaction(tx, runId, batchIds, batchReportedCost);
  }, { maxWait: 10_000, timeout: 20_000 });
}
async function associateSubmissionReceipt(runId: string, batch: SerpMonitorTask[], raw: string) {
  let parsed: Record<string, unknown>;
  try { parsed = rawRecord(JSON.parse(raw)); } catch { await markUnknown(runId, batch.map(task => task.id), "INVALID_SUBMISSION_RECEIPT"); return; }
  const providerTasks = Array.isArray(parsed.tasks) ? parsed.tasks.map(rawRecord) : [];
  const providerIds = providerTasks.map(task => task.id).filter(providerIdIsSafe);
  let accountError = accountCode(Number(parsed.status_code)) ? `ACCOUNT_${parsed.status_code}` : null;
  const changes: Array<{ id: string; state: string; providerId: string | null; cost: number | null; error: string | null }> = batch.map(task => {
    const matches = providerTasks.filter(item => rawRecord(item.data).tag === task.id), received = matches[0];
    const code = Number(received?.status_code), id = received?.id;
    if (accountCode(code)) accountError = `ACCOUNT_${code}`;
    if (parsed.status_code !== 20000 || matches.length !== 1 || (providerIdIsSafe(id) && providerIds.filter(value => value === id).length !== 1)) {
      return { id: task.id, state: "UNKNOWN", providerId: null, cost: null, error: "UNMATCHED_SUBMISSION_RECEIPT" };
    }
    const cost = providerCostMicros(received.cost);
    if (providerIdIsSafe(id) && [20000, 20100, 20101, 20102].includes(code)) return { id: task.id, state: "QUEUED", providerId: id, cost, error: null };
    if (code >= 40000 && code < 50000) return { id: task.id, state: "FAILED", providerId: null, cost, error: `PROVIDER_${code}` };
    return { id: task.id, state: "UNKNOWN", providerId: null, cost, error: "UNCONFIRMED_PROVIDER_TASK" };
  });
  // Associate a whole committed POST and enforce its budget in one transaction.
  // Another worker cannot submit the next batch between receipt writes and an
  // account/cost stop. Raw submission evidence was saved before this step.
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    const existing = await tx.serpMonitorTask.findMany({ where: { providerTaskId: { in: changes.flatMap(change => change.providerId ? [change.providerId] : []) } }, select: { id: true, providerTaskId: true } });
    for (const change of changes) if (change.providerId && existing.some(task => task.providerTaskId === change.providerId && task.id !== change.id)) {
      change.state = "UNKNOWN"; change.error = "PROVIDER_ID_ALREADY_OWNED"; change.providerId = null;
    }
    const values = Prisma.join(changes.map(change => Prisma.sql`(${change.id}::text, ${change.state}::text,
      ${change.providerId}::text, ${change.cost}::integer, ${change.error}::text)`));
    await tx.$executeRaw(Prisma.sql`
      /* serp-monitor:submission-receipts */
      UPDATE "SerpMonitorTask" AS task SET state = receipt.state, "providerTaskId" = receipt.provider_id,
        "costMicros" = COALESCE(receipt.cost, task."costMicros"), "errorCode" = receipt.error, "updatedAt" = CURRENT_TIMESTAMP
      FROM (VALUES ${values}) AS receipt(id, state, provider_id, cost, error)
      WHERE task.id = receipt.id AND task."runId" = ${runId} AND task.state = 'SUBMITTING'
    `);
    if (accountError || changes.some(change => change.state === "UNKNOWN")) await tx.serpMonitorRun.update({ where: { id: runId }, data: {
      status: "UNKNOWN", errorCode: accountError ?? "UNCONFIRMED_PROVIDER_TASK",
    } });
    await enforceCostBoundsInTransaction(tx, runId, batch.map(task => task.id), providerCostMicros(parsed.cost));
  }, { maxWait: 10_000, timeout: 20_000 });
}
async function markUnknown(runId: string, ids: string[], errorCode: string) {
  await prisma.$transaction(async tx => {
    await tx.serpMonitorTask.updateMany({ where: { id: { in: ids }, state: "SUBMITTING" }, data: { state: "UNKNOWN", errorCode } });
    await tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "UNKNOWN", errorCode } });
  });
}
type ResultChange = { id: string; cost: number | null; normalized: Prisma.InputJsonValue | null; checkedAt: Date | null; state: string; errorCode: string | null };
async function saveNormalizedResults(runId: string, changes: ResultChange[], marker = "serp-monitor:normalized-results", taskLimit=SERP_PRICE_PER_QUERY_MICROS) {
  if (!changes.length) return;
  const values = Prisma.join(changes.map(change => Prisma.sql`(${change.id}::text, ${change.cost}::integer,
    ${change.normalized === null ? null : JSON.stringify(change.normalized)}::jsonb, ${change.checkedAt}::timestamp,
    ${change.state}::text, ${change.errorCode}::text)`));
  // The marker is selected internally, never from a request. Both paths use
  // exactly the same guarded update and never overwrite unreceived evidence.
  await prisma.$transaction(tx => tx.$executeRaw(Prisma.sql`
    ${Prisma.raw(`/* ${marker} */`)}
    UPDATE "SerpMonitorTask" AS task SET "costMicros" = settled.cost, "normalizedJson" = settled.normalized,
      "checkedAt" = settled.checked_at, state = settled.state, "errorCode" = settled.error, "updatedAt" = CURRENT_TIMESTAMP
    FROM (VALUES ${values}) AS settled(id, cost, normalized, checked_at, state, error)
    WHERE task.id = settled.id AND task."runId" = ${runId}
      AND task.state IN ('RECEIVED', 'INCOMPLETE', 'COMPLETE')
      AND (task."costMicros" IS DISTINCT FROM settled.cost OR task."normalizedJson" IS DISTINCT FROM settled.normalized
        OR task."checkedAt" IS DISTINCT FROM settled.checked_at OR task.state IS DISTINCT FROM settled.state
        OR task."errorCode" IS DISTINCT FROM settled.error)
  `), { maxWait: 5_000, timeout: 10_000 });
  if (changes.some(change => change.cost !== null && change.cost > taskLimit)) await enforceCostBounds(runId);
}
async function replayTasks(tasks: SerpMonitorTask[], config: SerpMonitorConfiguration) {
  if (!tasks.length) return;
  const capture=growthCapture(config);
  const changes: ResultChange[] = [];
  for (const task of tasks) {
    if (!task.rawResponse || !task.providerTaskId) continue;
    let cost = task.costMicros;
    try {
      const raw = JSON.parse(task.rawResponse), receipt = providerTaskEnvelope(raw, task.providerTaskId);
      // Successful GET is the settled cost, including refunds. Submission raw
      // remains immutable evidence of the original prepayment.
      cost = (receipt.status_code === 20000 ? providerCostMicros(receipt.cost) : null) ?? cost;
      const growthMarket=rawRecord(config).growthCollection?GROWTH_COLLECTION_MARKETS[task.region as GrowthCollectionCountry]:null;
      if(rawRecord(config).growthCollection&&!growthMarket)throw new Error("GROWTH_MARKET_UNSUPPORTED");
      const request=rawRecord(task.requestJson);
      if(growthMarket && (request.device!==capture.device||request.depth!==capture.depth||
        request.max_crawl_pages!==capture.maxCrawlPages))throw new Error("GROWTH_CAPTURE_MISMATCH");
      const normalized = growthMarket ? normalizeSerpAtExplicitMarket(raw,{providerTaskId:task.providerTaskId,keyword:task.keyword,config:{device:capture.device,depth:capture.depth,locationCode:growthMarket.locationCode,languageCode:growthMarket.languageCode},searchDomain:growthMarket.searchDomain}) : task.runId === APPROVED_OTHER_KEYWORD_REVIEW_RUN_ID
        ? normalizeApprovedOtherSerpResult(raw, { providerTaskId: task.providerTaskId, keyword: task.keyword, region: task.region as ApprovedOtherCountry })
        : normalizeSerpAdvanced(raw, { providerTaskId: task.providerTaskId, keyword: task.keyword,
          config: configForSerpRegion((task.region ?? config.region) as SerpMonitorConfiguration["region"], config) });
      changes.push({ id: task.id, cost, normalized: json(normalized), checkedAt: new Date(normalized.checkedAt),
        state: normalized.captureComplete ? "COMPLETE" : "INCOMPLETE", errorCode: normalized.captureComplete ? null : "ORGANIC_STRUCTURE_INVALID" });
    } catch {
      changes.push({ id: task.id, cost, normalized: null, checkedAt: null, state: "INCOMPLETE", errorCode: "RESULT_VALIDATION_FAILED_V2" });
    }
  }
  await saveNormalizedResults(tasks[0].runId, changes, undefined, capture.maxCostMicros);
}

async function repairCachedSampleResults(run: SerpMonitorRun) {
  if (run.scope !== "SAMPLE") return;
  // Upgrade the entire bounded trial locally. Versioned normalized results
  // separate completed collection from full top100 coverage. A single SQL
  // update also settles cached fees; subsequent resumes issue no repair writes.
  const cached = await prisma.serpMonitorTask.findMany({ where: { runId: run.id, state: { in: ["RECEIVED", "INCOMPLETE", "COMPLETE"] },
    rawResponse: { not: null }, providerTaskId: { not: null } }, take: SERP_SAMPLE_MAX_QUERIES });
  const changes: Array<{ id: string; cost: number | null; normalized: Prisma.InputJsonValue | null; checkedAt: Date | null; state: string; errorCode: string | null }> = [];
  for (const task of cached) {
    let cost = task.costMicros;
    try {
      const raw = JSON.parse(task.rawResponse!), receipt = providerTaskEnvelope(raw, task.providerTaskId!);
      cost = (receipt.status_code === 20000 ? providerCostMicros(receipt.cost) : null) ?? task.costMicros;
      const current = rawRecord(task.normalizedJson);
      const currentVersion = current.normalizationVersion === SERP_NORMALIZATION_VERSION && typeof current.captureComplete === "boolean" &&
        Number.isInteger(current.organicCount) && Number.isInteger(current.coveredThroughRank) &&
        ["EXACT", "AUTOCORRECTED"].includes(String(current.queryStatus)) && Object.hasOwn(current, "correctedKeyword") &&
        Object.hasOwn(current, "spellType") && Object.hasOwn(current, "pagesCount");
      const normalized = currentVersion ? current : normalizeSerpAdvanced(raw, {
        providerTaskId: task.providerTaskId!, keyword: task.keyword,
        config: configForSerpRegion((task.region ?? "US") as SerpMonitorConfiguration["region"], run.configJson as unknown as SerpMonitorConfiguration),
      });
      const state = normalized.captureComplete === true ? "COMPLETE" : "INCOMPLETE", errorCode = state === "COMPLETE" ? null : "ORGANIC_STRUCTURE_INVALID";
      const checkedAt = new Date(String(normalized.checkedAt));
      if (!Number.isFinite(checkedAt.getTime())) throw new Error("INVALID_CACHED_TIMESTAMP");
      if (!currentVersion || cost !== task.costMicros || state !== task.state || errorCode !== task.errorCode) changes.push({
        id: task.id, cost, normalized: json(normalized), checkedAt, state, errorCode,
      });
    } catch {
      // No fabricated capture or timestamp for invalid cached evidence. The
      // versioned error prevents endlessly rewriting an immutable bad receipt.
      if (task.errorCode !== "RESULT_VALIDATION_FAILED_V2" || cost !== task.costMicros) changes.push({
        id: task.id, cost, normalized: null, checkedAt: null, state: "INCOMPLETE", errorCode: "RESULT_VALIDATION_FAILED_V2",
      });
    }
  }
  if (!changes.length) return;
  await saveNormalizedResults(run.id, changes, "serp-monitor:upgrade-cached-sample-results");
}

type PollChange = { task: SerpMonitorTask; state: string; raw: string | null; cost: number | null; error: string | null; accountError: string | null };
async function fetchResult(task: SerpMonitorTask, authorization: string, deadline?: number): Promise<PollChange> {
  const pending = (error: string, accountError: string | null = null): PollChange => ({ task, state: "QUEUED", raw: null, cost: task.costMicros, error, accountError });
  if (!hasTime(deadline, 20_000)) return pending("POLL_TIME_BUDGET");
  if (!providerIdIsSafe(task.providerTaskId)) return pending("POLL_INVALID_PROVIDER_ID");
  let raw: string;
  try {
    const response = await fetch(`${SERP_TASK_GET_URL}/${task.providerTaskId}`, { method: "GET", redirect: "error",
      signal: AbortSignal.timeout(requestTimeout(deadline, 8_000)), headers: { Authorization: authorization } });
    if (!response.ok) return pending(`POLL_HTTP_${response.status}`, [401, 403].includes(response.status) ? `ACCOUNT_HTTP_${response.status}` : null);
    raw = await response.text();
  } catch { return pending("POLL_RETRY_FREE"); }
  let received: Record<string, unknown>;
  try {
    const body = JSON.parse(raw), rootCode = Number(rawRecord(body).status_code);
    if (accountCode(rootCode)) return pending(`PROVIDER_${rootCode}`, `ACCOUNT_${rootCode}`);
    received = providerTaskEnvelope(body, task.providerTaskId);
  }
  catch { return pending("POLL_INVALID_RECEIPT"); }
  const code = Number(received.status_code);
  // 40601 is "Task Handed": accepted but not yet queued, not a failed task.
  // Keep its paid ID eligible for free GETs just like "Task In Queue" (40602).
  if ([20100, 20101, 20102, 40601, 40602].includes(code)) return pending("PROVIDER_NOT_READY");

  if (accountCode(code)) return pending(`PROVIDER_${code}`, `ACCOUNT_${code}`);
  if (code !== 20000) return { task, state: "FAILED", raw, cost: task.costMicros, error: `PROVIDER_${code}`, accountError: null };
  return { task, state: "RECEIVED", raw, cost: providerCostMicros(received.cost) ?? task.costMicros, error: null, accountError: null };
}
async function pollResults(runId: string, config: SerpMonitorConfiguration, limit: number, dueBefore: Date, deadline?: number) {
  if (limit <= 0 || envBool("DISABLE_EXTERNAL_FETCH") || !hasTime(deadline, 30_000)) return 0;
  // Claim a bounded group before free GETs. This is a retry timestamp, not a
  // paid reservation; interrupted free reads become eligible again shortly.
  const tasks = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`serp-monitor:poll:${runId}`}))`;
    const selected = await tx.serpMonitorTask.findMany({ where: { runId, state: "QUEUED", providerTaskId: { not: null },
      OR: [{ lastPolledAt: null }, { lastPolledAt: { lt: dueBefore } }] },
      orderBy: [{ lastPolledAt: { sort: "asc", nulls: "first" } }, { keyword: "asc" }, { region: "asc" }], take: Math.min(40, limit) });
    if (selected.length) await tx.serpMonitorTask.updateMany({ where: { id: { in: selected.map(task => task.id) }, state: "QUEUED" }, data: { lastPolledAt: new Date() } });
    return selected;
  }, { maxWait: 5_000, timeout: 10_000 });
  if (!tasks.length) return 0;
  const authorization = basicHeader(await credentials());
  const changes: PollChange[] = [];
  const taskLimit=growthCapture(config).maxCostMicros;
  // Gather at most 40 known-ID responses with eight requests in flight. Save
  // the group in two SQL statements instead of two writes for every keyword.
  // If a free response is lost before caching, only its free GET is retried.
  for (let index = 0; index < tasks.length && hasTime(deadline, 30_000); index += 8) {
    const wave = await Promise.all(tasks.slice(index, index + 8).map(task => fetchResult(task, authorization, deadline)));
    changes.push(...wave);
    if (wave.some(change => change.accountError || (change.cost !== null && change.cost > taskLimit))) break;
  }
  if (!changes.length) return 0;
  const accountError = changes.find(change => change.accountError)?.accountError;
  const costAnomaly = changes.some(change => change.cost !== null && change.cost > taskLimit);
  const values = Prisma.join(changes.map(change => Prisma.sql`(${change.task.id}::text, ${change.state}::text,
    ${change.raw}::text, ${change.cost}::integer, ${change.error}::text)`));
  // Raw evidence is durable before parsing. Only an exceptional account/fee
  // response needs the paid-budget lock and full cost audit; normal settled
  // fees cannot exceed the already-guarded per-query prepayment.
  await prisma.$transaction(async tx => {
    if (accountError || costAnomaly) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    await tx.$executeRaw(Prisma.sql`
      /* serp-monitor:raw-results */
      UPDATE "SerpMonitorTask" AS task SET state = receipt.state, "rawResponse" = COALESCE(receipt.raw, task."rawResponse"),
        "costMicros" = receipt.cost, "errorCode" = receipt.error, "updatedAt" = CURRENT_TIMESTAMP
      FROM (VALUES ${values}) AS receipt(id, state, raw, cost, error)
      WHERE task.id = receipt.id AND task."runId" = ${runId} AND task.state = 'QUEUED'
    `);
    if (accountError) await tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "UNKNOWN", errorCode: accountError } });
    if (costAnomaly) await enforceCostBoundsInTransaction(tx, runId);
  }, { maxWait: 5_000, timeout: 15_000 });
  await replayTasks(changes.filter(change => change.state === "RECEIVED").map(change => ({ ...change.task, rawResponse: change.raw, costMicros: change.cost })), config);
  return changes.filter(change => change.error !== "POLL_TIME_BUDGET").length;
}

async function finalizeRun(runId: string) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"serp-monitor:budget"}))`;
    const run = await tx.serpMonitorRun.findUniqueOrThrow({ where: { id: runId } });
    const counts = await tx.serpMonitorTask.groupBy({ by: ["state"], where: { runId }, _count: true });
    if (counts.some(group => group.state === "UNKNOWN" || group.state === "SUBMITTING")) {
      // An active POST may still be in flight. Only truly unknown or stale
      // reservations block the run; never regress a successful task receipt.
      if (counts.some(group => group.state === "UNKNOWN")) await tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "UNKNOWN" } });
      return run;
    }
    const reported = (await tx.serpMonitorTask.aggregate({ where: { runId }, _sum: { costMicros: true } }))._sum.costMicros;
    const actual = reported ?? run.actualCostMicros;
    if (run.errorCode?.startsWith("COST_")) return tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "UNKNOWN",
      actualCostMicros: Math.max(actual ?? 0, run.actualCostMicros ?? 0), reservedCostMicros: Math.max(run.reservedCostMicros, actual ?? 0, run.actualCostMicros ?? 0) } });
    // An account stop needs an explicit review; finishing free reads cannot
    // silently reopen spending or advance the next scheduled period.
    if (run.errorCode?.startsWith("ACCOUNT_")) return tx.serpMonitorRun.update({ where: { id: runId }, data: { status: "UNKNOWN", actualCostMicros: actual } });
    if (counts.some(group => !TERMINAL_TASKS.includes(group.state))) return tx.serpMonitorRun.update({ where: { id: runId }, data: { actualCostMicros: actual } });
    const complete = counts.every(group => group.state === "COMPLETE"), anyResult = counts.some(group => ["COMPLETE", "INCOMPLETE"].includes(group.state));
    const status = complete ? "COMPLETED" : anyResult ? "PARTIAL" : "FAILED";
    // Replaying a repaired parser may resolve a formerly partial run. Correct
    // its status while preserving the original completion time and cadence.
    if (run.completedAt) return run.status === status && run.actualCostMicros === actual ? run : tx.serpMonitorRun.update({ where: { id: runId }, data: {
      status, actualCostMicros: actual, errorCode: complete ? null : "SOME_TASKS_NOT_VERIFIED" } });
    const completedAt = new Date();
    const finished = await tx.serpMonitorRun.update({ where: { id: runId }, data: { status, actualCostMicros: actual, completedAt,
      errorCode: complete ? null : "SOME_TASKS_NOT_VERIFIED" } });
    if ((run.scope ?? "SCHEDULED") === "SCHEDULED") await tx.serpMonitorConfig.updateMany({ where: { id: SERP_CONFIG_ID }, data: { nextDueAt: periodDue(nextSerpPeriodKey(run.periodKey)) } });
    return finished;
  }, { maxWait: 10_000, timeout: 20_000 });
}
async function expireStaleSubmissions(runId: string) {
  // Persisted POST receipts recover locally in their original batches. This
  // never repeats a paid request, even if the worker stopped mid-association.
  const received = await prisma.serpMonitorTask.findMany({ where: { runId, state: "SUBMITTING", submissionRaw: { not: null } } });
  for (const saved of new Set(received.flatMap(task => task.submissionRaw ? [task.submissionRaw] : []))) {
    const originalBatch = await prisma.serpMonitorTask.findMany({ where: { runId, submissionRaw: saved } });
    await associateSubmissionReceipt(runId, originalBatch, saved);
  }
  const stale = await prisma.serpMonitorTask.findMany({ where: { runId, state: "SUBMITTING", submittedAt: { lt: new Date(Date.now() - 2 * 60_000) } }, select: { id: true } });
  if (stale.length) await markUnknown(runId, stale.map(task => task.id), "SUBMISSION_WORKER_INTERRUPTED");
}
export async function resumeSerpMonitorRun(runId: string, options: { allowSubmit?: boolean; pollLimit?: number; pollDueBefore?: Date; deadline?: number } = {}) {
  if (!hasTime(options.deadline)) return runDto(await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: runId } }));
  await expireStaleSubmissions(runId);
  const run = await prisma.serpMonitorRun.findUnique({ where: { id: runId } });
  if (!run) throw new ImportRequestError("未找到SERP采集账本", 404);
  await repairCachedSampleResults(run);
  const config = run.configJson as unknown as SerpMonitorConfiguration;
  const cached = await prisma.serpMonitorTask.findMany({ where: { runId, state: "RECEIVED", rawResponse: { not: null } }, take: 40 });
  await replayTasks(cached, config);
  await pollResults(runId, config, options.pollLimit ?? 40, options.pollDueBefore ?? new Date(Date.now() - 30_000), options.deadline);
  // Paid continuation follows free collection so a large submission backlog
  // cannot starve already-paid results. Pausing paid gates does not stop GETs.
  if (options.allowSubmit && (run.scope ?? "SCHEDULED") === "SCHEDULED" && isSerpPaidEnvironmentEnabled()) {
    const current = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: runId } });
    if (current.status !== "UNKNOWN") await submitOneBatch(runId, undefined, options.deadline);
  }
  return runDto(await finalizeRun(runId));
}

// This entry is never called by cron or ordinary resume. Its immutable,
// single-use manifest authorizes one country per word and a fixed dollar cap.
export async function resumeApprovedKeywordReviewRun(allowSubmit: boolean, deadline: number) {
  const run = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: APPROVED_KEYWORD_REVIEW_RUN_ID } });
  if (run.scope !== APPROVED_KEYWORD_REVIEW_SCOPE) throw new ImportRequestError("一次性采集账本范围不符", 409);
  await collectApprovedRunResults(run.id, allowSubmit ? 1 : 4, deadline);
  const current = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: run.id } });
  if (allowSubmit && current.status !== "UNKNOWN" && !current.completedAt) {
    assertApprovedKeywordReviewRun(current);
    await submitOneBatch(run.id, undefined, deadline, undefined, undefined, "original");
  }
  return runDto(await finalizeRun(run.id));
}

export async function resumeApprovedOtherKeywordReviewRun(allowSubmit: boolean, deadline: number) {
  const run = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: APPROVED_OTHER_KEYWORD_REVIEW_RUN_ID } });
  if (run.scope !== APPROVED_OTHER_KEYWORD_REVIEW_SCOPE) throw new ImportRequestError("其他国家补采账本范围不符", 409);
  await collectApprovedRunResults(run.id, allowSubmit ? 1 : 4, deadline);
  const current = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: run.id } });
  if (allowSubmit && current.status !== "UNKNOWN" && !current.completedAt) {
    assertApprovedOtherKeywordReviewRun(current);
    await submitOneBatch(run.id, undefined, deadline, undefined, undefined, "other");
  }
  return runDto(await finalizeRun(run.id));
}

/** Consume an explicitly approved exact manifest through the original guarded
 * submit/poll/receipt machinery. No Labs dependency or scheduled switch change. */
export async function resumeGrowthCollectionRun(runId:string,options:{allowSubmit?:boolean;deadline?:number}={}){
  const run=await prisma.serpMonitorRun.findUniqueOrThrow({where:{id:runId}});
  if(run.scope!==growthRunScope()&&run.scope!==GROWTH_SUPPLEMENT_SCOPE&&run.scope!==GROWTH_MOBILE_SCOPE)throw new ImportRequestError("不是本轮增长清单的原采集账本",409);
  await resumeSerpMonitorRun(runId,{deadline:options.deadline,allowSubmit:false});
  let paidRequests=0;const worker:BatchContext={};
  while(options.allowSubmit&&hasTime(options.deadline,75000)){
    const current=await prisma.serpMonitorRun.findUniqueOrThrow({where:{id:runId}});
    if(current.completedAt||current.status==="UNKNOWN")break;
    const submitted=await submitOneBatch(runId,undefined,options.deadline,undefined,worker,undefined,true);
    paidRequests+=submitted;if(!submitted)break;
    // Keep durable provider receipts moving without repeating a paid POST.
    await resumeSerpMonitorRun(runId,{deadline:options.deadline,allowSubmit:false,pollLimit:40});
  }
  if(!options.allowSubmit&&runId===correctedRun&&options.deadline){
    // Only free task_get calls. Never reserve work here or retry a paid POST.
    for(let i=0;i<12&&hasTime(options.deadline,45000);i++){
      const before=await prisma.serpMonitorTask.count({where:{runId,state:"QUEUED"}});
      if(!before)break;
      const next=await resumeSerpMonitorRun(runId,{deadline:options.deadline,allowSubmit:false,pollLimit:40});
      if(next.errorCode?.startsWith("ACCOUNT_")||(next.taskCounts.QUEUED??0)>=before)break;
    }
  }
  return {...await runDto(await finalizeRun(runId)),paidRequests};
}

async function collectApprovedRunResults(runId: string, passes: number, deadline: number) {
  // Bounded free retrieval only. Each wave durably claims up to 40 known IDs;
  // no call enables paid submission, even if the page or worker is interrupted.
  for (let pass = 0; pass < passes && hasTime(deadline, 35_000); pass++) {
    const view = await resumeSerpMonitorRun(runId, { deadline, pollLimit: 40 });
    if (view.completedAt || !(view.taskCounts.QUEUED || view.taskCounts.RECEIVED)) break;
  }
}

export async function mutateSerpMonitor(input: SerpMonitorMutation) {
  if (input.action === "preview") return previewSerpMonitor();
  if (input.action === "configure") return configureDisabled(input);
  if (input.action === "replay") {
    const run = await prisma.serpMonitorRun.findUnique({ where: { id: input.runId } });
    if (!run) throw new ImportRequestError("未找到SERP采集账本", 404);
    if (run.scope === "SAMPLE") {
      await repairCachedSampleResults(run);
      return { action: "replay", run: await runDto(await finalizeRun(input.runId)) };
    }
    const tasks = await prisma.serpMonitorTask.findMany({ where: { runId: input.runId, state: { in: ["RECEIVED", "INCOMPLETE", "COMPLETE"] }, rawResponse: { not: null } },
      orderBy: { updatedAt: "asc" }, take: run.scope === "SAMPLE" ? SERP_SAMPLE_MAX_QUERIES : 100 });
    await replayTasks(tasks, run.configJson as unknown as SerpMonitorConfiguration);
    return { action: "replay", run: await runDto(await finalizeRun(input.runId)) };
  }
  if (input.action === "resume") return { action: "resume", run: await resumeSerpMonitorRun(input.runId) };
  throw new ImportRequestError("旧SCHEDULED start已退役；请审核本期增长清单和费用后沿新manifest执行",410);
}

// Authenticated cycle worker only: this advances the already configured slot,
// preserving the same period key so tomorrow's cron cannot bill it again.
export async function startSerpScheduledPeriod(_periodKey: string, _expectedCohortHash: string, _deadline: number) {
  throw new ImportRequestError("旧SCHEDULED启动入口已退役；本期须使用确切人工已审manifest",410);
}

export async function runSerpMonitorCron(options: { maxDurationMs?: number; allowStart?: boolean; allowSubmit?: boolean; periodKey?: string } = {}) {
  // Count reservation/DB time too, leaving the enclosing 300s route a safety
  // margin. The global external stop still blocks both paid and free traffic.
  const startedAt = Date.now(), deadline = startedAt + Math.min(240_000, Math.max(0, options.maxDurationMs ?? 240_000));
  if (envBool("DISABLE_EXTERNAL_FETCH")) return { status: "DISABLED", reason: "EXTERNAL_FETCH_DISABLED", paidRequests: 0 };
  if (!hasTime(deadline)) return { status: "TIME_BUDGET_EXHAUSTED", paidRequests: 0, continuationRequired: true };
  const row = await prisma.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } });
  const canSpend = options.allowSubmit === true && isSerpPaidEnvironmentEnabled() && isSerpScheduleAuthorized(row);
  // A paused scheduled ledger may still contain paid tasks whose IDs are safe
  // to retrieve. Never include the separately authorized sample in this cron.
  const run = await prisma.serpMonitorRun.findFirst({ where: { scope: "SCHEDULED", status: { in: OPEN_RUNS } }, orderBy: { createdAt: "asc" } });
  if (!run) {
    // Upgrade previously saved captures locally, even while spending is off.
    const legacyIncomplete: Prisma.SerpMonitorTaskWhereInput = {
      state: "INCOMPLETE", errorCode: "ORGANIC_STRUCTURE_INVALID", rawResponse: { not: null },
      normalizedJson: { path: ["normalizationVersion"], equals: 2 },
    };
    const partial = await prisma.serpMonitorRun.findFirst({
      where: { scope: "SCHEDULED", status: "PARTIAL", tasks: { some: legacyIncomplete } }, orderBy: { createdAt: "desc" },
    });
    if (partial) {
      const tasks = await prisma.serpMonitorTask.findMany({ where: { runId: partial.id, ...legacyIncomplete }, take: 40 });
      if (tasks.length) {
        await replayTasks(tasks, partial.configJson as unknown as SerpMonitorConfiguration);
        return { status: "FINISHED", runId: partial.id, paidRequests: 0, freeResultsChecked: 0,
          remainingQueries: 0, continuationRequired: false, run: await runDto(await finalizeRun(partial.id)) };
      }
    }
    // Standing switches are no longer a per-period fee approval. The old
    // scheduled coordinator only drains known paid IDs and cached receipts.
    return { status: canSpend ? "WAITING_FOR_REVIEWED_MANIFEST" : "DISABLED", reason: "REVIEWED_MANIFEST_REQUIRED", paidRequests: 0 };
  }
  let paidRequests = 0, freeResultsChecked = 0;
  const worker: BatchContext = {};
  // Fix the due cutoff for this invocation. A not-ready response is tried once
  // here and cannot monopolize later unpolled tasks or cause a hot retry loop.
  const pollDueBefore = new Date(startedAt - 10 * 60_000);
  while (hasTime(deadline, 35_000)) {
    await expireStaleSubmissions(run.id);
    const current = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: run.id } });
    const config = current.configJson as unknown as SerpMonitorConfiguration;
    const cached = await prisma.serpMonitorTask.findMany({ where: { runId: run.id, state: "RECEIVED", rawResponse: { not: null } }, take: 40 });
    await replayTasks(cached, config);
    const checked = await pollResults(run.id, config, 40, pollDueBefore, deadline);
    freeResultsChecked += checked;
    const latest = await prisma.serpMonitorRun.findUniqueOrThrow({ where: { id: run.id } });
    let submitted = 0;
    const liveConfig = await prisma.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } });
    if (options.allowSubmit === true && latest.status !== "UNKNOWN" && isSerpPaidEnvironmentEnabled() && isSerpScheduleAuthorized(liveConfig) && hasTime(deadline, 75_000)) {
      submitted = await submitOneBatch(run.id, undefined, deadline, undefined, worker);
      if (submitted) paidRequests++;
    }
    if (!checked && !submitted && !cached.length) break;
  }
  const finished = await finalizeRun(run.id), dto = await runDto(finished);
  const remaining = (dto.taskCounts.PLANNED ?? 0) + (dto.taskCounts.SUBMITTING ?? 0) + (dto.taskCounts.QUEUED ?? 0) + (dto.taskCounts.RECEIVED ?? 0) + (dto.taskCounts.UNKNOWN ?? 0);
  const stillEnabled = options.allowSubmit === true && isSerpPaidEnvironmentEnabled() && isSerpScheduleAuthorized(await prisma.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID } }));
  return { status: finished.status === "UNKNOWN" ? "NEEDS_REVIEW" : remaining ? stillEnabled ? "ACTIVE" : "PAUSED" : "FINISHED",
    runId: run.id, paidRequests, freeResultsChecked, remainingQueries: remaining, continuationRequired: remaining > 0, run: dto };
}
