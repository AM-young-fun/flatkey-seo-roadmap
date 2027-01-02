import {dailyTopicMap} from "@/lib/daily-topicmap";
import {goalProgress} from "@/lib/growth-goals";
import {browserDayLA} from "@/lib/cluster-reporting";
import {moduleArchive,selectObservations} from "@/lib/behavior-display";
import {trafficDisplay} from "@/lib/traffic-display";
import { readBatch } from "@/lib/services/seo-batch";
import { buildSignals } from "@/lib/overview-signals";
import { overviewSources } from "@/lib/services/overview-signals";
import {overviewForDisplay} from "@/lib/seo-signals";
import {readSignal} from "@/lib/services/seo-signals";
import {dashboardPeriods} from "@/lib/services/dashboard-periods";
import {overviewPanels} from "@/lib/services/platform-panels";
import {overviewProgress,scheduledBlog} from "@/lib/overview-progress";
import { overviewTasks } from "@/lib/directory-view";
import { workDirectory } from "@/lib/work-directory";
import {countOpportunities} from "@/lib/backlink-receipts";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { prisma } from "@/lib/prisma";
import { authorizeWorkflow, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { searchRows } from "@/lib/weekly-board";
import { analyticsObservationSchema, scopedAnalytics } from "@/lib/seo-analytics";
import { loadOverviewConversions } from "@/lib/services/overview-conversions";
import { loadOverviewLandingPages, loadOverviewPageMetrics } from "@/lib/services/overview-landing-pages";
import { latestClosedLa7DayRange, previousRange, shiftDay, validRange, type DateRange } from "@/lib/seo-date-range";
import {
  TRAFFIC_SUMMARY_KIND, TRAFFIC_SUMMARY_PERIOD, trafficSummaryDaySchema,
  trafficSummaryPeriodKind, trafficSummaryPeriodSchema,
} from "@/lib/seo-traffic-summary";
import { buildOverview, emptyDay, overviewDisplayPeriod, overviewPeriod, rollingTraffic, type Evidence, type OverviewPeriod } from "@/lib/library-overview";

import {approvedExtra, channel, current} from "../../../../../scripts/lib/flatkey-signals.cjs";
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
      if (result.success && result.data.end === date && trafficSummaryPeriodKind(result.data) === row.kind)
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
    const latestClosed = latestClosedLa7DayRange().end;
    if (params.has("rankEnd")) {
      const end = params.get("rankEnd")!;
      if ([...params].length !== 1 || !validRange({start:end,end}) || end > latestClosed || end < "2026-11-01")
        throw new WorkflowError("invalid_date", "请选择已结束的洛杉矶日期。", 400);
      const range = {start:shiftDay(end,-6),end};
      const [metrics, conversions] = await Promise.all([
        loadOverviewPageMetrics(localPreview, range), loadOverviewConversions(localPreview, range),
      ]);
      return Response.json({metrics, paths: conversions?.paths ?? []}, {headers:workflowHeaders});
    }
    let window: OverviewPeriod;
    try {
      if (params.getAll("planWeek").length > 1) throw Error("duplicate_week");
      window = (overviewDisplayPeriod ?? overviewPeriod)(params.get("planWeek"));
    } catch { throw new WorkflowError("invalid_week", "请选择有效的周五日期。", 400); }
    const trafficStart = window.trafficStart ?? window.start;
    const trafficEnd=("trafficEnd" in window && typeof window.trafficEnd==="string")?window.trafficEnd:shiftDay(trafficStart,6);
    const range = { start: shiftDay(trafficStart, -7), end: trafficEnd < window.closed ? trafficEnd : window.closed };
    const live = window.start === window.current;
    // Independent display-only evidence. Leave the fixed job's period, workflow
    // identities, formal comparisons and search/registration ledgers untouched.
    // The same LA cutoff may be captured under either of two project days.
    // Check each separately so a shifted report cannot mask the exact match.
    const latest = !localPreview && trafficStart<=range.end && range.end<=latestClosed
      ? Promise.all([2,1].map(async offset=>{
          const day=shiftDay(range.end,offset);
          if(day>window.today)return null;
          return readSignal(day,"overview").then(r=>overviewForDisplay(r,range.end)).catch(()=>null);
        })).then(rows=>rows.find(r=>r!==null)??null)
      : null;
    const goals = live && !localPreview ? readSignal(window.today, "growth-goals", 365)
      .then(row => row?.report.channel === "growth-goals" ? row.report : null)
      .catch(() => undefined) : null;
    const planSignal=localPreview?null:readSignal(window.end,"keyword-plan",13,undefined,window.start).catch(()=>null);
    const research = live && !localPreview ? readBatch(window.today).catch(()=>null) : null;
    const registration = !localPreview && trafficStart<=range.end ? readSignal(shiftDay(range.end,2),"registration",6).catch(()=>null) : null;
    const signals = window.start<=window.today && !localPreview ?
      overviewSources(window.end<window.today?window.end:window.today,window.start,live).catch(()=>null) : null;
    const trafficRange = live ? {start:shiftDay(latestClosed,-34),end:latestClosed} : range;
    const source: Evidence = { daily: new Map(), periods: [], positions: new Map() };
    const [traffic, workflow, registrations, evidence, retirements, backlinks] = await Promise.allSettled([
      window.start <= window.current && trafficRange.start <= trafficRange.end && readTraffic(trafficRange, localPreview, source),
      loadWorkflowSnapshot({ allHistory: true }, localPreview).then(snapshot => {
        const published=searchRows(snapshot,window).published;
        const week=snapshot.flatkeyWeeks?.find(w=>w.start===window.start);
        if(!week||!week.agendaVersion)return {published,snapshot};
        const now=new Date();
        const records=week.slots.flatMap(s=>!s.gpuDeferred&&s.order?[s.order]:[]);
        const orders=records.filter(o=>!o.story||current(o,now));
        const tasks=new Map(snapshot.tasks?.map(task=>[task.id,task]));
        const executable=week.slots.filter(slot=>slot.order && scheduledBlog(slot,slot.taskId?tasks.get(slot.taskId):undefined,now));
        const byChannel:Record<string,number>={};
        for(const {order} of executable)if(order)byChannel[channel(order)]=(byChannel[channel(order)]||0)+1;
        const {newTarget,refreshTarget}=week.summary;
        const target=newTarget!=null&&refreshTarget!=null?newTarget+refreshTarget:null;
        // Standalone rapid additions and tool work have separate capacity.
        const reserved=executable.filter(s=>s.kind!=="tool"&&s.lane!=="rapid").length;
        // A completed review remains held even when the event is no longer actionable.
        const {research}=week.summary;
        const readyRefresh=executable.filter(s=>s.kind==="refresh").length;
        const readyNew=executable.filter(s=>s.kind==="new"&&s.lane!=="rapid").length;
        const burst=executable.filter(s=>s.lane==="rapid").length;
        const writing={readyNew,newTarget,readyRefresh,refreshTarget,research,burst};
        return {published,snapshot,writing,editorial:{byChannel,target,reserved,blocked:orders.filter(o=>o.state==="blocked").length,held:records.filter(o=>o.state==="held").length,
          research:research??orders.filter(o=>o.state==="research").length,
          ready:executable.length,
          missing:orders.filter(o=>o.lane==="extra"&&!o.story&&!approvedExtra(o)).length,
          burst,rapidEvents:week.summary.rapidEvents??0}};
      }),
      dashboardPeriods(localPreview,trafficStart<=range.end ? [0,-7].map(offset=>
        ({start:shiftDay(trafficStart,offset),end:shiftDay(range.end,offset)})) : []),
      ...(window.start<=window.today ? overviewPanels(localPreview) : [null,null] as const),
      window.start<=window.today ? import("@/lib/services/backlinks").then(async ({weeklyBacklinks})=>
        countOpportunities(await weeklyBacklinks(localPreview),new Date(window.start+"T12:00:00+08:00"))) : null,
    ]);
    const observedRegistration=(await registration)?.report;
    if(observedRegistration?.channel==="registration"&&observedRegistration.periods[0].start===trafficStart&&
       observedRegistration.periods[0].end===range.end)source.registrationPeriods=observedRegistration.periods;
    const reg=observedRegistration?.channel==="registration"?observedRegistration.periods[0]:null;
    const registrationWindow=reg && reg.start>=trafficStart && reg.end<=range.end && reg.end<=latestClosed
      ? {start:reg.start,end:reg.end,all:reg.registrations,organic:reg.organicRegistrations}:null;
    if(registrations.status==="fulfilled")source.acquisitions=registrations.value;
    // The rolling range belongs only to Flatkey traffic, never the planning board or the six-site table.
    const rolling = live ? rollingTraffic(source, latestClosed) : null;
    const observed = trafficStart <= range.end && range.end <= latestClosed ? {start:trafficStart,end:range.end} : null;
    const fullPeriod = observed && shiftDay(observed.start,6)===observed.end;
    const archive = workflow.status === "fulfilled" ? workflow.value.snapshot : undefined;
    const [landingPages, conversions, priorConversions] = observed ? await Promise.all([
      loadOverviewLandingPages(localPreview, observed, archive?.publications, archive?.historicalImports).catch(()=>null),
      fullPeriod ? loadOverviewConversions(localPreview, observed).catch(()=>null) : null,
      fullPeriod ? loadOverviewConversions(localPreview, previousRange(observed)).catch(()=>null) : null,
    ]) : [null,null,null];
    const unavailable = [
      ...(traffic.status === "rejected" ? ["GA4 / GSC"] : []),
      ...(workflow.status === "rejected" ? ["周排期"] : []),
      ...(retirements.status === "rejected" ? ["废弃页面回收"] : []),
      ...(backlinks.status === "rejected" ? ["外链建设"] : []),
      ...(evidence.status === "rejected" ? ["博客上线核对"] : []),
    ];
    const cutoff=live?latestClosed:trafficEnd;
    const begin=live?shiftDay(cutoff,-6):trafficStart;
    // An observation can be one or two storage dates ahead of its LA end.
    // Resolve both channels independently so a missing behavior export never hides revenue.
    const observations=localPreview||cutoff>latestClosed?[]:await Promise.all((live?[2,1,0]:[2,1]).map(async offset=>{
      const day=shiftDay(cutoff,offset);
      const [modules,actions]=await Promise.all([
        readSignal(day,"module-traffic").catch(()=>null), readSignal(day,"behavior").catch(()=>null),
      ]);
      const parent=modules?.report.channel==="module-traffic"?modules.report:null;
      const record=actions?.report.channel==="behavior"?actions.report:null;
      return {record,parent};
    }));
    const {parent,behavior}=selectObservations(observations,begin,cutoff,live);
    const moduleTraffic=parent&&trafficDisplay(parent,parent.windows[0].start,parent.cutoff);
    // Use the source's own storage day to resolve its companion. An older
    // archive sits outside the selected window and cannot replace it.
    let archiveTraffic: ReturnType<typeof moduleArchive> = null;
    if (live && !localPreview && !moduleTraffic) {
      const latestModule = await readSignal(window.today,"module-traffic",7).catch(()=>null);
      const archived = latestModule?.report;
      if (archived?.channel === "module-traffic" && archived.cutoff < shiftDay(cutoff,-1) &&
          archived.cutoff >= shiftDay(cutoff,-7)) {
        const companion = await readSignal(archived.day,"behavior").catch(()=>null);
        const record = companion?.report.channel === "behavior" ? companion.report : null;
        archiveTraffic = moduleArchive([{ parent:archived, record }],cutoff);
      }
    }
    const report=(await planSignal)?.report;
    const week=archive?.flatkeyWeeks?.find(w=>w.start===window.start);
    let keywordPlan;
    if(week && report?.channel==="keyword-plan") {
      const {proposedWeek}=await import("@/lib/work-directory");
      const plan=proposedWeek(week,report);
      if(plan){
        const selected=plan.rows.filter(r=>r.keyword);
        const count=(lane:string)=>selected.filter(r=>r.lane===lane).length;
        keywordPlan={total:plan.rows.length,filled:selected.length,regular:count("regular"),extra:count("extra"),
          refresh:count("refresh"),proposed:selected.filter(r=>r.stage==="proposed").length};
      }
    }
    const goalPlan = await goals;
    if (goalPlan === undefined) unavailable.push("增长目标");
    const feed=await signals;
    if(feed)unavailable.push(...feed.missing);
    else if(live&&!localPreview)unavailable.push("近期热门话题与搜索表现");
    const knowledge = evidence.status === "fulfilled" ? evidence.value : null;
    const now = new Date();
    const progress = overviewProgress(window, archive, knowledge,
      retirements.status === "fulfilled" ? retirements.value : null,
      backlinks.status === "fulfilled" ? backlinks.value : null, now);
    if(week && progress.schedule?.dailyTopicMap) progress.schedule.dailyTopicMap=dailyTopicMap(week.start,week.slots,report);
    const tasks = live && archive && progress.schedule
      ? overviewTasks(workDirectory(archive, new Map(), window.start, now, knowledge))
      : undefined;
    return Response.json({
      goals: goalPlan ? goalProgress(goalPlan, source, latestClosed) : null,
      ...buildOverview(window, source), registrationWindow, keywordPlan, moduleTraffic, moduleArchive:archiveTraffic, behavior, browserOverview:browserDayLA(await latest,observations.flatMap(r=>r.parent?[r.parent]:[])), research:(await research)?.report ?? null, unavailable, latestClosed, rolling, landingPages, conversions,
      signals:feed?buildSignals(window,archive,evidence.status==="fulfilled"?evidence.value:null,feed):null,
      priorConversions: priorConversions ? {...priorConversions,paths:[]} : null,
      published: workflow.status === "fulfilled" && window.start <= window.today ? workflow.value.published : null,
      editorial:workflow.status==="fulfilled"?workflow.value.editorial:undefined,
      writing:workflow.status==="fulfilled"?workflow.value.writing:undefined,
      progress, tasks,
    }, { headers: workflowHeaders });
  } catch (error) { return workflowErrorResponse(error); }
}
