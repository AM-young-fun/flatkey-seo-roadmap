import { isDeepStrictEqual } from "node:util";
import { providerIdIsSafe, serpTaskId, SERP_NORMALIZATION_VERSION } from "./dataforseo-serp";
import {
  buildGrowthCollectionRequest, collectionHash, GROWTH_COLLECTION_KIND, GROWTH_COLLECTION_MARKETS, GrowthCollectionError,
  type GrowthCollectionQuery, type GrowthCollectionState, type GrowthCollectionTarget,
} from "./growth-collection";
import { correctedPeriod, correctedRun, originalHash, verifiedPriceReview } from "./growth-cost-review";
import { growthPublicUrl } from "./growth-workspace";

export const reviewedPageSize = 100;
export const reviewedPageCount = 17;

function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new GrowthCollectionError("reviewed_results_mismatch", "reviewed_results_mismatch", 409);
}

export function reviewedResultsPage(params: URLSearchParams) {
  const page = params.get("page") ?? "";
  if ([...params].length !== 4 || params.get("reviewedResults") !== "1" || params.get("periodKey") !== correctedPeriod ||
      params.get("manifestHash") !== originalHash || !/^(?:[0-9]|1[0-6])$/.test(page))
    throw new GrowthCollectionError("invalid_reviewed_results_selection", "invalid_reviewed_results_selection", 400);
  return Number(page);
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

type ReviewedRun = Parameters<typeof verifiedPriceReview>[0] & {
  status: string; startedAt: Date; completedAt: Date | null; actualCostMicros: number | null; errorCode: string | null;
};

export function reviewedTargetsPage(state: GrowthCollectionState | null, run: ReviewedRun | null, page: number) {
  requireMatch(state && run && Number.isInteger(page) && page >= 0 && page < reviewedPageCount);
  const review = verifiedPriceReview(run), meta = record(record(run.configJson).growthCollection);
  const { hash, ...manifest } = state.manifest;
  requireMatch(review && state.costReview && isDeepStrictEqual(review, state.costReview) &&
    state.id === correctedPeriod && state.runId === correctedRun && state.version > review.previousVersion &&
    state.approval?.actor === "human" && state.approval.manifestHash === originalHash && state.approval.maxCostMicros === 10050000 &&
    hash === originalHash && collectionHash(manifest) === originalHash && manifest.periodKey === correctedPeriod &&
    manifest.configRevision === 19 && manifest.connectionVersion === 3 && manifest.maxCostMicros === 10050000 &&
    manifest.primaryMarketOnly === true && !manifest.supplemental && !manifest.reused.length &&
    manifest.depth === 100 && manifest.device === "desktop" && manifest.queries.length === 1675 && manifest.targets.length === 1680 &&
    meta.recordKey === GROWTH_COLLECTION_KIND + ":" + correctedPeriod && meta.periodKey === correctedPeriod &&
    meta.manifestHash === originalHash && !meta.supplement &&
    ["RUNNING", "UNKNOWN", "COMPLETED", "PARTIAL", "FAILED"].includes(run.status));
  const paid = new Set(review.paidIds);
  const ids = manifest.queries.map(query => serpTaskId(correctedRun, query.key));
  const remaining = ids.filter(id => !paid.has(id)).sort();
  requireMatch(new Set(ids).size === 1675 && remaining.length === 1575 && collectionHash(remaining) === review.remainingIdsHash);
  const queries = manifest.queries.slice(page * reviewedPageSize, (page + 1) * reviewedPageSize);
  const selected = new Set(queries.flatMap(query => query.targetIds));
  const targets = manifest.targets.filter(target => selected.has(target.id));
  requireMatch(selected.size === targets.length && new Set(targets.map(t => t.id)).size === targets.length);
  return { queries, targets, paidIds: review.paidIds };
}

const knownErrors = new Set([
  "POLL_TIME_BUDGET", "POLL_INVALID_PROVIDER_ID", "POLL_RETRY_FREE", "POLL_INVALID_RECEIPT", "PROVIDER_NOT_READY",
  "ACCOUNT_BALANCE_UNVERIFIED", "ACCOUNT_BALANCE_INSUFFICIENT", "COST_LIMIT_EXCEEDED", "SUBMISSION_OUTCOME_UNKNOWN",
  "INVALID_SUBMISSION_RECEIPT", "UNMATCHED_SUBMISSION_RECEIPT", "UNCONFIRMED_PROVIDER_TASK", "ORGANIC_STRUCTURE_INVALID",
  "RESULT_VALIDATION_FAILED_V2", "SOME_TASKS_NOT_VERIFIED",
]);
export function reviewedErrorCode(code: string | null) {
  if (code === null) return null;
  return knownErrors.has(code) || /^(?:(?:POLL|ACCOUNT)_HTTP_[1-5][0-9]{2}|(?:ACCOUNT|PROVIDER)_[0-9]{5})$/.test(code)
    ? code : "UNKNOWN_ERROR";
}

type SavedTask = {
  id: string; runId: string; queryKey: string; region: string; keyword: string; state: string;
  targetsJson: unknown; requestJson: unknown; normalizedJson: unknown; providerTaskId: string | null;
  checkedAt: Date | null; submittedAt: Date | null; lastPolledAt: Date | null; costMicros: number | null; errorCode: string | null;
};
const count = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
const flag = (x: unknown) => typeof x === "boolean" ? x : null;

function observedRows(task: SavedTask, query: GrowthCollectionQuery, targets: GrowthCollectionTarget[]) {
  const result = record(task.normalizedJson), market = GROWTH_COLLECTION_MARKETS[query.country];
  const queryStatus = result.queryStatus === "EXACT" || result.queryStatus === "AUTOCORRECTED" ? result.queryStatus : null;
  const checkedAt = task.checkedAt?.toISOString() ?? null;
  const bound = task.state === "COMPLETE" && task.errorCode === null && providerIdIsSafe(task.providerTaskId) &&
    result.providerTaskId === task.providerTaskId && result.normalizationVersion === SERP_NORMALIZATION_VERSION &&
    result.keyword === query.keyword && result.device === "desktop" && result.locationCode === market.locationCode &&
    result.languageCode === market.languageCode && checkedAt !== null && result.checkedAt === checkedAt;
  const organic = Array.isArray(result.organicResults) ? result.organicResults.map(record) : [];
  const positions = new Set<number>();
  let valid = Array.isArray(result.organicResults) && result.organicCount === organic.length;
  const hits: { url: string; rank: number; host: string }[] = [];
  for (const item of organic) {
    if (typeof item.url !== "string" || typeof item.rankGroup !== "number" || !Number.isInteger(item.rankGroup) ||
        item.rankGroup < 1 || item.rankGroup > 100) { valid = false; continue; }
    try {
      const url = new URL(item.url);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.href !== item.url ||
          url.hostname !== item.domain) { valid = false; continue; }
      positions.add(item.rankGroup);
      hits.push({ url: item.url, rank: item.rankGroup, host: url.hostname });
    } catch { valid = false; }
  }
  const exact = bound && valid && queryStatus === "EXACT" && result.rankingVerified === true && result.captureComplete === true;
  // Missing depth or a non-canonical own URL can never establish absence.
  const full = exact && result.completeDepth === true && result.coveredThroughRank === 100 &&
    result.organicCount === 100 && positions.size === 100;
  return { queryStatus, checkedAt, exact, rankingVerified: flag(result.rankingVerified), captureComplete: flag(result.captureComplete),
    completeDepth: flag(result.completeDepth), organicCount: count(result.organicCount), coveredThroughRank: count(result.coveredThroughRank),
    targets: targets.map(t => {
      const own = exact ? hits.filter(hit => hit.host === t.site || hit.host === "www." + t.site) : [];
      const pages = own.filter(hit => growthPublicUrl(hit.url, t.site) === hit.url)
        .map(({ url, rank }) => ({ url, rank })).sort((a,b) => a.rank - b.rank || a.url.localeCompare(b.url));
      return { id: t.id, site: t.site, keywordId: t.keywordId, targetUrls: t.publishedUrls, pages,
        outcome: pages.length ? "ranked" : full && !own.length ? "outside100" : "unconfirmed" };
    }) };
}

export function reviewedResultRows(queries: GrowthCollectionQuery[], targets: GrowthCollectionTarget[], tasks: SavedTask[], paidIds: string[] = []) {
  const byKey = new Map(tasks.map(task => [task.queryKey, task]));
  const byId = new Map(targets.map(target => [target.id, target]));
  requireMatch(queries.length > 0 && queries.length <= reviewedPageSize && tasks.length === queries.length &&
    byKey.size === tasks.length && byId.size === targets.length);
  const paid = new Set(paidIds);
  return queries.map(query => {
    const task = byKey.get(query.key);
    requireMatch(task && byKey.delete(query.key) && task.runId === correctedRun && task.id === serpTaskId(correctedRun, query.key) &&
      task.keyword === query.keyword && task.region === query.country && query.targetIds.length > 0 &&
      ["PLANNED", "SUBMITTING", "UNKNOWN", "QUEUED", "RECEIVED", "COMPLETE", "INCOMPLETE", "FAILED"].includes(task.state) &&
      (task.costMicros === null || count(task.costMicros) !== null));
    const selected = query.targetIds.map(id => {
      const target = byId.get(id);
      requireMatch(target && byId.delete(id) && target.keyword === query.keyword && target.country === query.country &&
        target.language === query.language && ["flatkey.ai", "rackrate.org", "modelfit.cc"].includes(target.site));
      return target;
    });
    const expectedTargets = selected.map(t => ({ siteDomain: t.site, keywordId: t.keywordId, keyword: t.keyword, targetUrls: t.publishedUrls }));
    const request: Record<string, unknown> = buildGrowthCollectionRequest(query, task.id);
    if (paid.has(task.id)) delete request.resolve_poisoned_results;
    requireMatch(isDeepStrictEqual(task.requestJson, request) && isDeepStrictEqual(task.targetsJson, expectedTargets));
    return { queryKey: query.key, keyword: query.keyword, country: query.country, language: query.language, state: task.state,
      errorCode: reviewedErrorCode(task.errorCode), submittedAt: task.submittedAt?.toISOString() ?? null,
      lastPolledAt: task.lastPolledAt?.toISOString() ?? null, costMicros: task.costMicros, ...observedRows(task,query,selected) };
  });
}
