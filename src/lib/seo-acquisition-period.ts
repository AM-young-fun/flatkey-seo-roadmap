import { z } from "zod";
import { validRange, shiftDay, type DateRange } from "./seo-date-range";
import { seoAcquisitionSites } from "./seo-earned-acquisition";
const count = z.number().int().nonnegative();
export const acquisitionPeriodSchema = z.object({
  site: z.string(), property: z.string(), sourceTimezone: z.string(), timezone: z.literal("America/Los_Angeles"),
  start: z.iso.date(), end: z.iso.date(), intervalStart: z.iso.datetime(), intervalEnd: z.iso.datetime(), observedAt: z.iso.datetime(),
  scope: z.literal("seo-earned-sessions-v2"), registrationScope: z.literal("property-distinct-first-user-v1"), method: z.enum(["native_scalar", "source_hour_filter_scalar"]),
  organic: count, external: count, owned: count,
  users: count.nullable(), registrations: count.nullable(), organicRegistrations: count.nullable(),
  daily: z.array(z.object({ date: z.iso.date(), organic: count, external: count, owned: count }).strict()).optional(),
  references: z.array(z.string()).min(3), complete: z.literal(true),
}).strict().refine(row => validRange(row) && Date.parse(row.intervalEnd) > Date.parse(row.intervalStart))
.refine(row => !row.daily || row.daily.length === (Date.parse(row.end) - Date.parse(row.start)) / 86400000 + 1 && row.daily.every((day, index) => day.date === shiftDay(row.start, index)));
export type AcquisitionPeriod = z.infer<typeof acquisitionPeriodSchema>;
export const ACQUISITION_PERIOD_PREFIX = "ga4-seo-earned-period-v2:";
export const acquisitionPeriodKind = (site: string, start: string) => `${ACQUISITION_PERIOD_PREFIX}${site}:${start}`;
export function acquisitionPeriodTotal(rows: AcquisitionPeriod[]) {
  if (rows.length !== seoAcquisitionSites.length || new Set(rows.map(row => row.site)).size !== rows.length || new Set(rows.map(row => `${row.start}:${row.end}:${row.timezone}`)).size !== 1) return null;
  const exact = seoAcquisitionSites.map(site => rows.find(row => row.site === site.domain && row.complete));
  if (exact.some(row => !row)) return null;
  const sum = (key: "organic" | "external" | "owned") => exact.reduce((n, row) => n + row![key], 0);
  const organic = sum("organic"), external = sum("external"), owned = sum("owned");
  return { organic, external, owned, referrals: external + owned, sessions: organic + external + owned };
}

export function weeklyAcquisitionRanges(end: string): DateRange[] {
  const lastSaturday = shiftDay(end, -((new Date(end).getUTCDay() + 1) % 7));
  return Array.from({ length: 8 }, (_, index) => {
    const weekEnd = shiftDay(lastSaturday, (index - 7) * 7);
    return { start: shiftDay(weekEnd, -6), end: weekEnd };
  });
}
