import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { rollingAcquisitionRanges, shiftDay, type DateRange } from "../seo-date-range";
import { ACQUISITION_PERIOD_PREFIX, acquisitionPeriodKind, acquisitionPeriodSchema, acquisitionPeriodTotal, weeklyAcquisitionRanges, type AcquisitionPeriod } from "../seo-acquisition-period";
import { seoAcquisitionSites } from "../seo-earned-acquisition";
import { reportDayStart } from "../seo-report-time.cjs";

function validPeriod(payload: unknown) {
  const parsed = acquisitionPeriodSchema.safeParse(payload);
  if (!parsed.success) return null;
  const row = parsed.data;
  const site = seoAcquisitionSites.find(s => s.domain === row.site);
  if (!site || row.property !== site.ga4 || row.sourceTimezone !== site.ga4TimeZone ||
      row.method !== (row.sourceTimezone === row.timezone ? "native_scalar" : "source_hour_filter_scalar") ||
      Date.parse(row.intervalStart) !== Date.parse(reportDayStart(row.start)) ||
      Date.parse(row.intervalEnd) !== Date.parse(reportDayStart(shiftDay(row.end,1))) ||
      Date.parse(row.observedAt) < Date.parse(row.intervalEnd)) return null;
  return row;
}
export async function readAcquisitionPeriods(range: DateRange) {
  const rows = await prisma.seoAnalyticsDay.findMany({ where: { kind: { in: seoAcquisitionSites.map(site => acquisitionPeriodKind(site.domain, range.start)) }, date: range.end, complete: true }, select: { payload: true } });
  return rows.flatMap(row => {
    const parsed = validPeriod(row.payload);
    return parsed && parsed.start === range.start && parsed.end === range.end ? [parsed] : [];
  });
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
    const parsed = validPeriod(row.payload);
    return parsed ? [parsed] : [];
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
  const [weekly, monthly] = await Promise.allSettled([readAcquisitionPeriods(week), readAcquisitionPeriods(month)]);
  const weekRows = weekly.status === "fulfilled" ? weekly.value : [];
  const monthRows = monthly.status === "fulfilled" ? monthly.value : [];
  const coverage = (rows: AcquisitionPeriod[], status: PromiseSettledResult<unknown>["status"]) => ({
    status: status === "rejected" ? "unknown" : rows.length === 0 ? "missing" :
      acquisitionPeriodTotal(rows) ? "verified" : "partial",
    sites: seoAcquisitionSites.map(site => {
      const matches = rows.filter(row => row.site === site.domain);
      const row = matches.length === 1 ? matches[0] : null;
      return { site: site.domain, observedAt: row?.observedAt ?? null, organic: row?.organic ?? null,
        external: row?.external ?? null, owned: row?.owned ?? null };
    }),
  });
  return { week, month, weekTotal: acquisitionPeriodTotal(weekRows), monthTotal: acquisitionPeriodTotal(monthRows),
    coverage: { week: coverage(weekRows, weekly.status), month: coverage(monthRows, monthly.status) } };
}

/** Select the newest closed cutoff with both six-site windows archived. */
export async function readOverviewAcquisition(latest: string, allowEarlier = true) {
  const exact = await readAcquisitionWindows(latest);
  const requested = { week: exact.week, month: exact.month, weekTotal: exact.weekTotal,
    monthTotal: exact.monthTotal, coverage: exact.coverage };
  if (!allowEarlier || (exact.weekTotal && exact.monthTotal)) return { ...exact, requested };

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
    `).catch(() => []);
    if (!candidate || candidate.end >= before) return { ...exact, requested };
    const archived = await readAcquisitionWindows(candidate.end);
    if (archived.weekTotal && archived.monthTotal) return { ...archived, requested };
    before = candidate.end;
  }
}
