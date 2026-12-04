import "server-only";
import { prisma } from "@/lib/prisma";
import type { DateRange } from "../seo-date-range";
import { seoAcquisitionDaySchema, seoAcquisitionKind, seoAcquisitionSites } from "../seo-earned-acquisition";

export async function readSeoAcquisitionSites(range: Pick<DateRange, "end"> & Partial<Pick<DateRange, "start">>,
  sites: readonly (typeof seoAcquisitionSites)[number][] = seoAcquisitionSites) {
  const rows = await prisma.seoAnalyticsDay.findMany({
    where: { kind: { in: sites.map(site => seoAcquisitionKind(site.domain)) }, date: { gte: range.start, lte: range.end }, complete: true },
    orderBy: { date: "asc" },
    select: { kind: true, date: true, payload: true },
  });
  return sites.map(site => ({
    domain: site.domain,
    name: site.name,
    timezone: site.ga4TimeZone,
    daily: rows.flatMap(row => {
      if (row.kind !== seoAcquisitionKind(site.domain)) return [];
      const parsed = seoAcquisitionDaySchema.safeParse(row.payload);
      return parsed.success && parsed.data.date === row.date ? [parsed.data] : [];
    }),
  }));
}
