import { z } from "zod";
import { GA4_REGISTRATION_METRIC } from "./ga4-host-scope";
import { growthWebsitePageUrl } from "./growth-live-page";
import { shiftDay } from "./seo-date-range";

export const ORGANIC_PATH_LIMIT = 400;

// Only retain public content routes. Drop query strings and identifiers by
// rejecting the entire row, never by attributing it to a different path.
export function publicLandingPath(path: string) {
  if (path.length > 240 || !/^\/(?:[a-z0-9][a-z0-9_.-]*(?:\/[a-z0-9][a-z0-9_.-]*)*\/?)?$/u.test(path)) return false;
  if (/(?:[a-f0-9]{20,}|\d{9,}|[a-z0-9]{32,}|(?:sk|pk|fk-ak)-[\w-]{8,}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-)/u.test(path)) return false;
  const route = path.replace(/^\/(?:en|zh|es|fr|pt|ru|ja|vi|de|id)(?:\/|$)/u, "/");
  const parts = route.split("/").filter(Boolean);
  if (parts.some(part => /^(?:private|profile|user|users|session|token|reset|oauth|password|invite|checkout|settings|dashboard|workspace|callback|logout)$/u.test(part))) return false;
  if (!growthWebsitePageUrl("https://flatkey.ai" + path, "flatkey.ai")) return false;
  if (parts.length === 1 && /^(?:[a-z0-9-]+-(?:api|alternative)|about|careers|contact|cli|ai-infrastructure-platform|gateway|openai-compatible|status|terms|privacy|refund-policy|sla)$/u.test(parts[0])) return true;
  return !parts.length || /^(?:blog|models|prompts|tools|compute|pricing|providers|rankings|error-library|usecases|use-cases?|docs|collections|compare|playground)$/u.test(parts[0]) && parts.length <= 4;
}

const count = z.number().int().nonnegative().safe();
const rate = z.number().min(0).max(1).nullable();
const stamp = z.iso.datetime();
type RateRow = { users: number; registrations: number | null; registrationRate: number | null };
const expectedRate = (row: RateRow) => !row.users || row.registrations === null ? null : row.registrations / row.users;
function validRate(row: RateRow) {
  if (row.registrations !== null && row.registrations > row.users) return false;
  const expected = expectedRate(row);
  return expected === null ? row.registrationRate === null :
    row.registrationRate !== null && Math.abs(row.registrationRate - expected) <= Number.EPSILON;
}
// Restore the exact ratio from integer counts after a JSONB round trip.
const canonicalRate = <T extends RateRow>(row: T) => ({ ...row, registrationRate: expectedRate(row) });
const pathRow = z.object({
  path: z.string().refine(publicLandingPath), users: count, registrations: count.nullable(), registrationRate: rate,
}).strict().refine(validRate).transform(canonicalRate);

export const organicPerformanceSchema = z.object({
  start: z.iso.date(), end: z.iso.date(), observedAt: stamp,
  pathScope: z.literal("landingPage-across-entry-hosts-v1"),
  organicPeriod: z.object({
    users: count, registrations: count, registrationRate: rate, observedAt: stamp,
    registrationEvent: z.literal(GA4_REGISTRATION_METRIC),
  }).strict().refine(validRate).transform(canonicalRate).nullable(),
  paths: z.array(pathRow).max(ORGANIC_PATH_LIMIT),
  payment: z.object({
    payers: count.nullable(), transactions: count.nullable(), revenue: z.number().finite().nonnegative().nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
  }).strict().refine(p => (p.currency === null) === (p.revenue === null) &&
    (p.revenue !== null || p.payers !== null || p.transactions !== null)).nullable(),
}).strict().refine(row => {
  const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  return shiftDay(row.start, 6) === row.end && row.end < la.format(new Date(row.observedAt)) &&
    Date.parse(row.observedAt) <= Date.now() + 300_000 &&
    (!row.organicPeriod || row.end < la.format(new Date(row.organicPeriod.observedAt)) &&
      Date.parse(row.organicPeriod.observedAt) <= Date.parse(row.observedAt)) &&
    new Set(row.paths.map(p => p.path)).size === row.paths.length &&
    Boolean(row.organicPeriod || row.paths.length || row.payment);
});
export type OrganicPerformance = z.infer<typeof organicPerformanceSchema>;
