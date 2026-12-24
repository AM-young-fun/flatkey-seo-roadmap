import "server-only";
import { prisma } from "@/lib/prisma";
import { approvedSnapshot, archivedSnapshot, priorPeriods, type RankingTimeline } from "@/lib/ranking-history";
import { indexSnapshot, measuredSnapshot, type RankingSnapshot } from "@/lib/ranking-overview";
import { coverageSelection, summarizeSavedRankings } from "@/lib/saved-ranking-coverage";
import { serpPeriod } from "@/lib/serp-periods";
import { serpCheckTrendFrames } from "@/lib/ranking-trends";
import { REGION_CODES } from "@/lib/seo";
import { loadSerpTasks, loadSerpTrendCohorts } from "./serp-results";
import { projectSavedMarkets } from "./display-trends";
import { loadNovemberSecondKeywordCapture, NOVEMBER_SECOND_CAPTURE_PERIOD } from "./approved-weekly-keyword-capture";
import { overviewSerpEvidence } from "./growth-workspace";

// Only the two closed four-market runs use the legacy language projection.
// Their saved capture dates can precede the nominal period start.
const fixedKey = NOVEMBER_SECOND_CAPTURE_PERIOD.key;
async function readArchive() {
  const start = "2026-10-18", end = "2026-11-16";
  const [cohorts, tasks] = await Promise.all([
    loadSerpTrendCohorts("all", start, end),
    loadSerpTasks("all", undefined, "desktop", start, end),
  ]);
  const projection = projectSavedMarkets(REGION_CODES.map(region => ({
    region,
    frames: serpCheckTrendFrames([], tasks.filter(t => t.runScope === "SCHEDULED" && t.region === region),
      start, end, { site: "flatkey.ai", cohorts: cohorts.filter(c => c.runScope === "SCHEDULED" && (!c.regions || c.regions.includes(region))) }),
  })));
  return new Map(projection.periods.map(p => [p.periodKey, archivedSnapshot(p)]));
}

// Retain just the compact, immutable historical projection in a warm process.
// Neither a failed read nor a partial archive should become a cached result.
let archive: ReturnType<typeof readArchive> | undefined;
function archivedPeriods() {
  return archive ??= readArchive().then(result => {
    if (!result.get("2026-10-20") || !result.get("2026-11-03")) archive = undefined;
    return result;
  }, error => { archive = undefined; throw error; });
}

async function indexPeriods(keys: string[], now: Date) {
  const selections = keys.map(periodKey => coverageSelection(new URLSearchParams({ periodKey })));
  const runs = await prisma.dataForSeoRun.findMany({
    where: { siteDomain: "flatkey.ai", requestId: { in: selections.flatMap(s => s.runIds) } },
    select: { requestId: true, siteDomain: true, status: true, normalized: true, collectedAt: true, completedAt: true },
  });
  return new Map(selections.map(s => [s.periodKey, indexSnapshot(summarizeSavedRankings(s, runs, now))]));
}

// The period comes from the SERP calendar, never the newest Labs download.
// Missing periods stay empty. Each source has its own table, totals and dates.
export async function loadRankingTimeline(): Promise<RankingTimeline> {
  const now = new Date(), latest = serpPeriod(now).key;
  const keys = [...priorPeriods(latest), latest];
  const [growth, history, approved, index] = await Promise.all([
    overviewSerpEvidence(keys.filter(k => k > fixedKey)),
    keys[0] < fixedKey ? archivedPeriods().catch(() => null) : new Map<string, RankingSnapshot>(),
    keys.includes(fixedKey) ? loadNovemberSecondKeywordCapture(now).then(approvedSnapshot).catch(() => null) : null,
    indexPeriods(keys, now).catch(() => null),
  ]);
  return {
    periods: keys.map(periodKey => ({
      periodKey,
      serp: periodKey < fixedKey ? history?.get(periodKey) ?? null
        : periodKey === fixedKey ? approved : measuredSnapshot(periodKey, growth, now),
      database: index?.get(periodKey) ?? null,
    })),
    historyUnavailable: history === null || (keys.includes(fixedKey) && !approved),
    indexUnavailable: index === null,
  };
}
