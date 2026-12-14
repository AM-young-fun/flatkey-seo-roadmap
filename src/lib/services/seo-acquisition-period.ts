import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { rollingAcquisitionRanges, type DateRange } from "../seo-date-range";
import { ACQUISITION_PERIOD_PREFIX, acquisitionPeriodKind, acquisitionPeriodSchema, acquisitionPeriodTotal, weeklyAcquisitionRanges } from "../seo-acquisition-period";
import { seoAcquisitionSites } from "../seo-earned-acquisition";
export async function readAcquisitionPeriods(range: DateRange) {
  const rows = await prisma.seoAnalyticsDay.findMany({ where: { kind: { in: seoAcquisitionSites.map(site => acquisitionPeriodKind(site.domain, range.start)) }, date: range.end, complete: true }, select: { payload: true } });
  return rows.flatMap(row => { const parsed = acquisitionPeriodSchema.safeParse(row.payload); return parsed.success && parsed.data.start === range.start && parsed.data.end === range.end ? [parsed.data] : []; });
}

/** Each point uses the exact same seven-day GA4 rollup as the comparison table. */
export async function readWeeklyAcquisitionTrend(end: string) {
  const ranges = weeklyAcquisitionRanges(end);
  const rows = await prisma.seoAnalyticsDay.findMany({
    where: { complete: true, OR: ranges.map(range => ({
      date: range.end,
      kind: { in: seoAcquisitionSites.map(site => acquisitionPeriodKind(site.domain, range.start)) },
    })) },
    select: { payload: true },
  });
  const periods = rows.flatMap(row => {
    const parsed = acquisitionPeriodSchema.safeParse(row.payload);
    return parsed.success ? [parsed.data] : [];
  });
  return ranges.map(range => ({
    ...range,
    sessions: acquisitionPeriodTotal(periods.filter(period => period.start === range.start && period.end === range.end))?.sessions ?? null,
  }));
}

async function readAcquisitionWindows(end: string) {
  const ranges = rollingAcquisitionRanges(end);
  const week = ranges.week.current;
  const month = ranges.month.current;
  const [weekRows, monthRows] = await Promise.all([readAcquisitionPeriods(week), readAcquisitionPeriods(month)]);
  return { week, month, weekTotal: acquisitionPeriodTotal(weekRows), monthTotal: acquisitionPeriodTotal(monthRows) };
}

/** Select the newest closed cutoff with both six-site windows archived. */
export async function readOverviewAcquisition(latest: string, allowEarlier = true) {
  const exact = await readAcquisitionWindows(latest);
  if (!allowEarlier || (exact.weekTotal && exact.monthTotal)) return exact;

  let before = latest;
  while (true) {
    const [candidate] = await prisma.$queryRaw<{ end: string }[]>(Prisma.sql`
      SELECT "date" AS "end"
      FROM "SeoAnalyticsDay"
      WHERE complete AND "date" < ${before} AND kind LIKE ${ACQUISITION_PERIOD_PREFIX + "%"}
        AND split_part(kind, ':', 2) IN (${Prisma.join(seoAcquisitionSites.map(site => site.domain))})
        AND kind IN (
          ${ACQUISITION_PERIOD_PREFIX} || split_part(kind, ':', 2) || ':' || to_char("date"::date - 6, 'YYYY-MM-DD'),
          ${ACQUISITION_PERIOD_PREFIX} || split_part(kind, ':', 2) || ':' || to_char("date"::date - 29, 'YYYY-MM-DD')
        )
      GROUP BY "date"
      HAVING count(*) = ${2 * seoAcquisitionSites.length}
      ORDER BY "date" DESC LIMIT 1
    `);
    if (!candidate) return exact;
    const archived = await readAcquisitionWindows(candidate.end);
    if (archived.weekTotal && archived.monthTotal) return archived;
    before = candidate.end;
  }
}
