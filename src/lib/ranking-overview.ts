import { growthPublicUrl, growthWordKey, type GrowthRankEvidence } from "./growth-workspace";
import { reviewCandidateKeyword } from "./candidate-keyword-review";
import { GROWTH_COLLECTION_SCOPE, GROWTH_MOBILE_SCOPE, GROWTH_SUPPLEMENT_SCOPE, type GrowthDevice } from "./growth-collection";
import { isOwnedBrandKeyword } from "./keyword-market-policy";
import { nextSerpPeriodKey } from "./serp-periods";
import { discoveryMarkets } from "./seo-discovery-scope";
import type { summarizeSavedRankings } from "./saved-ranking-coverage";

export type RankingRow = { keyword: string; country: string; rank: number; url: string; checkedAt: string | null; superseded?: true };
type PairedCounts = Partial<Record<number, { size: number; previous: number; current: number }>>;
type RankingPairs = Record<"all" | "brand" | "other", PairedCounts>;
export type RankingSnapshot = {
  ranked: RankingRow[];
  placements?: RankingRow[];
  collectedAt: string;
  markets: string[];
  basis: "native" | "approved" | "growth" | "index";
  outside: number | null;
  unconfirmed: number | null;
  complete: boolean;
  fullDepth?: number;
  shortMisses?: number;
  brandExcludedAtSource?: boolean;
  paired?: RankingPairs;
  movement?: { retained: number; added: number; lost: number; unknown: number; unchecked: number };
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
export function publicRankingRows(rows: RankingRow[]) {
  return rows.filter(row=>eligibleRankingKeyword(row.keyword) && !!row.country && Number.isInteger(row.rank) &&
    row.rank >= 1 && row.rank <= 100 && growthPublicUrl(row.url, "flatkey.ai"));
}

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
function latestChecks(periodKey: string, evidence: Measurement[], now: Date, device: GrowthDevice) {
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
  return { groups: [...checks.values()], collectedAt };
}

function summarizeChecks({ groups, collectedAt }: ReturnType<typeof latestChecks>, depthGaps?: DepthGap[]): RankingSnapshot | null {
  if (!groups.length) return null;
  const placements = groups.flatMap(rows => rows.flatMap(row =>
    row.exact && row.complete && row.captureState === "ranked" && row.url && row.rank !== null
      ? [{ keyword: row.keyword, country: row.country, rank: row.rank, url: row.url, checkedAt: row.checkedAt }] : []));
  const ranked = bestPositions(placements);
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
  return { ranked, placements: publicRankingRows(placements), collectedAt, basis: "growth", markets: [...new Set(groups.map(([r]) => r.country))].sort(),
    outside, unconfirmed: words.size - ranked.length - outside, fullDepth: full.size, shortMisses: misses.size, complete: full.size === words.size };
}

export function measuredSnapshot(periodKey: string, evidence: Measurement[], now: Date, device: GrowthDevice = "desktop",
  depthGaps?: DepthGap[]): RankingSnapshot | null {
  return summarizeChecks(latestChecks(periodKey, evidence, now, device), depthGaps);
}

type Observation = Pick<Measurement, "country" | "language" | "rank"> & { depth: number };
type Observations = Map<string, Observation | null>;

// Only pair unambiguous markets. Several winning URLs from one task are
// legitimate and use the same best organic position as the main snapshot.
function observations(groups: Measurement[][], ranked: RankingRow[]): Observations {
  const positions = new Map(ranked.map(row => [growthWordKey(row.keyword), row.rank]));
  const result: Observations = new Map();
  for (const rows of groups) {
    const [first] = rows;
    const { country, language, captureState, complete, coveredThroughRank: depth } = first;
    const key = growthWordKey(first.keyword);
    const multipleMarkets = result.has(key);
    result.set(key, null);
    if (multipleMarkets || !country || !rows.every(row => row.exact && row.language === language && row.evidenceId === first.evidenceId &&
      row.captureState === captureState && row.complete === complete && row.period &&
      [GROWTH_COLLECTION_SCOPE, GROWTH_SUPPLEMENT_SCOPE, GROWTH_MOBILE_SCOPE].includes(row.period.scope))) continue;
    const rank = positions.get(key);
    if (captureState === "ranked" && complete && rank !== undefined) {
      result.set(key, { country, language, rank, depth: 100 });
    } else if (rows.every(row => row.rank === null && row.url === null && row.coveredThroughRank === depth)) {
      if (captureState === "outside100" && complete && (depth === undefined || depth === 100))
        result.set(key, { country, language, rank: null, depth: 100 });
      else if (captureState === "incomplete" && depth !== undefined && Number.isInteger(depth) && depth >= 3 && depth < 100)
        result.set(key, { country, language, rank: null, depth });
    }
  }
  return result;
}

function pairedCounts(previous: Observations, current: Observations): RankingPairs | undefined {
  const paired: RankingPairs = { all: {}, brand: {}, other: {} };
  for (const [key, after] of current) {
    const before = previous.get(key);
    if (!before || !after || before.country !== after.country || before.language !== after.language) continue;
    const split = isOwnedBrandKeyword(key) ? paired.brand : paired.other;
    for (const cutoff of [3, 10, 20, 50]) {
      if (before.depth < cutoff || after.depth < cutoff) break;
      for (const group of [paired.all, split]) {
        const counts = group[cutoff] ??= { size: 0, previous: 0, current: 0 };
        counts.size++;
        if (before.rank !== null && before.rank <= cutoff) counts.previous++;
        if (after.rank !== null && after.rank <= cutoff) counts.current++;
      }
    }
  }
  return paired.all[3] ? paired : undefined;
}

// Keep the latest check for each original market. A partial no-hit can
// disprove an old position, but cannot establish a loss from the top 100.
type MarketCheck = { checkedAt: number; hit: boolean; missedThrough: number };
function marketChecks(groups: Measurement[][]) {
  const result = new Map<string, Map<string, MarketCheck>>();
  for (const rows of groups) {
    const [first] = rows;
    const key = growthWordKey(first.keyword);
    const markets = result.get(key) ?? new Map<string, MarketCheck>();
    const hit = rows.some(row => row.exact && row.complete && row.captureState === "ranked"
      && row.rank !== null && Number.isInteger(row.rank) && row.rank >= 1 && row.rank <= 100
      && row.url && growthPublicUrl(row.url, "flatkey.ai"));
    const missedThrough = Math.min(...rows.map(row => {
      if (!row.exact || row.rank !== null || row.url !== null || !row.period ||
        ![GROWTH_COLLECTION_SCOPE, GROWTH_SUPPLEMENT_SCOPE, GROWTH_MOBILE_SCOPE].includes(row.period.scope)) return 0;
      const depth = row.coveredThroughRank;
      if (row.captureState === "outside100" && row.complete && (depth === undefined || depth === 100)) return 100;
      return row.captureState === "incomplete" && depth !== undefined && Number.isInteger(depth)
        && depth > 0 && depth < 100 ? depth : 0;
    }));
    markets.set(first.country, { checkedAt: Date.parse(first.checkedAt!), hit, missedThrough });
    result.set(key, markets);
  }
  return result;
}

function movement(previous: RankingRow[], ranked: RankingRow[], checks: ReturnType<typeof marketChecks>) {
  const prior = new Set(previous.map(row => growthWordKey(row.keyword)));
  const added = ranked.filter(row => !prior.has(growthWordKey(row.keyword))).length;
  const counts = { retained: 0, added, lost: 0, unknown: 0, unchecked: 0 };
  for (const row of previous) {
    const markets = checks.get(growthWordKey(row.keyword));
    const original = markets?.get(row.country);
    if (!markets) counts.unchecked++;
    else if (original?.hit) counts.retained++;
    else if (original && [...markets.values()].every(check => check.missedThrough === 100)) counts.lost++;
    else counts.unknown++;
  }
  return counts;
}

type IndexSnapshot = RankingSnapshot & { candidates?: RankingRow[] };

function flagSuperseded(index: IndexSnapshot, checks: ReturnType<typeof marketChecks>): RankingSnapshot {
  const disproved = (row: RankingRow) => {
    const check = checks.get(growthWordKey(row.keyword))?.get(row.country);
    return check && row.checkedAt && check.checkedAt > Date.parse(row.checkedAt) && check.missedThrough >= row.rank;
  };
  // A miss in one market cannot discard a valid position in another. Only
  // retain the old winner as excluded evidence if no dated position survives.
  const placements = (index.candidates ?? []).filter(row => row.checkedAt && !disproved(row));
  const alternatives = bestPositions(placements);
  const winners = new Map(alternatives.map(row => [growthWordKey(row.keyword), row]));
  const ranked = index.ranked.map(row => winners.get(growthWordKey(row.keyword)) ??
    (disproved(row) ? { ...row, superseded: true as const } : row));
  return { ...index, ranked, placements: publicRankingRows(placements) };
}

export function publicIndex(snapshot?: IndexSnapshot | null): RankingSnapshot | null {
  if (!snapshot) return null;
  const { candidates: _candidates, ...result } = snapshot;
  return result;
}

// Retain only the previous device-specific cohort in memory. Never expose
// unranked keywords on the timeline or bridge a missing collection.
export function measuredSeries(keys: string[], evidence: Measurement[], now: Date, device: GrowthDevice,
  index?: Map<string, RankingSnapshot | null> | null) {
  const result = new Map<string, RankingSnapshot | null>();
  let previous: { key: string; words: Observations; ranked: RankingRow[] } | undefined;
  for (const key of keys) {
    const checks = latestChecks(key, evidence, now, device);
    const snapshot = summarizeChecks(checks);
    result.set(key, snapshot);
    if (!snapshot) {
      previous = undefined;
      continue;
    }
    const words = observations(checks.groups, snapshot.ranked);
    const markets = marketChecks(checks.groups);
    const database = index?.get(key);
    if (index && device === "desktop" && database?.basis === "index") index.set(key, flagSuperseded(database, markets));
    if (previous && nextSerpPeriodKey(previous.key) === key) {
      snapshot.movement = movement(previous.ranked, snapshot.ranked, markets);
      const paired = pairedCounts(previous.words, words);
      if (paired) snapshot.paired = paired;
    }
    previous = { key, words, ranked: snapshot.ranked };
  }
  return result;
}

export function indexSnapshot(discovery: ReturnType<typeof summarizeSavedRankings>): IndexSnapshot | null {
  const markets = discovery.countries.filter(c => c.rawDistinctKeywords !== null);
  const collectedAt = markets.flatMap(c => c.collectedAt ? [c.collectedAt] : []).sort().at(-1);
  if (!collectedAt) return null;
  const candidates = [...discovery.items, ...(discovery.excludedOwnBrandItems ?? [])].flatMap(item => item.observations.flatMap(row =>
    row.hostScope === "public_website" ? [{ keyword: row.rawKeyword, country: row.country, rank: row.rank,
      url: row.url, checkedAt: row.sourceSerpUpdatedAt }] : []));
  const ranked = bestPositions(candidates);
  return { ranked, candidates, placements: publicRankingRows(candidates), collectedAt, basis: "index", markets: markets.map(c => c.country),
    outside: null, unconfirmed: null, complete: discovery.complete || discoveryMarkets.every(([code]) =>
      markets.some(c => c.country === code && c.complete)) };
}
