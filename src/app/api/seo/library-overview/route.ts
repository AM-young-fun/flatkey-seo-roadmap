import {dashboardPeriods} from "@/lib/services/dashboard-periods";
import {loadPanel} from "@/lib/services/platform-panels";
import {pendingBlogReadbacks} from "@/lib/blog-readback";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { KIND, validateDay } from "../../../../../scripts/lib/keyword-day.cjs";
import { prisma } from "@/lib/prisma";
import { authorizeWorkflow, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { searchRows } from "@/lib/weekly-board";
import { rangeDays, analyticsObservationSchema, scopedAnalytics } from "@/lib/seo-analytics";
import { shiftDay, type DateRange } from "@/lib/seo-date-range";
import {
  TRAFFIC_SUMMARY_KIND, TRAFFIC_SUMMARY_PERIOD, trafficSummaryDaySchema,
  trafficSummaryPeriodKind, trafficSummaryPeriodSchema,
} from "@/lib/seo-traffic-summary";
import { buildOverview, emptyDay, overviewPeriod, type Evidence, type OverviewPeriod } from "@/lib/library-overview";

import {channel, current} from "../../../../../scripts/lib/flatkey-signals.cjs";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function previewFile(path: string): Promise<unknown> {
  if (!isAbsolute(path)) throw Error("invalid_preview");
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function readQueries(range: DateRange, local: boolean, source: Evidence) {
  const rows = local ? await Promise.all(rangeDays(range).map(async date => ({
    date, payload: await previewFile(join(process.env.SEO_KEYWORD_LIBRARY_DIR ||
      join(process.cwd(), ".local", "seo-rank-loop", "keyword-library"), "days", date + ".json")),
  }))) : await prisma.$queryRaw<{ date: string; payload: string }[]>`
    SELECT date, payload::text AS payload FROM "SeoAnalyticsDay"
    WHERE kind = ${KIND} AND complete AND date >= ${range.start} AND date <= ${range.end}
  `;
  for (const row of rows) {
    if (row.payload === null) continue;
    const day = validateDay(local ? row.payload : JSON.parse(row.payload as string));
    if (day.date !== row.date) throw Error("date_mismatch");
    source.keywords.set(day.date, day.byProperty.rows);
  }
}

async function previewTraffic(range: DateRange) {
  const root = process.env.SEO_WORKFLOW_PREVIEW_DIR || join(process.cwd(), ".local", "seo-workflow");
  const archives = await Promise.all(["traffic-days.json", "traffic-periods.json", "gsc-days.json"]
    .map(name => previewFile(join(root, name))));
  return archives.flatMap(records => {
    if (!Array.isArray(records)) return [];
    return records.flatMap(payload => {
      const period = payload.kind === TRAFFIC_SUMMARY_PERIOD;
      const date = period ? payload.end : payload.date;
      if (date < range.start || date > range.end) return [];
      return [{ date, kind: period ? trafficSummaryPeriodKind(payload) : payload.kind, payload }];
    });
  });
}

async function readTraffic(range: DateRange, local: boolean, source: Evidence) {
  const kinds = [TRAFFIC_SUMMARY_KIND, "ga4-site", "gsc-site",
    ...Array.from({length: 7}, (_, i) => TRAFFIC_SUMMARY_PERIOD + ":" + (i + 1))];
  const rows = local ? await previewTraffic(range) : await prisma.seoAnalyticsDay.findMany({
    where: { date: { gte: range.start, lte: range.end }, kind: { in: kinds } },
    select: { kind: true, date: true, payload: true },
  });
  for (const row of rows) {
    const date = row.date;
    if (row.kind.startsWith(TRAFFIC_SUMMARY_PERIOD + ":")) {
      const result = trafficSummaryPeriodSchema.safeParse(row.payload);
      if (result.success && result.data.end === date && trafficSummaryPeriodKind(result.data) === row.kind &&
        result.data.totalSessions && result.data.organicSessions && result.data.totalRegistrations && result.data.organicRegistrations)
        source.periods.push(result.data);
      continue;
    }
    const daily = source.daily.get(date) ?? emptyDay();
    if (row.kind === TRAFFIC_SUMMARY_KIND) {
      const result = trafficSummaryDaySchema.safeParse(row.payload);
      if (!result.success || result.data.date !== date) continue;
      const site = result.data.site;
      // Keep each proven metric even if an unrelated field is incomplete.
      daily.organicSessions = site.organicSessions?.value ?? daily.organicSessions;
      daily.totalSessions = site.totalSessions?.value ?? null;
      daily.organicRegistrations = site.organicRegistrations?.value ?? null;
      daily.totalRegistrations = site.totalRegistrations?.value ?? null;
    } else {
      const result = analyticsObservationSchema.safeParse(row.payload);
      if (!result.success || result.data.date !== date || result.data.kind !== row.kind ||
        (result.data.country ?? "all") !== "all") continue;
      const [entry] = scopedAnalytics([result.data]);
      // Only verified site-wide sessions can fill legacy days. Registration
      // attribution is different, and query exports cannot replace site totals.
      if (entry?.kind === "ga4-site" && entry.property === "541304395" && entry.sessions !== null) daily.organicSessions ??= entry.sessions;
      if (entry?.kind === "gsc-site" && entry.property === "sc-domain:flatkey.ai" && entry.complete) {
        daily.clicks = entry.clicks;
        daily.impressions = entry.impressions;
        source.positions?.set(date,entry.position);
      }
    }
    source.daily.set(date, daily);
  }
}

export async function GET(request: Request) {
  try {
    if (request.headers.has("authorization")) throw new WorkflowError("human_required", "请使用网页登录。", 403);
    const { actor, localPreview } = await authorizeWorkflow(request);
    if (actor !== "human" || process.env.NODE_ENV === "development" && !localPreview)
      throw new WorkflowError("human_required", "请使用网页登录。", 403);
    const params = new URL(request.url).searchParams;
    let window: OverviewPeriod;
    try {
      if (params.getAll("planWeek").length > 1) throw Error("duplicate_week");
      window = overviewPeriod(params.get("planWeek"));
    } catch { throw new WorkflowError("invalid_week", "请选择有效的周五日期。", 400); }
    const range = { start: shiftDay(window.start, -7), end: window.end < window.closed ? window.end : window.closed };
    const trafficRange = window.start === window.current ? { ...range, start: shiftDay(window.start, -14) } : range;
    const source: Evidence = { daily: new Map(), periods: [], keywords: new Map(), positions: new Map() };
    const [traffic, keywords, workflow, registrations, evidence] = await Promise.allSettled([
      window.start <= window.current && trafficRange.start <= trafficRange.end && readTraffic(trafficRange, localPreview, source),
      window.start <= window.closed && range.start <= range.end && readQueries(range, localPreview, source),
      loadWorkflowSnapshot({ allHistory: true }, localPreview).then(snapshot => {
        const published=searchRows(snapshot,window).published;
        const week=snapshot.flatkeyWeeks?.find(w=>w.start===window.start);
        if(!week||!week.agendaVersion)return {published,snapshot};
        const now=new Date();
        const records=week.slots.flatMap(s=>!s.gpuDeferred&&s.order?[s.order]:[]);
        const orders=records.filter(o=>!o.story||current(o,now));
        const byChannel:Record<string,number>={};
        for(const o of orders)byChannel[channel(o)]=(byChannel[channel(o)]||0)+1;
        const {newTarget,refreshTarget}=week.summary;
        const target=newTarget!=null&&refreshTarget!=null?newTarget+refreshTarget:null;
        // Standalone rapid additions and tool work have separate capacity.
        const reserved=week.slots.filter(s=>!s.gpuDeferred && s.kind!=="tool" && s.lane!=="rapid" &&
          (s.order ? orders.includes(s.order) : !!s.taskId)).length;
        // A completed review remains held even when the event is no longer actionable.
        return {published,snapshot,editorial:{byChannel,target,reserved,blocked:orders.filter(o=>o.state==="blocked").length,held:records.filter(o=>o.state==="held").length,
          research:orders.filter(o=>o.state==="research").length,
          ready:orders.filter(o=>o.state==="assigned"||o.state==="drafting"||o.state==="review").filter(o=>!o.story||current(o,now)).length,
          missing:orders.filter(o=>o.lane==="extra"&&!o.story).length,
          burst:week.summary.burst??0,rapidEvents:week.summary.rapidEvents??0}};
      }),
      dashboardPeriods(localPreview,window.start<=range.end ? [0,-7].map(offset=>
        ({start:shiftDay(window.start,offset),end:shiftDay(range.end,offset)})) : []),
      window.start<=window.today ? loadPanel("knowledge",localPreview) : null,
    ]);
    if(registrations.status==="fulfilled")source.acquisitions=registrations.value;
    if (traffic.status === "rejected" && keywords.status === "rejected") throw traffic.reason;
    const unavailable = [
      ...(traffic.status === "rejected" ? ["GA4 / GSC"] : []),
      ...(keywords.status === "rejected" ? ["GSC Web"] : []),
      ...(workflow.status === "rejected" ? ["实际上线"] : []),
      ...(evidence.status === "rejected" ? ["博客上线核对"] : []),
    ];
    return Response.json({
      ...buildOverview(window, source), unavailable,
      published: workflow.status === "fulfilled" && window.start <= window.today ? workflow.value.published : null,
      editorial:workflow.status==="fulfilled"?workflow.value.editorial:undefined,
      blogReadback:workflow.status==="fulfilled" && evidence.status==="fulfilled"
        ? pendingBlogReadbacks(evidence.value?.blogReadback,workflow.value.snapshot,window) : undefined,
    }, { headers: workflowHeaders });
  } catch (error) { return workflowErrorResponse(error); }
}
