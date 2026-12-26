import { createHash } from "node:crypto";
import { z } from "zod";
import { analyticsObservationSchema, analyticsStorageKind, type AnalyticsObservation } from "./seo-analytics";
import { clusterDomainForProperty } from "./seo-cluster-sites";
import { nativePageProofMatches, nativePageRowsValues } from "./gsc-native-page-proof";
export function analyticsHash(value: unknown): string {
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
const common = { requestId: z.string().regex(/^analytics-correction:[a-zA-Z0-9:_-]{8,160}$/), reason: z.string().min(10).max(1000), evidenceHash: z.string().regex(/^[a-f0-9]{64}$/) };
export const analyticsCorrectionSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...common, action: z.literal("reobserve_native_pages"), observation: analyticsObservationSchema,
    expectedObservedAt: z.iso.datetime(), expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ ...common, action: z.literal("complete_observation"), observation: analyticsObservationSchema,
    expectedObservedAt: z.iso.datetime(), expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ ...common, action: z.literal("create_missing_ga4"), observation: analyticsObservationSchema }).strict(),
  z.object({ ...common, action: z.literal("revise_gsc_quality"), kind: z.string().regex(/^gsc-pages(?::(?:US|JP|ES|BR))?(?::(?:rackrate\.org|modelfit\.cc))?$/), date: z.iso.date(), expectedObservedAt: z.iso.datetime(), expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);
export class AnalyticsCorrectionConflict extends Error {}
export function prepareAnalyticsCorrection(input: unknown, saved: { payload: unknown; observedAt: Date; complete: boolean } | null) {
  const command = analyticsCorrectionSchema.parse(input);
  if (command.action === "create_missing_ga4") {
    const row = command.observation;
    if (row.kind !== "ga4-site" || !["558899190", "558978062", "555043733", "561876347"].includes(row.property) || row.source !== "google-api"
        || row.sessions !== 0 || row.registrations !== null || row.complete) throw new Error("Invalid zero backfill scope");
    if (saved) throw new AnalyticsCorrectionConflict("archive_already_exists");
    return { kind: analyticsStorageKind(row.kind, row.country, clusterDomainForProperty(row.property)), date: row.date, payload: row, observedAt: new Date(row.observedAt), complete: false };
  }
  if (!saved || saved.observedAt.toISOString() !== new Date(command.expectedObservedAt).toISOString() || analyticsHash(saved.payload) !== command.expectedPayloadHash)
    throw new AnalyticsCorrectionConflict("archive_changed");
  if (command.action === "reobserve_native_pages") {
    const before = analyticsObservationSchema.parse(saved.payload), after = command.observation;
    const conflict = () => new AnalyticsCorrectionConflict("native_reobservation_conflict");
    if (saved.complete || before.complete || before.kind !== "gsc-pages" || after.kind !== "gsc-pages"
        || !["google-api", "browser-export"].includes(before.source) || after.source !== "browser-export" || !after.complete
        || before.date !== after.date || before.property !== after.property || before.country !== after.country
        || Date.parse(after.observedAt) <= saved.observedAt.getTime()
        || after.nativePageProof?.manifestHash !== command.evidenceHash) throw conflict();
    assertAnalyticsImportQuality(after);
    // A new native control may differ from an earlier incomplete control. The
    // transaction retains both complete payloads. Individual old row values
    // must survive exactly; changed measurements never pass this transition.
    const fresh = new Set(after.rows.map(analyticsHash));
    if (!before.rows.every(row => fresh.has(analyticsHash(row)))) throw conflict();
    return { kind: analyticsStorageKind(after.kind, after.country, clusterDomainForProperty(after.property)),
      date: after.date, payload: after, observedAt: new Date(after.observedAt), complete: true };
  }
  if (command.action === "complete_observation") {
    const before = analyticsObservationSchema.parse(saved.payload), after = command.observation;
    const conflict = () => new AnalyticsCorrectionConflict("source_conflict");
    if (saved.complete || before.complete || !after.complete || before.source !== "google-api" || after.source !== before.source ||
        before.date !== after.date || before.kind !== after.kind || before.country !== after.country || before.property !== after.property ||
        Date.parse(after.observedAt) <= saved.observedAt.getTime()) throw conflict();
    if (before.kind === "ga4-site" && after.kind === "ga4-site") {
      if (before.registrationEvidence !== "missing_daily_row" || before.registrations !== null ||
          after.registrationEvidence !== "single_day_scalar" || after.registrationProof !== command.evidenceHash ||
          before.sessions !== after.sessions || before.hostScope !== after.hostScope || before.registrationMetric !== after.registrationMetric) throw conflict();
    } else if (before.kind === "gsc-site" && after.kind === "gsc-site") {
      if (before.clicks!==after.clicks || before.impressions!==after.impressions || before.position!==after.position)
        throw conflict();
    } else if ((before.kind === "gsc-page-queries" && after.kind === "gsc-page-queries") ||
               (before.kind === "gsc-pages" && after.kind === "gsc-pages" && after.pageControl)) {
      const fresh = new Set(after.rows.map(analyticsHash));
      if (!before.rows.every(r=>fresh.has(analyticsHash(r))) ||
          (before.kind === "gsc-pages" && before.pageControl && after.kind === "gsc-pages" &&
           analyticsHash(before.pageControl)!==analyticsHash(after.pageControl))) throw conflict();
    } else throw conflict();
    return { kind: analyticsStorageKind(after.kind, after.country, clusterDomainForProperty(after.property)), date: after.date,
      payload: after, observedAt: new Date(after.observedAt), complete: true };
  }
  const raw = saved.payload as Record<string, unknown>;
  const before = analyticsObservationSchema.parse({ ...raw, complete: false });
  if (before.kind !== "gsc-pages" || !saved.complete || raw.complete !== true) throw new AnalyticsCorrectionConflict("quality_not_complete");
  // Only the quality flag changes. Original values, source and collection time survive.
  return { kind: command.kind, date: command.date, payload: { ...raw, complete: false }, observedAt: saved.observedAt, complete: false };
}

export function assertAnalyticsImportQuality(row: AnalyticsObservation) {
  if (row.kind === "gsc-pages" && row.source === "browser-export" && row.complete && !nativePageProofMatches(row,
    rows => createHash("sha256").update(nativePageRowsValues(rows)).digest("hex"))) throw new Error("browser_page_completeness_unverified");
}
