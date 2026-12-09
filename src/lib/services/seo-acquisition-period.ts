import "server-only";
import { prisma } from "../prisma";
import type { DateRange } from "../seo-date-range";
import { acquisitionPeriodKind, acquisitionPeriodSchema } from "../seo-acquisition-period";
import { seoAcquisitionSites } from "../seo-earned-acquisition";
export async function readAcquisitionPeriods(range: DateRange) {
  const rows = await prisma.seoAnalyticsDay.findMany({ where: { kind: { in: seoAcquisitionSites.map(site => acquisitionPeriodKind(site.domain, range.start)) }, date: range.end, complete: true }, select: { payload: true } });
  return rows.flatMap(row => { const parsed = acquisitionPeriodSchema.safeParse(row.payload); return parsed.success && parsed.data.start === range.start && parsed.data.end === range.end ? [parsed.data] : []; });
}
