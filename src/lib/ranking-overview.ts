import { growthPublicUrl, growthWordKey, type GrowthRankEvidence } from "./growth-workspace";
import { reviewCandidateKeyword } from "./candidate-keyword-review";
import { GROWTH_MOBILE_SCOPE, type GrowthDevice } from "./growth-collection";
import { discoveryMarkets } from "./seo-discovery-scope";
import type { summarizeSavedRankings } from "./saved-ranking-coverage";

export type RankingRow = { keyword: string; country: string; rank: number; url: string; checkedAt: string | null };
export type RankingSnapshot = {
  ranked: RankingRow[];
  collectedAt: string;
  markets: string[];
  basis: "native" | "approved" | "growth" | "index";
  outside: number | null;
  unconfirmed: number | null;
  complete: boolean;
  fullDepth?: number;
  shortMisses?: number;
  brandExcludedAtSource?: boolean;
};

// Candidate curation may disfavor competitors or short terms. Ranking
// reporting excludes only unrelated searches, regardless of brand.
export const eligibleRankingKeyword = (keyword: string) => Boolean(growthWordKey(keyword))
  && reviewCandidateKeyword(keyword).kind !== "UNRELATED";
type Measurement = GrowthRankEvidence & { coveredThroughRank?: number };
export type DepthGap = { keyword: string; country: string; checkedAt: string; covered: number };
const compare = (a: RankingRow, b: RankingRow) => a.rank - b.rank
  || (b.checkedAt ?? "").localeCompare(a.checkedAt ?? "") || a.country.localeCompare(b.country) || a.url.localeCompare(b.url);

// Keep the verbatim query and the actual winning page together. Never borrow
// a position from another source, another period or an unrelated host.
export function bestPositions(rows: RankingRow[]) {
  const best = new Map<string, RankingRow>();
  for (const { keyword, country, rank, url, checkedAt } of rows) {
    if (!eligibleRankingKeyword(keyword) || !country || !Number.isInteger(rank) || rank < 1 || rank > 100 ||
        !growthPublicUrl(url, "flatkey.ai")) continue;
    const key = growthWordKey(keyword), previous = best.get(key);
    const row = { keyword, country, rank, url, checkedAt };
    if (!previous || compare(row, previous) < 0) best.set(key, row);
  }
  return [...best.values()].sort((a, b) => a.rank - b.rank || a.keyword.localeCompare(b.keyword));
}

// Primary and supplemental tasks share one original period. A short result
// without a hit is unknown, even when the provider finished the request.
export function measuredSnapshot(periodKey: string, evidence: Measurement[], now: Date, device: GrowthDevice = "desktop",
  depthGaps?: DepthGap[]): RankingSnapshot | null {
  const checks = new Map<string, Measurement[]>();
  let collectedAt = "";
  for (const row of evidence) {
    if (row.site !== "flatkey.ai" || row.source !== "serp" || row.period?.periodKey !== periodKey ||
        (row.period.scope === GROWTH_MOBILE_SCOPE) !== (device === "mobile") ||
        !eligibleRankingKeyword(row.keyword) || !row.checkedAt || !(Date.parse(row.checkedAt) <= now.getTime())) continue;
    const key = JSON.stringify([row.country, growthWordKey(row.keyword)]);
    const previous = checks.get(key);
    if (!previous || row.checkedAt > previous[0].checkedAt!) checks.set(key, [row]);
    else if (row.checkedAt === previous[0].checkedAt) previous.push(row);
    if (row.checkedAt > collectedAt) collectedAt = row.checkedAt;
  }
  if (!checks.size) return null;
  const groups = [...checks.values()];
  const ranked = bestPositions(groups.flatMap(rows => rows.flatMap(row =>
    row.exact && row.complete && row.captureState === "ranked" && row.url && row.rank !== null
      ? [{ keyword: row.keyword, country: row.country, rank: row.rank, url: row.url, checkedAt: row.checkedAt }] : [])));
  const words = new Set(groups.map(([row]) => growthWordKey(row.keyword)));
  const possibleOutside = new Set(words);
  for (const rows of groups) {
    if (!rows.every(r => r.exact && r.complete && r.captureState === "outside100")) {
      possibleOutside.delete(growthWordKey(rows[0].keyword));
    }
  }
  const outside = possibleOutside.size;
  const full = new Set<string>();
  const misses = new Map<string, DepthGap>();
  const hits = new Set(ranked.map(row => growthWordKey(row.keyword)));
  for (const [row] of groups) {
    const key = growthWordKey(row.keyword);
    if (!row.exact || row.coveredThroughRank === undefined) continue;
    if (row.coveredThroughRank === 100) full.add(key);
    else if (row.captureState === "incomplete" && !hits.has(key) && row.checkedAt &&
      row.coveredThroughRank >= 0 && row.coveredThroughRank < 100 && Number.isInteger(row.coveredThroughRank)) {
      misses.set(key, { keyword: row.keyword, country: row.country, checkedAt: row.checkedAt, covered: row.coveredThroughRank });
    }
  }
  if (depthGaps) depthGaps.push(...misses.values());
  return { ranked, collectedAt, basis: "growth", markets: [...new Set(groups.map(([r]) => r.country))].sort(),
    outside, unconfirmed: words.size - ranked.length - outside, fullDepth: full.size, shortMisses: misses.size, complete: full.size === words.size };
}

export function indexSnapshot(discovery: ReturnType<typeof summarizeSavedRankings>): RankingSnapshot | null {
  const markets = discovery.countries.filter(c => c.rawDistinctKeywords !== null);
  const collectedAt = markets.flatMap(c => c.collectedAt ? [c.collectedAt] : []).sort().at(-1);
  if (!collectedAt) return null;
  const ranked = bestPositions([...discovery.items, ...(discovery.excludedOwnBrandItems ?? [])].flatMap(item => item.observations.flatMap(row =>
    row.hostScope === "public_website" ? [{ keyword: row.rawKeyword, country: row.country, rank: row.rank,
      url: row.url, checkedAt: row.sourceSerpUpdatedAt }] : [])));
  return { ranked, collectedAt, basis: "index", markets: markets.map(c => c.country),
    outside: null, unconfirmed: null, complete: discovery.complete || discoveryMarkets.every(([code]) =>
      markets.some(c => c.country === code && c.complete)) };
}
