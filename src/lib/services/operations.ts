import { prisma } from "@/lib/prisma";
import { envBool } from "@/lib/env";
import { SERP_CONFIG_ID } from "@/lib/dataforseo-serp";
import { operationStateLabels, plannedRankingTime, schedulerState, configuredAutomationPlans, schedulerCadence, automationConfigurationVerifiedAt, deployedSeoSchedulerConfigured, type OperationsStatus } from "@/lib/operations";
import { keywordCyclePlan } from "@/lib/keyword-cycle";
import { SERP_COLLECTION_SITE } from "@/lib/serp-targets";
import { serpPeriod, SERP_SCHEDULE_LOCAL_TIME } from "@/lib/serp-periods";
import { workflowRunSchema } from "@/lib/seo-workflow";
import { automationSchedulePage, type ScheduleReceipt } from "@/lib/seo-automation-schedule";

const iso = (value: Date | null) => value?.toISOString() ?? null;
const state = (value: string) => operationStateLabels[value] ?? "状态异常";

async function loadCollectionConfiguration() {
  const [config, connection] = await Promise.all([
    prisma.serpMonitorConfig.findUnique({ where: { id: SERP_CONFIG_ID }, select: { paidEnabled: true, authorizationVersion: true, nextDueAt: true, maxRunCostMicros: true, maxMonthCostMicros: true } }),
    prisma.dataForSeoConnection.findUnique({ where: { siteDomain: "flatkey.ai" }, select: { scheduleEnabled: true } }),
  ]);
  const stopped = envBool("DISABLE_EXTERNAL_FETCH");
  const enabled = !stopped && config?.paidEnabled === true && config.authorizationVersion === 1 && connection?.scheduleEnabled === true;
  return { config, stopped, enabled };
}

function rankingSchedulePlan(enabled: boolean, nextAt: string | null, currentExecution?: string): OperationsStatus["plans"][number] {
  return {
    id: "rankings", name: "DataForSEO 已审正式目标排名复核", location: "项目服务器 · Vercel", cadence: `隔周周四 ${SERP_SCHEDULE_LOCAL_TIME}`,
    state: enabled ? "自动执行已启用" : "自动付费未启用", nextAt, currentExecution,
    note: "隔周仅消费本期确切清单、市场语言和费用获批的正式已建页目标；先复用既存结果。域名发现独立报价，不构成实测前置。",
  };
}

const stageNames: Record<string, string> = {
  SERVER_COLLECTION: "数据采集", WEEKLY_GROWTH_REVIEW: "周四增长复盘",
  GSC_URL_INSPECTION: "GSC 收录巡检", TECHNICAL_QA: "技术验收",
};

/** Only expose validated run metadata. A workflow stage does not identify its trigger. */
async function recentWorkflowReceipts(now: Date) {
  const rows = await prisma.seoWorkflowRecord.findMany({
    where: { kind: "run" }, orderBy: { updatedAt: "desc" }, take: 12, select: { payload: true },
  });
  const receipts: ScheduleReceipt[] = [];
  for (const { payload } of rows) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
    const { version: _version, updatedAt: _updatedAt, recordedAt: _recordedAt, ...run } = payload;
    void _version; void _updatedAt; void _recordedAt;
    const parsed = workflowRunSchema.safeParse(run);
    if (!parsed.success) continue;
    const { stage, status, startedAt, completedAt } = parsed.data;
    if (Date.parse(startedAt) > now.getTime() || (completedAt && (Date.parse(completedAt) < Date.parse(startedAt)
      || Date.parse(completedAt) > now.getTime() || status === "running"))) continue;
    const name = stageNames[stage] ?? (stage.startsWith("TASK_") ? "内容任务" : "工作流 · " + stage);
    receipts.push({ name, outcome: status, startedAt, completedAt });
  }
  return { receipts, rejected: rows.length - receipts.length };
}

async function recentServerChecks(now: Date) {
  const checks = await prisma.schedulerCheck.findMany({
    orderBy: { startedAt: "desc" }, take: 3, select: { startedAt: true, completedAt: true, status: true },
  });
  return checks.map(({ status, startedAt, completedAt }): ScheduleReceipt => {
    const valid = startedAt <= now && (!completedAt || (completedAt >= startedAt && completedAt <= now));
    const outcome = !valid ? "unverified" : status === "FAILED" ? "failed" : status === "NEEDS_REVIEW" ? "blocked"
      : status === "PARTIAL" ? "partial" : status === "RUNNING" && !completedAt ? "running"
      : status === "COMPLETED" && completedAt ? "completed" : "unverified";
    return { name: "服务器调度检查", outcome, startedAt: startedAt.toISOString(), completedAt: iso(completedAt) };
  });
}

export async function loadAutomationSchedulePage(page: number, now = new Date()) {
  const [{ config, stopped, enabled }, [workflow, checks]] = await Promise.all([
    loadCollectionConfiguration(), Promise.allSettled([recentWorkflowReceipts(now), recentServerChecks(now)]),
  ]);
  const notes: string[] = [];
  if (workflow.status === "rejected") notes.push("工作流回执暂时无法读取。");
  else if (workflow.value.rejected) notes.push("部分工作流回执未通过校验，已保留其他可核实记录。");
  if (checks.status === "rejected") notes.push("服务器检查回执暂时无法读取。");
  const receipts = [
    ...(workflow.status === "fulfilled" ? workflow.value.receipts : []),
    ...(checks.status === "fulfilled" ? checks.value : []),
  ].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)).slice(0, 8);
  const next = plannedRankingTime(now, config?.nextDueAt ?? null);
  return automationSchedulePage({
    checkedAt: now.toISOString(), automationConfigurationVerifiedAt,
    serverConfigurationKnown: true,
    executionEvidence: workflow.status === "rejected" && checks.status === "rejected" ? "unavailable" : notes.length ? "partial" : "available",
    evidenceNote: notes.join("") || undefined, receipts,
    controls: { enabled, emergencyStopped: stopped },
    scheduler: { configured: deployedSeoSchedulerConfigured(process.env.CRON_SECRET), cadence: schedulerCadence },
    plans: [rankingSchedulePlan(enabled, next), ...configuredAutomationPlans(now)],
  }, page);
}

export async function loadOperationsStatus(now = new Date()): Promise<OperationsStatus> {
  // Metadata only. Opening this view never calls a provider or starts a job.
  const [{ config, stopped, enabled }, checks, rankings, discoveries, reports, collectors, workflowRuns] = await Promise.all([
    loadCollectionConfiguration(),
    prisma.schedulerCheck.findMany({ orderBy: { startedAt: "desc" }, take: 4 }),
    prisma.serpMonitorRun.findMany({ where: { scope: { in: ["SCHEDULED", "SAMPLE"] } }, orderBy: { createdAt: "desc" }, take: 4, select: { id: true, scope: true, periodKey: true, periodLabel: true, status: true, queryCount: true, startedAt: true, completedAt: true } }),
    prisma.dataForSeoRun.findMany({ where: { siteDomain: SERP_COLLECTION_SITE, requestId: { startsWith: "discovery-" } }, orderBy: { createdAt: "desc" }, take: 4, select: { requestId: true, siteDomain: true, status: true, createdAt: true, completedAt: true } }),
    prisma.weeklyTraffic.findMany({ orderBy: { importedAt: "desc" }, take: 3, select: { id: true, siteDomain: true, periodStart: true, periodEnd: true, collectedAt: true, importedAt: true } }),
    prisma.collectorRun.findMany({orderBy:{updatedAt:"desc"},take:6,select:{id:true,kind:true,periodStart:true,status:true,startedAt:true,completedAt:true,detail:true,checkedItems:true}}),
    prisma.seoWorkflowRecord.findMany({where:{kind:"run"},orderBy:{updatedAt:"desc"},take:50,select:{payload:true}}),
  ]);
  const collectionRuns = workflowRuns.flatMap(row => {
    if (!row.payload || typeof row.payload !== "object" || Array.isArray(row.payload)) return [];
    const { version: _version, updatedAt: _updatedAt, recordedAt: _recordedAt, ...record } = row.payload;
    void _version; void _updatedAt; void _recordedAt;
    const parsed = workflowRunSchema.safeParse(record);
    return parsed.success && parsed.data.stage === "SERVER_COLLECTION" ? [parsed.data] : [];
  });
  const latestLocalCollection = collectionRuns.find(run => run.owner === "Codex · 本机");
  const last = checks[0] ?? null;
  const cycle = keywordCyclePlan(now, config?.nextDueAt ? serpPeriod(config.nextDueAt).key : undefined);
  const currentDiscoveries = discoveries.filter(row => cycle.jobs.some(job => job.requestId === row.requestId));
  const currentRanking = rankings.find(row => row.scope === "SCHEDULED" && row.periodKey === cycle.period.key);
  const started = currentDiscoveries.length > 0 || Boolean(currentRanking);
  const nextAt = plannedRankingTime(now, config?.nextDueAt ?? null, started ? [cycle.period.key] : []);
  const completedMarkets = currentDiscoveries.filter(row => row.status === "COMPLETED").length;
  const currentExecution = !started ? undefined : `${cycle.period.label} · ${currentRanking ? `实际排名${state(currentRanking.status)}` : `新词发现 ${completedMarkets}/${cycle.jobs.length} 国已完成，实际排名待开始`}`;
  const records: OperationsStatus["records"] = [
    ...collectionRuns.map(row => ({ id: row.id, name: row.owner === "Codex · 本机" ? "Codex · 五站本机采集" : "GitHub Actions · 五站采集", state: state(row.status.toUpperCase()), startedAt: row.startedAt, completedAt: row.completedAt, detail: row.evidence[0]?.label ?? row.failureReason ?? "见工作流回执" })),
    ...collectors.map(row=>({id:row.id,name:`Codex · ${{SHEETS:"三表同步",GA4:"周报采集与总结",AHREFS:"Ahrefs数据"}[row.kind]??"采集"}`,state:state(row.status),startedAt:row.startedAt.toISOString(),completedAt:iso(row.completedAt),detail:row.detail??`${row.periodStart} · 核对 ${row.checkedItems} 项`})),
    ...checks.map(row => ({ id: `check:${row.id}`, name: "线上调度检查", state: state(row.status), startedAt: row.startedAt.toISOString(), completedAt: iso(row.completedAt), detail: `新词：${state(row.discoveryStatus ?? "UNAVAILABLE")} · 排名：${state(row.serpStatus ?? "UNAVAILABLE")} · 付费提交 ${row.paidRequests} 批` })),
    ...rankings.map(row => ({ id: `serp:${row.id}`, name: `实际排名 · ${row.scope === "SAMPLE" && row.periodKey === "2026-10-2" ? "2026年10月第1期" : row.periodLabel}`, state: state(row.status), startedAt: row.startedAt.toISOString(), completedAt: iso(row.completedAt), detail: `${row.queryCount.toLocaleString()} 次国家关键词查询` })),
    ...discoveries.map(row => ({ id: `labs:${row.requestId}`, name: `新词发现 · ${row.siteDomain}`, state: state(row.status), startedAt: row.createdAt.toISOString(), completedAt: iso(row.completedAt), detail: row.requestId.match(/-(US|JP|ES|BR)$/)?.[1] ?? "四国市场", ...(row.status === "IMPORT_FAILED" ? {failedDiscoveryId:row.requestId} : {}) })),
    ...reports.map(row => ({ id: `report:${row.id}`, name: `流量周期快照 · ${row.siteDomain}`, state: "已保存", startedAt: row.importedAt.toISOString(), completedAt: row.importedAt.toISOString(), detail: `${row.periodStart.toISOString().slice(0, 10)} 至 ${row.periodEnd.toISOString().slice(0, 10)} · 外部采集器导入` })),
  ].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 10);
  return {
    checkedAt: now.toISOString(),
    automationConfigurationVerifiedAt, executionEvidence: "available",
    controls: { enabled, emergencyStopped: stopped, maxRunCostMicros: config?.maxRunCostMicros ?? 0, maxMonthCostMicros: config?.maxMonthCostMicros ?? 0, discoveryMaxCostMicros: cycle.maxDiscoveryCostMicros },
    scheduler: { configured: deployedSeoSchedulerConfigured(process.env.CRON_SECRET), cadence: schedulerCadence, state: schedulerState(last, now), lastStartedAt: iso(last?.startedAt ?? null), lastCompletedAt: iso(last?.completedAt ?? null) },
    plans: [
      rankingSchedulePlan(enabled, nextAt, currentExecution),
      ...configuredAutomationPlans(now).map(plan => plan.id === "seo-16-00-ga4-search-console" && latestLocalCollection ? {
        ...plan,
        currentExecution: `${state(latestLocalCollection.status.toUpperCase())} · ${latestLocalCollection.completedItems}/${latestLocalCollection.checkedItems} 条应有数据已核对`,
      } : plan),
    ], records,
  };
}
