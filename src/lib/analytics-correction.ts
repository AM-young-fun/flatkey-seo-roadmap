import { createHash } from "node:crypto";
import { z } from "zod";
import { analyticsObservationSchema, analyticsStorageKind, type AnalyticsObservation } from "./seo-analytics";
import { clusterDomainForProperty } from "./seo-cluster-sites";
import { nativePageProofMatches, nativePageRowsValues } from "./gsc-native-page-proof";
import { nativeDailyControlSchema, nativeControlDay } from "./gsc-native-daily-control";
import { nativeLandingProofMatches } from "./ga4-native-landing-proof";
export function analyticsHash(value: unknown): string {
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
const common = { requestId: z.string().regex(/^analytics-correction:[a-zA-Z0-9:_-]{8,160}$/), reason: z.string().min(10).max(1000), evidenceHash: z.string().regex(/^[a-f0-9]{64}$/) };
const nativeControlKey = z.string().regex(/^gsc-pages(?::(?:US|JP|ES|BR))?(?::(?:rackrate\.org|modelfit\.cc|mochichatbot\.com|jev-llm\.com|rougecue\.org))?$/);
export const analyticsCorrectionSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...common, action: z.literal("create_native_zero_page_day"), kind: nativeControlKey,
    date: z.iso.date(), control: nativeDailyControlSchema, expectedMissing: z.literal(true) }),
  z.strictObject({ ...common, action: z.literal("reconcile_native_page_control"),
    kind: nativeControlKey,
    date: z.iso.date(), control: nativeDailyControlSchema,
    expectedObservedAt: z.iso.datetime(), expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/) }),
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
  if ("observation" in command && command.observation.kind === "gsc-pages" && command.observation.nativeControlVerification)
    throw new AnalyticsCorrectionConflict("native_control_requires_correction");
  if (command.action === "create_missing_ga4") {
    const row = command.observation;
    if (row.kind !== "ga4-site" || !["558899190", "558978062", "555043733", "561876347"].includes(row.property) || row.source !== "google-api"
        || row.sessions !== 0 || row.registrations !== null || row.complete) throw new Error("Invalid zero backfill scope");
    if (saved) throw new AnalyticsCorrectionConflict("archive_already_exists");
    return { kind: analyticsStorageKind(row.kind, row.country, clusterDomainForProperty(row.property)), date: row.date, payload: row, observedAt: new Date(row.observedAt), complete: false };
  }
  if (command.action === "create_native_zero_page_day") {
    if (saved) throw new AnalyticsCorrectionConflict("archive_already_exists");
    const control = nativeControlDay(command.control, { property: command.control.property, country: command.control.country, date: command.date });
    if (control.clicks || control.impressions || command.evidenceHash !== command.control.manifestHash)
      throw new AnalyticsCorrectionConflict("native_zero_control_required");
    const row = analyticsObservationSchema.parse({ kind: "gsc-pages", property: command.control.property,
      ...(command.control.country ? { country: command.control.country } : {}), date: command.date,
      source: "browser-export", observedAt: command.control.exportedAt, complete: true, rows: [],
      pageControl: { clicks: 0, impressions: 0, aggregation: "byPage" },
      nativeControlVerification: { requestId: command.requestId, proofHash: analyticsHash(command.control),
        originalPayloadHash: analyticsHash(null), verifiedAt: command.control.verifiedAt } });
    const kind = analyticsStorageKind(row.kind, row.country, clusterDomainForProperty(row.property));
    if (kind !== command.kind) throw new AnalyticsCorrectionConflict("native_control_scope_conflict");
    return { kind, date: command.date, payload: row, observedAt: new Date(row.observedAt), complete: true };
  }
  if (!saved || saved.observedAt.toISOString() !== new Date(command.expectedObservedAt).toISOString() || analyticsHash(saved.payload) !== command.expectedPayloadHash)
    throw new AnalyticsCorrectionConflict("archive_changed");
  if (command.action === "reconcile_native_page_control") {
    const raw = saved.payload as Record<string, unknown>;
    if (raw.nativePageProof || raw.nativeControlVerification) throw new AnalyticsCorrectionConflict("native_control_protected_history");
    if (raw.pageControl !== undefined) z.strictObject({ clicks: z.number().int().nonnegative().safe(),
      impressions: z.number().int().nonnegative().safe(), aggregation: z.literal("byPage") }).parse(raw.pageControl);
    // Validate the historical row content independently from its explicitly
    // unverified control/quality combination. The full original stays in audit.
    const before = analyticsObservationSchema.parse({ ...raw, pageControl: undefined });
    if (saved.complete || before.complete || before.kind !== "gsc-pages" || before.date !== command.date
        || analyticsStorageKind(before.kind, before.country, clusterDomainForProperty(before.property)) !== command.kind
        || command.control.manifestHash !== command.evidenceHash
        || Date.parse(command.control.verifiedAt) <= Date.parse(before.observedAt))
      throw new AnalyticsCorrectionConflict("native_control_scope_conflict");
    if (before.rows.length >= 1000) throw new AnalyticsCorrectionConflict("native_control_row_limit");
    const control = nativeControlDay(command.control, before);
    const sums = before.rows.reduce((v, row) => [v[0] + row.clicks, v[1] + row.impressions], [0, 0]);
    if (sums[0] !== control.clicks || sums[1] !== control.impressions)
      throw new AnalyticsCorrectionConflict("native_control_rows_incomplete");
    const after = analyticsObservationSchema.parse({ ...before, complete: true,
      pageControl: { clicks: control.clicks, impressions: control.impressions, aggregation: "byPage" },
      nativeControlVerification: { requestId: command.requestId, proofHash: analyticsHash(command.control),
        originalPayloadHash: command.expectedPayloadHash, verifiedAt: command.control.verifiedAt } });
    // Source, row values and row observation time remain the original values.
    // The later native control and its verification time live in the audit.
    return { kind: command.kind, date: command.date, payload: after, observedAt: saved.observedAt, complete: true };
  }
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
  if (row.kind === "ga4-pages" && row.nativeLandingProof && !nativeLandingProofMatches(row,
    value => createHash("sha256").update(value).digest("hex"))) throw new Error("invalid_native_landing_proof");
  if (row.kind === "gsc-pages" && row.nativeControlVerification) throw new Error("native_control_requires_correction");
  if (row.kind === "gsc-pages" && row.source === "browser-export" && row.complete && !nativePageProofMatches(row,
    rows => createHash("sha256").update(nativePageRowsValues(rows)).digest("hex"))) throw new Error("browser_page_completeness_unverified");
}
