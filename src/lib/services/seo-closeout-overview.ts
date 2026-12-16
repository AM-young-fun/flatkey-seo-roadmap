import "server-only";
import { prisma } from "../prisma";
import { marketKeywordPlan } from "../overview-market-keyword-plan";
import { isSeoKeywordLanguage } from "../seo-keyword-scope";
import type { GrowthWorkspace } from "../growth-types";
import type { GrowthRankEvidence } from "../growth-workspace";
import { keywordPageRankKey, resolveKeywordPageRank, type KeywordPageMetric } from "../keyword-page-ranking";
import { seoToday, workWeekDateRange } from "../seo-date-range";
import { isSeoExtraCapacity } from "../seo-extra-capacity";
import { coreKeywordArchiveKind, coreKeywordArchiveSchema } from "../seo-core-keyword-evidence";
import { CLOSEOUT_CORE_BASELINE, closeoutBusinessWeeks, closeoutCoreGoals, closeoutCoreKey, closeoutCoreKeywords, closeoutMarketTargets } from "../seo-quarter-targets";
import { isExecutableWorkflowPlan, type WorkflowPlan, type WorkflowTask } from "../seo-workflow";
import { loadGrowthDashboardHistory } from "./growth-workspace";
import { loadKeywordPageEvidence } from "./keyword-page-ranking";

type QueryMetric = KeywordPageMetric;
type AlternatePage = { url: string; clicks: number; impressions: number; position: number | null };
type RepoData = Awaited<ReturnType<typeof loadGrowthDashboardHistory>>;

const coreKeys = new Set<string>(closeoutCoreKeywords.map(word => closeoutCoreKey(word.country, word.language, word.keyword)));

const publicPlanKeywords = marketKeywordPlan.filter(row => isSeoKeywordLanguage(row.language)).flatMap(({ country, language, keywords }) =>
  keywords.filter(word => word.destination.startsWith("/")).map(word => ({
    keyword: word.keyword, country, language, path: word.destination,
  })));
const metricKey = (country: string, keyword: string, path: string) => JSON.stringify([keyword, country, path]);
type BoundKeyword = { keyword: string; country: string; language: string; path: string };
const boundPage = (word: BoundKeyword) => ({ ...word, site: "flatkey.ai", url: "https://flatkey.ai" + word.path });
// Reuse reviewed Spanish keyword/page pairs. Do not add them to the frozen quarter or paid query lists.
export function overviewMarketBindings(spanish: { keyword: string; url: string }[] | null) {
  const words = new Map(publicPlanKeywords.map(word => [keywordPageRankKey(boundPage(word)), word]));
  let skipped = false;
  for (const { keyword, url } of spanish ?? []) {
    if (!keyword.trim() || !URL.canParse(url)) { skipped = true; continue; }
    const page = new URL(url);
    if (page.origin !== "https://flatkey.ai" || page.username || page.password || page.hash || !page.pathname.startsWith("/es/")) {
      skipped = true;
      continue;
    }
    const word = { country: "ES", language: "es-ES", keyword, path: page.pathname + page.search };
    const id = keywordPageRankKey(boundPage(word));
    if (!words.has(id)) words.set(id, word);
  }
  const marketKeywordNote = spanish === null ? "西语核心词绑定读取失败，当前数据不完整。"
    : skipped ? "部分西语原词或绑定页待核实。" : !spanish.length ? "暂无已确认的西语核心词绑定。" : undefined;
  return { marketWords: [...words.values()], marketKeywordNote };
}

export async function loadCloseoutOverview(localPreview: boolean, now = new Date()) {
  const baselines = new Map<string, QueryMetric>();
  const metrics = new Map<string, QueryMetric>();
  const otherPages = new Map<string, AlternatePage[]>();
  const spanish = await import("./backlinks").then(service => service.readSpanishKeywordBindings(localPreview)).catch(() => null);
  const bindings = overviewMarketBindings(spanish);
  const trackedKeywords = [...closeoutCoreKeywords, ...bindings.marketWords].map(boundPage);
  if (localPreview) return { ...bindings, plans: [], tasks: [], publications: [], metrics, baselines, otherPages, queryCheckedThrough: null, savedRanks: [] as GrowthRankEvidence[] };
  const [history, planRows, evidence, baselineReceipt] = await Promise.all([
    loadGrowthDashboardHistory(),
    prisma.seoWorkflowRecord.findMany({ where: { kind: "plan", status: { in: ["scheduled", "reviewed"] } }, select: { payload: true } }),
    loadKeywordPageEvidence(trackedKeywords, false, now),
    prisma.seoAnalyticsDay.findUnique({ where: { kind_date: { kind: coreKeywordArchiveKind, date: CLOSEOUT_CORE_BASELINE.end } }, select: { payload: true } }),
  ]);
  if (evidence.coreArchive) for (const row of evidence.coreArchive.rows) {
    const pages = row.otherPages?.filter(page => !page.url.includes("#"));
    if (pages?.length) otherPages.set(`${row.country}:${row.keyword}`, pages);
  }
  const baseline = coreKeywordArchiveSchema.safeParse(baselineReceipt?.payload);
  if (baseline.success) for (const row of baseline.data.rows) {
    if (row.impressions === null || row.clicks === null) continue;
    baselines.set(metricKey(row.country, row.keyword, new URL(row.url).pathname), { start: baseline.data.start,
      end: baseline.data.end, impressions: row.impressions, clicks: row.clicks, position: row.position,
      ctr: row.impressions ? 100 * row.clicks / row.impressions : null });
  }
  for (const word of trackedKeywords) {
    const row = evidence.metrics.get(keywordPageRankKey(word));
    if (row) metrics.set(metricKey(word.country, word.keyword, word.path), row);
  }
  return { ...bindings, ...history, plans: planRows.map(row => row.payload as unknown as WorkflowPlan), metrics, baselines,
    otherPages, queryCheckedThrough: evidence.coreArchive?.end ?? null, savedRanks: evidence.serp, rankPartial: evidence.partial };
}

function keywordRead(word: BoundKeyword, metrics: ReadonlyMap<string, QueryMetric>, savedRanks?: readonly GrowthRankEvidence[]) {
  const binding = boundPage(word);
  const metric = metrics.get(metricKey(word.country, word.keyword, word.path));
  const ranking = resolveKeywordPageRank(binding, savedRanks ?? [], metric);
  return { keyword: word.keyword, country: word.country, language: word.language, url: binding.url,
    rank: ranking?.source === "serp" ? ranking.position : null,
    rankObservedAt: ranking?.source === "serp" ? ranking.checkedAt : null, metrics: metric ?? null, ranking };
}

export function closeoutMarketKeywordRead(_data: GrowthWorkspace, metrics: ReadonlyMap<string, QueryMetric>,
  savedRanks?: readonly GrowthRankEvidence[], words: readonly BoundKeyword[] = publicPlanKeywords) {
  return words.filter(word => isSeoKeywordLanguage(word.language)).map(word => keywordRead(word, metrics, savedRanks));
}

export function closeoutCoreRead(_data: GrowthWorkspace, metrics: ReadonlyMap<string, QueryMetric>, baselines: ReadonlyMap<string, QueryMetric>, otherPages: ReadonlyMap<string, AlternatePage[]>, queryCheckedThrough: string | null, savedRanks?: readonly GrowthRankEvidence[]) {
  return closeoutCoreKeywords.map(word => {
    const baseline = baselines.get(metricKey(word.country, word.keyword, word.path)) ?? ("baseline" in word ? word.baseline : null);
    return { ...keywordRead(word, metrics, savedRanks), rankTarget: word.rankTarget, baseline, goal: closeoutCoreGoals(word, baseline),
      otherPages: otherPages.get(word.country + ":" + word.keyword) ?? [], queryCheckedThrough };
  });
}

function verified(task: RepoData["tasks"][number], publications: RepoData["publications"]) {
  return publications.some(row => row.taskId === task.id && row.status === "verified" && row.siteDomain === task.siteDomain
    && row.language === task.language && row.country === task.country && row.contentVersion === task.contentVersion
    && row.pageUrl === task.pageUrl);
}

export function ordinaryKeywordCoverage(plans: WorkflowPlan[], tasks: RepoData["tasks"], publications: RepoData["publications"], now: Date) {
  const today = seoToday(now), weekEnd = workWeekDateRange(today).end;
  const weeks = closeoutBusinessWeeks(), quarterStart = weeks[0].start, quarterEnd = weeks.at(-1)!.end;
  const through = weekEnd < quarterEnd ? weekEnd : quarterEnd;
  const planOwners = new Set(plans.filter(plan => isExecutableWorkflowPlan(plan.status)).flatMap(plan => plan.taskIds));
  const cohort = tasks.filter(task => planOwners.has(task.id) && ["blog", "landing", "cluster"].includes(task.kind)
    && task.workClass !== "content_refresh" && !isSeoExtraCapacity((task as WorkflowTask).capacityClass) && task.keyword
    && (task.siteDomain !== "flatkey.ai" || !coreKeys.has(closeoutCoreKey(task.country, task.language, task.keyword)))
    && seoToday(new Date(task.dueAt)) >= quarterStart && seoToday(new Date(task.dueAt)) <= through);
  const keys = new Map<string, boolean>();
  for (const task of cohort) {
    const key = [task.siteDomain, task.country, closeoutCoreKey(task.country, task.language, task.keyword!)].join("|");
    keys.set(key, Boolean(keys.get(key) || verified(task, publications)));
  }
  const groups = new Map<string, { site: string; country: string; due: number; covered: number }>();
  for (const [key, covered] of keys) {
    const [site, country] = key.split("|");
    const group = groups.get(`${site}:${country}`) ?? { site, country, due: 0, covered: 0 };
    group.due++;
    group.covered += Number(covered);
    groups.set(`${site}:${country}`, group);
  }
  const flatkeyCapacity = weeks.reduce((total, week) => total + week.flatkeyBlogs + week.flatkeyLandings, 0);
  const committed = tasks.filter(task => planOwners.has(task.id) && task.siteDomain === "flatkey.ai" && ["blog", "landing"].includes(task.kind)
    && task.workClass !== "content_refresh" && !isSeoExtraCapacity((task as WorkflowTask).capacityClass) && seoToday(new Date(task.dueAt)) >= quarterStart && seoToday(new Date(task.dueAt)) <= quarterEnd);
  const markets = closeoutMarketTargets(flatkeyCapacity).map(market => {
    const assigned = committed.filter(task => task.country === market.country && task.language === market.language).length;
    return { ...market, assigned, open: Math.max(0, market.target - assigned) };
  });
  return { through, due: keys.size, covered: [...keys.values()].filter(Boolean).length, groups: [...groups.values()], markets,
    totalCapacity: weeks.reduce((total, week) => total + week.newKeywords, 0) };
}
