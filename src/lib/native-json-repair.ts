import { z } from "zod";
import { isDeepStrictEqual as same } from "node:util";
import { analyticsCorrectionSchema, analyticsHash, AnalyticsCorrectionConflict, prepareAnalyticsCorrection } from "./analytics-correction";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const nativeJsonRepairSchema = z.strictObject({
  action: z.literal("restore_native_json_precision"),
  requestId: z.string().regex(/^analytics-correction:precision-repair:[a-f0-9]{64}$/),
  reason: z.string().min(10).max(1000), evidenceHash: hash,
  originalCommandJson: z.string().min(2).max(500000), originalBeforeJson: z.string().min(2).max(2000000),
  expectedCurrentHash: hash, expectedOriginalAuditHash: hash,
});
type Saved = { kind: string; date: string; payload: unknown; observedAt: Date; complete: boolean };
type Audit = { requestId: string; requestHash: string; kind: string; payload: unknown };
// Only the known floating-point JSON serialization defect can pass. Counts,
// identifiers, source/time, proof fields and row order must remain exact.
export function precisionOnlyDifference(a: unknown, b: unknown): boolean {
  let differences = 0;
  function walk(x: unknown, y: unknown, key: string): boolean {
    if (same(x, y)) return true;
    if (typeof x === "number" && typeof y === "number") {
      if (key !== "position" || !Number.isFinite(x) || !Number.isFinite(y)
        || Math.abs(x - y) > 2 * Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y))) return false;
      differences++;
      return true;
    }
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => walk(v, y[i], key));
    if (x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y)) {
      const xx = x as Record<string, unknown>, yy = y as Record<string, unknown>;
      return same(Object.keys(xx).sort(), Object.keys(yy).sort()) && Object.keys(xx).every(k => walk(xx[k], yy[k], k));
    }
    return false;
  }
  return walk(a, b, "") && differences > 0;
}
export function prepareNativeJsonRepair(input: unknown, saved: Saved | null, audit: Audit | null) {
  const command = nativeJsonRepairSchema.parse(input);
  const original = analyticsCorrectionSchema.parse(JSON.parse(command.originalCommandJson));
  const fail = () => new AnalyticsCorrectionConflict("native_json_restore_conflict");
  if (original.action !== "reconcile_native_page_control"
    || command.requestId !== "analytics-correction:precision-repair:" + analyticsHash(original)
    || command.evidenceHash !== original.evidenceHash || !saved || !audit
    || audit.kind !== "analytics-correction" || audit.requestId !== original.requestId
    || audit.requestHash !== analyticsHash(original) || analyticsHash(audit.payload) !== command.expectedOriginalAuditHash
    || analyticsHash(saved.payload) !== command.expectedCurrentHash || saved.kind !== original.kind || saved.date !== original.date) throw fail();
  const before: unknown = JSON.parse(command.originalBeforeJson);
  const after = prepareAnalyticsCorrection(original, { payload: before, observedAt: new Date(original.expectedObservedAt), complete: false });
  const a = audit.payload as { action?: string; before?: { payload?: unknown; payloadHash?: string; observedAt?: string; complete?: boolean };
    after?: { payload?: unknown; payloadHash?: string; observedAt?: string; complete?: boolean };
    nativeDailyControl?: unknown; rowObservation?: unknown; evidenceHash?: string };
  const expectedObservation = { source: (before as { source: string }).source, observedAt: original.expectedObservedAt, freshness: "original-observation-preserved" };
  if (a.action !== original.action || a.evidenceHash !== original.evidenceHash
    || a.before?.payloadHash !== analyticsHash(before) || a.before?.complete !== false || a.before?.observedAt !== original.expectedObservedAt
    || a.after?.payloadHash !== analyticsHash(after.payload) || a.after?.complete !== true || a.after?.observedAt !== after.observedAt.toISOString()
    || saved.observedAt.toISOString() !== after.observedAt.toISOString() || !saved.complete
    || !same(a.nativeDailyControl, original.control) || !same(a.rowObservation, expectedObservation)
    || !same(saved.payload, a.after.payload)
    || !precisionOnlyDifference(before, a.before.payload) || !precisionOnlyDifference(after.payload, saved.payload)) throw fail();
  return { command, original, before, after };
}
