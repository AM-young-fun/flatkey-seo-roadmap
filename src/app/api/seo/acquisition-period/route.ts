import { prisma } from "@/lib/prisma";
import { authorizeAnalyticsRead, privateAnalyticsHeaders as headers } from "@/lib/seo-analytics-access";
import { authenticateImportToken } from "@/lib/services/import-tokens";
import { readWorkflowBody, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { acquisitionPeriodSchema, acquisitionPeriodKind, acquisitionPeriodTotal } from "@/lib/seo-acquisition-period";
import { readAcquisitionPeriods, readWeeklyAcquisitionTrend } from "@/lib/services/seo-acquisition-period";
import { seoAcquisitionSites } from "@/lib/seo-earned-acquisition";
import { latestClosedLa7DayRange, validRange } from "@/lib/seo-date-range";
import { reportDayStart } from "@/lib/seo-report-time.cjs";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers });
export async function GET(request: Request) {
  try {
    if (!await authenticateImportToken(request) && !await authorizeAnalyticsRead(request)) return json({ message: "请先登录" }, 401);
    const params = new URL(request.url).searchParams;
    const end = params.get("end") ?? "";
    if (params.get("view") === "weekly-trend") {
      if (!validRange({ start: end, end }) || end > latestClosedLa7DayRange().end) return json({ message: "Invalid cutoff" }, 400);
      return json({ weeks: await readWeeklyAcquisitionTrend(end) });
    }
    const range = { start: params.get("start") ?? "", end };
    if (!validRange(range) || Date.parse(range.end) - Date.parse(range.start) > 89 * 86400000) return json({ message: "Invalid range" }, 400);
    const sites = await readAcquisitionPeriods(range);
    return json({ ...range, timezone: "America/Los_Angeles", scope: "seo-earned-sessions-v2", sites, total: acquisitionPeriodTotal(sites), missingSites: seoAcquisitionSites.filter(site => !sites.some(row => row.site === site.domain)).map(site => site.domain) });
  } catch (error) { return workflowErrorResponse(error); }
}
export async function POST(request: Request) {
  try {
    if (request.headers.has("origin") || !await authenticateImportToken(request)) return json({ message: "需要原采集凭据" }, 403);
    const row = acquisitionPeriodSchema.parse(await readWorkflowBody(request, 32768));
    const site = seoAcquisitionSites.find(site => site.domain === row.site);
    if (!site || site.ga4 !== row.property || site.ga4TimeZone !== row.sourceTimezone || Date.parse(row.observedAt) > Date.now() || row.intervalStart !== reportDayStart(row.start) || row.intervalEnd !== reportDayStart(new Date(Date.parse(row.end) + 86400000).toISOString().slice(0, 10)) || row.intervalEnd > row.observedAt) return json({ message: "Source identity or interval mismatch" }, 422);
    const kind = acquisitionPeriodKind(row.site, row.start), date = row.end;
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${kind}))`;
      const where = { kind_date: { kind, date } }, before = await tx.seoAnalyticsDay.findUnique({ where, select: { observedAt: true } });
      const observedAt = new Date(row.observedAt);
      if (!before || before.observedAt < observedAt) await tx.seoAnalyticsDay.upsert({ where, create: { kind, date, observedAt, complete: true, payload: row }, update: { observedAt, complete: true, payload: row } });
    });
    return json({ site: row.site, start: row.start, end: row.end, stored: true });
  } catch (error) { return workflowErrorResponse(error); }
}
