import { seoToday, workWeekDateRange } from "@/lib/seo-date-range";
import { WorkDirectory } from "@/components/WorkDirectory";
import { SeoWorkWorkspace } from "@/components/SeoWorkWorkspace";
import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import { redirect } from "next/navigation";
import { executionViewRoutes, workspaceRedirectHref, type WorkspaceSearchParams } from "@/lib/seo-workspace-routes";

export const metadata = { title: "工作任务 · Flatkey SEO" };

const formerPanels: Record<string, string> = {
  deliveries: "/deliveries",
  approvals: "/approvals",
  priority: "/opportunities?view=priority",
  "published-traffic": "/optimization-effects",
  traffic: "/",
  runs: "/automations",
};

export default async function Page({ searchParams }: { searchParams: Promise<WorkspaceSearchParams> }) {
  const { panel, ...params } = await searchParams;
  if (params.view === "hotspots" || params.view === "followups") redirect(params.view === "hotspots" ? "/results?view=hot" : "/results?view=work");
  if (typeof panel === "string" && Object.hasOwn(formerPanels, panel)) {
    redirect(workspaceRedirectHref(formerPanels[panel], params));
  }
  if (params.new === "1") {
    const query = new URLSearchParams({ view: "new" });
    for (const key of ["keyword", "targetUrl", "language", "site"]) {
      const value = params[key];
      if (typeof value === "string") query.set(key, value);
    }
    redirect("/opportunities?" + query.toString());
  }
  const destination = typeof params.tab === "string" && Object.hasOwn(executionViewRoutes, params.tab)
    ? executionViewRoutes[params.tab as keyof typeof executionViewRoutes] : undefined;
  if (destination) redirect(workspaceRedirectHref(destination, params));

  const legacy = panel || ["view", "tab", "new", "week", "country", "site", "business", "language", "taskType", "status", "q", "range", "rangeStart", "rangeEnd", "page"].some(key => params[key]);
  if (!legacy) return <WorkDirectory view="work" planWeek={typeof params.planWeek === "string" ? params.planWeek : workWeekDateRange(seoToday()).start} />;
  return <WorkspaceFrame active="work" title="工作任务"><SeoWorkWorkspace framed /></WorkspaceFrame>;
}
