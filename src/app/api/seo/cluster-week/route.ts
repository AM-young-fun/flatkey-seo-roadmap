import { authorizeWorkflow, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { overviewDisplayPeriod, overviewPeriod } from "@/lib/library-overview";
import { clusterWeek, clusterWindow, type ClusterPlan } from "@/lib/cluster-week";
import { loadPanel } from "@/lib/services/platform-panels";
import { CLUSTER_SITES, clusterDomainForProperty } from "@/lib/seo-cluster-sites";
import { readAnalyticsEvidence } from "@/lib/seo-analytics-files";
import { analyticsStorageKind, analyticsObservationSchema, type AnalyticsObservation } from "@/lib/seo-analytics";
import { dashboardPeriods } from "@/lib/services/dashboard-periods";
import { latestColdStart } from "@/lib/cluster-cold-start";
import { clusterReporting } from "@/lib/cluster-reporting";
import { readSignal,readTrafficReports } from "@/lib/services/seo-signals";
import { loadClusterReservations } from "@/lib/services/cluster-reservations";
import { prisma } from "@/lib/prisma";
import { browserGscRows, mergeBrowserGscEvidence, readBrowserGscEvidence } from "@/lib/browser-gsc-evidence";

export const dynamic = "force-dynamic";
const kinds = ["ga4-site","gsc-site"] as const;
async function observations(range:{start:string; end:string}, local:boolean) {
  const browser = (await readBrowserGscEvidence()).filter(row => row.date >= range.start && row.date <= range.end);
  if (local) {
    const inputs = await Promise.allSettled(CLUSTER_SITES.map(site =>
      readAnalyticsEvidence(range, "all", site.domain, kinds)));
    return mergeBrowserGscEvidence(inputs.flatMap(input => input.status === "fulfilled" ? input.value : []), browser);
  }
  const records = await prisma.seoAnalyticsDay.findMany({
    where:{date:{gte:range.start,lte:range.end},
      kind:{in:CLUSTER_SITES.flatMap(site => kinds.map(kind => analyticsStorageKind(kind, "all", site.domain)))}},
    select:{kind:true,date:true,payload:true}
  });
  const database = records.flatMap((record):AnalyticsObservation[] => {
    const parsed = analyticsObservationSchema.safeParse(record.payload);
    if (!parsed.success || parsed.data.date !== record.date || parsed.data.country) return [];
    const site = clusterDomainForProperty(parsed.data.property);
    if (!site || analyticsStorageKind(parsed.data.kind, "all", site) !== record.kind) return [];
    return [parsed.data];
  });
  return mergeBrowserGscEvidence(database, browser);
}
export async function GET(request: Request) {
  try {
    const {actor, localPreview} = await authorizeWorkflow(request);
    if (actor !== "human") throw new WorkflowError("human_required", "请使用网页登录。", 403);
    const params = new URL(request.url).searchParams;
    let period;
    try {
      if (params.getAll("planWeek").length > 1) throw Error("duplicate_week");
      period = (overviewDisplayPeriod ?? overviewPeriod)(params.get("planWeek"));
    } catch { throw new WorkflowError("invalid_week","请选择有效的周五日期。",400); }
    const interval = clusterWindow(period);
    const fromDatabase=!localPreview && !!process.env.DATABASE_URL && !process.env.SEO_PLATFORM_SNAPSHOT_DIR;
    const [evidence, plans, acquisitions, review, live, baseline, aligned] = await Promise.allSettled([
      interval ? observations({start:interval.previous.start,end:interval.current.end},localPreview) : [],
      loadPanel("knowledge",localPreview),
      dashboardPeriods(localPreview,interval?[interval.current,interval.previous]:[]),
      !localPreview && period.today>=period.start
        ? readSignal(period.today<period.end?period.today:period.end,"cold-start",6) : null,
      fromDatabase ? loadClusterReservations(period.start) : null,
      fromDatabase ? readSignal(period.today,"cluster-baseline",3650) : null,
      fromDatabase && interval ? readTrafficReports(interval.previous.start,interval.current.end) : [],
    ]);
    const workflow = plans.status === "fulfilled" ?
      plans.value?.workflow as {weeks?:ClusterPlan[]; day?:string; planStatus?:string} | undefined : undefined;
    const panelPlan = workflow?.day === period.today && workflow.planStatus === "verified"
      ? workflow.weeks?.find(w=>w.start===period.start) : undefined;
    // On the database path, a failed live verification must not revive a
    // superseded task or a waitlisted ID from a cached daily panel.
    const plan = !fromDatabase ? panelPlan : live.status==="fulfilled" ? live.value??undefined : undefined;
    const dashboard = plans.status === "fulfilled" ? plans.value : null;
    const fromBrowser = interval ? browserGscRows(dashboard?.browserGsc).filter(r =>
      r.date >= interval.previous.start && r.date <= interval.current.end && clusterDomainForProperty(r.property)) : [];
    const report = clusterWeek(period,mergeBrowserGscEvidence(evidence.status === "fulfilled" ? evidence.value : [], fromBrowser), plan,
      acquisitions.status === "fulfilled" ? acquisitions.value : [],
      dashboard,baseline.status==="fulfilled" ? baseline.value : null);
    if(review.status==="fulfilled")report.channelReview=latestColdStart(report.channelReview,review.value,period);
    return Response.json(clusterReporting(report,aligned.status==="fulfilled"?aligned.value:[]),{headers:workflowHeaders});
  } catch (error) { return workflowErrorResponse(error); }
}
