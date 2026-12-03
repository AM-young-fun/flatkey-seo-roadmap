import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeAnalyticsRead, privateAnalyticsHeaders as headers } from "@/lib/seo-analytics-access";
import { shiftDay, validRange } from "@/lib/seo-date-range";
import { seoAcquisitionDaySchema, seoAcquisitionKind, seoAcquisitionSites } from "@/lib/seo-earned-acquisition";
import { readWorkflowBody, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { authenticateImportToken } from "@/lib/services/import-tokens";

export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers });
const incoming = z.object({ site: z.string(), days: z.array(seoAcquisitionDaySchema).min(1).max(90) }).strict();

export async function GET(request: Request) {
  try {
    if (!await authenticateImportToken(request) && !await authorizeAnalyticsRead(request)) return json({ message: "请先登录" }, 401);
    const params = new URL(request.url).searchParams;
    const range = { start: params.get("start") ?? "", end: params.get("end") ?? "" };
    if (!validRange(range) || range.end > new Date().toISOString().slice(0, 10) || range.end > shiftDay(range.start, 365)) {
      return json({ message: "请选择 366 天内的有效日期" }, 400);
    }
    const requested = params.get("site");
    const sites = seoAcquisitionSites.filter(site => !requested || requested === site.domain);
    if (!sites.length) return json({ message: "没有对应的站点" }, 400);
    const rows = await prisma.seoAnalyticsDay.findMany({
      where: { kind: { in: sites.map(site => seoAcquisitionKind(site.domain)) }, date: { gte: range.start, lte: range.end }, complete: true },
      orderBy: { date: "asc" },
      select: { kind: true, date: true, payload: true },
    });
    return json({ ...range, sites: sites.map(site => ({
      domain: site.domain,
      name: site.name,
      timezone: site.ga4TimeZone,
      daily: rows.flatMap(row => {
        if (row.kind !== seoAcquisitionKind(site.domain)) return [];
        const parsed = seoAcquisitionDaySchema.safeParse(row.payload);
        return parsed.success && parsed.data.date === row.date ? [parsed.data] : [];
      }),
    })) });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.has("origin") || !await authenticateImportToken(request)) return json({ message: "需要原采集凭据" }, 403);
    const input = incoming.parse(await readWorkflowBody(request, 32_768));
    const site = seoAcquisitionSites.find(site => site.domain === input.site);
    if (!site) return json({ message: "没有对应的站点" }, 400);
    if (new Set(input.days.map(day => day.date)).size !== input.days.length) return json({ message: "存在重复统计日" }, 400);
    const now = Date.now();
    const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: site.ga4TimeZone });
    if (input.days.some(day => {
      const observed = new Date(day.observedAt);
      const cohortObserved = day.organicRegistration ? new Date(day.organicRegistration.observedAt) : null;
      return observed.getTime() > now || day.date >= calendar.format(observed) ||
        Boolean(cohortObserved && (cohortObserved > observed || day.date >= calendar.format(cohortObserved)));
    })) return json({ message: "来源日期未闭合或观测时间无效" }, 422);
    const kind = seoAcquisitionKind(site.domain);
    const stored = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${kind}))`;
      let updated = 0;
      for (const day of input.days) {
        const key = { kind, date: day.date };
        const where = { kind_date: key };
        const before = await tx.seoAnalyticsDay.findUnique({ where, select: { observedAt: true, payload: true } });
        const observedAt = new Date(day.observedAt);
        if (before && before.observedAt >= observedAt) continue;
        const previous = seoAcquisitionDaySchema.safeParse(before?.payload);
        const retainedRegistration = previous.success ? previous.data.organicRegistration : undefined;
        const incomingRegistration = day.organicRegistration;
        const organicRegistration = incomingRegistration && (!retainedRegistration ||
          incomingRegistration.observedAt > retainedRegistration.observedAt) ? incomingRegistration : retainedRegistration;
        const payload = organicRegistration ? { ...day, organicRegistration } : day;
        const data = { payload, complete: true, observedAt };
        await tx.seoAnalyticsDay.upsert({ where, create: { ...key, ...data }, update: data });
        updated++;
      }
      return updated;
    }, { timeout: 20_000 });
    return json({ site: site.domain, stored });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}
