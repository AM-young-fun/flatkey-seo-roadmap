import type { RankingReconciliation } from "./ranking-reconciliation";

// The existing reconciliation has already excluded brand queries, historical
// misses and unresolved languages, and picked one best page per keyword.
export function rankingOverview(report: RankingReconciliation) {
  return {
    complete: report.coverage.discoverySavedComplete,
    ranked: report.ranked.map(({keyword,country,rank,url,checkedAt,source}) =>
      ({keyword,country,rank,url,checkedAt,source})),
  };
}
export type RankingOverview = ReturnType<typeof rankingOverview>;
