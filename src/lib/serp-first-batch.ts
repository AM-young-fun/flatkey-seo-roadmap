import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  normalizeSerpAtExplicitMarket, providerCostMicros, providerIdIsSafe, providerTaskEnvelope, serpTaskId,
} from "./dataforseo-serp";
import {
  buildGrowthCollectionRequest, collectionHash, GROWTH_COLLECTION_MARKETS, type GrowthCollectionManifest,
} from "./growth-collection";

export interface FirstBatchTask {
  id: string;
  runId: string;
  region: string;
  queryKey: string;
  keyword: string;
  targetsJson: unknown;
  requestJson: unknown;
  state: string;
  providerTaskId: string | null;
  submissionRaw: string | null;
  rawResponse: string | null;
  normalizedJson: unknown;
  checkedAt: Date | null;
  costMicros: number | null;
  errorCode: string | null;
  submittedAt: Date | null;
  lastPolledAt: Date | null;
}

const manifestPin = "29236926b939dabc9da56b9e309c1095ba25ad49a0f0401b193cabeb2f9a539d";
const accepted = new Set([20000, 20100, 20101, 20102]);

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error("SERP_FIRST_BATCH_" + code);
}
function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value), "OBJECT");
  return value as Record<string, unknown>;
}
function parse(raw: string) {
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { throw new Error("SERP_FIRST_BATCH_JSON"); }
  return record(decoded);
}
function micros(value: unknown) {
  const n = providerCostMicros(value);
  check(typeof value === "number" && n !== null && Math.abs(n - value * 1_000_000) < 1e-6, "COST");
  return n;
}
function posted(raw: string) {
  const body = parse(raw);
  check(body.status_code === 20000 && body.tasks_error === 0 && body.tasks_count === 100 &&
    Array.isArray(body.tasks) && body.tasks.length === 100 && micros(body.cost) === 660000, "POST_TOTAL");
  const byTag = new Map<string, { id: string; booked: number }>();
  const ids = new Set<string>();
  let total = 0;
  for (const item of body.tasks) {
    const t = record(item), tag = record(t.data).tag, booked = micros(t.cost);
    check(typeof tag === "string" && !byTag.has(tag) && providerIdIsSafe(t.id) && !ids.has(t.id) &&
      typeof t.status_code === "number" && accepted.has(t.status_code) && booked === 6600, "POST_TASK");
    ids.add(t.id);
    byTag.set(tag, { id: t.id, booked });
    total += booked;
  }
  check(total === 660000, "POST_SUM");
  return byTag;
}

function verifyComplete(t: FirstBatchTask, market: typeof GROWTH_COLLECTION_MARKETS[keyof typeof GROWTH_COLLECTION_MARKETS],
  receipt: { id: string; booked: number } | undefined) {
  check(receipt && t.providerTaskId === receipt.id && t.errorCode === null && t.rawResponse &&
    t.submittedAt instanceof Date && t.lastPolledAt instanceof Date && t.lastPolledAt >= t.submittedAt &&
    t.checkedAt instanceof Date, "COMPLETE_IDENTITY");
  const raw = parse(t.rawResponse);
  const get = providerTaskEnvelope(raw, receipt.id);
  const data = record(get.data);
  check(get.status_code === 20000 && (raw.tasks_error === undefined || raw.tasks_error === 0) &&
    (raw.tasks_count === undefined || raw.tasks_count === 1) &&
    (data.tag === undefined || data.tag === t.id), "GET_TASK");
  // Keep the POST prepayment in the total even when the single-task GET
  // settles at a lower amount (including zero).
  const settled = micros(get.cost);
  check(settled <= 6600 && settled <= receipt.booked && settled === t.costMicros, "SETTLEMENT");
  const result = normalizeSerpAtExplicitMarket(raw, {
    providerTaskId: receipt.id, keyword: t.keyword, searchDomain: market.searchDomain,
    config: { device: "desktop", depth: 100, languageCode: market.languageCode, locationCode: market.locationCode },
  });
  // Prisma stores JSON, which removes undefined optional result fields.
  const persisted: unknown = JSON.parse(JSON.stringify(result));
  check(result.captureComplete && t.checkedAt.getTime() === Date.parse(result.checkedAt) &&
    isDeepStrictEqual(persisted, t.normalizedJson), "NORMALIZATION");
}

/** One frozen run only. This assertion does not issue or authorize any operation. */
export function assertFirstBatch(tasks: readonly FirstBatchTask[], manifest: GrowthCollectionManifest, runId: string):
  { receiptHash: string; paidIds: string[]; plannedIds: string[] } {
  const { hash, ...content } = manifest;
  check(hash === manifestPin && manifest.periodKey === "2026-12-15" &&
    runId === "serp-growth-2026-12-15-" + manifestPin.slice(0, 16) &&
    manifest.queries.length === 1675 && manifest.targets.length === 1680 && tasks.length === 1675 &&
    manifest.maxCostMicros === 10050000 && collectionHash(content) === manifestPin, "MANIFEST");

  const byQuery = new Map(tasks.map(t => [t.queryKey, t]));
  const targets = new Map(manifest.targets.map(t => [t.id, t]));
  check(byQuery.size === tasks.length && targets.size === manifest.targets.length, "DUPLICATE");
  const paidIds: string[] = [], plannedIds: string[] = [];
  let submission: string | undefined, receipts: ReturnType<typeof posted> | undefined;
  let submittedAt: number | undefined;

  for (const q of manifest.queries) {
    const t = byQuery.get(q.key);
    check(t && t.runId === runId && t.id === serpTaskId(runId, q.key) && t.keyword === q.keyword &&
      t.region === q.country && q.maxCostMicros === 6000 && byQuery.delete(q.key), "QUERY");
    const expectedTargets = q.targetIds.map(id => {
      const target = targets.get(id);
      check(target, "UNKNOWN_TARGET");
      return { siteDomain: target.site, keywordId: target.keywordId, keyword: target.keyword, targetUrls: target.publishedUrls };
    });
    check(isDeepStrictEqual(t.targetsJson, expectedTargets), "TARGETS");
    const expected: Record<string, unknown> = buildGrowthCollectionRequest(q, t.id);
    // This run was reserved before the explicit opt-out. Only that one key
    // may differ, and only an unsubmitted row can contain the repaired form.
    const legacy = { ...expected };
    delete legacy.resolve_poisoned_results;
    check(isDeepStrictEqual(t.requestJson, legacy) || (t.state === "PLANNED" &&
      isDeepStrictEqual(t.requestJson, { ...legacy, resolve_poisoned_results: false })), "REQUEST");
    if (t.state === "PLANNED") {
      check([t.providerTaskId, t.submissionRaw, t.rawResponse, t.normalizedJson, t.checkedAt, t.costMicros,
        t.errorCode, t.submittedAt, t.lastPolledAt].every(value => value === null), "DIRTY_PLANNED");
      plannedIds.push(t.id);
      continue;
    }
    check(t.state === "COMPLETE" && t.submissionRaw && t.submittedAt instanceof Date, "STATE");
    if (!submission) {
      submission = t.submissionRaw;
      receipts = posted(submission);
      submittedAt = t.submittedAt.getTime();
    }
    check(receipts && submission === t.submissionRaw && t.submittedAt.getTime() === submittedAt, "SPLIT_BATCH");
    verifyComplete(t, GROWTH_COLLECTION_MARKETS[q.country], receipts.get(t.id));
    receipts.delete(t.id);
    paidIds.push(t.id);
  }
  check(submission && receipts?.size === 0 && !byQuery.size && paidIds.length === 100 &&
    plannedIds.length === 1575, "COUNTS");
  return { receiptHash: createHash("sha256").update(submission).digest("hex"), paidIds, plannedIds };
}
