import type { ApprovedWeeklyKeywordCapture } from "./approved-weekly-keyword-capture";
import type { HistoricalLanguagePeriodAudit } from "./ranking-language-history";
import { publicRankingRows, bestPositions, eligibleRankingKeyword, type RankingSnapshot } from "./ranking-overview";
import { shiftDay } from "./seo-date-range";

export type RankingPeriod = {
  periodKey: string;
  serp: RankingSnapshot | null;
  mobile: RankingSnapshot | null;
  database: RankingSnapshot | null;
};
export type RankingTimeline = {
  periods: RankingPeriod[];
  historyUnavailable: boolean;
  indexUnavailable: boolean;
};

export function priorPeriods(latest: string) {
  const keys: string[] = [];
  for (let date = shiftDay(latest, -14); date >= "2026-11-03" && keys.length < 11; date = shiftDay(date, -14))
    keys.unshift(date);
  return keys;
}

export function archivedSnapshot(period: HistoricalLanguagePeriodAudit): RankingSnapshot | null {
  const collectedAt = period.words.flatMap(w => w.observations.flatMap(r => r.checkedAt ? [r.checkedAt] : [])).sort().at(-1);
  if (!collectedAt) return null;
  const placements = period.words.flatMap(({ disposition, selected: row }) =>
    disposition === "ranked" && row?.site === "flatkey.ai" && row.checkedAt && row.rank !== null && row.url
      ? [{ keyword: row.keyword, country: row.country, rank: row.rank, url: row.url, checkedAt: row.checkedAt }] : []);
  const ranked = bestPositions(placements);
  const excluded = period.words.filter(w => w.disposition !== "owned_brand" && w.keyword && !eligibleRankingKeyword(w.keyword)).length;
  const outside = period.words.filter(w => w.disposition === "outside100" && (!w.keyword || eligibleRankingKeyword(w.keyword))).length;
  return { ranked, placements: publicRankingRows(placements), collectedAt, basis: "native", markets: [...new Set(period.rawRuns.map(r => r.country))].sort(),
    outside, unconfirmed: period.uniqueWords - period.excludedBrandWords - excluded - ranked.length - outside, complete: true };
}

export function approvedSnapshot(capture: ApprovedWeeklyKeywordCapture | null): RankingSnapshot | null {
  if (!capture?.complete) return null;
  const ranked = bestPositions(capture.pages);
  return { ranked, placements: publicRankingRows(capture.pages), collectedAt: capture.latestCheckedAt, basis: "approved", markets: capture.countries.map(c => c.country).sort(),
    outside: capture.verifiedOutsideTop100, unconfirmed: capture.unresolvedKeywords, complete: true };
}
