import { PageHeader } from "@/components/PageHeader";
import { ClusterDashboard } from "@/components/ClusterDashboard";
import { overviewPeriod } from "@/lib/library-overview";
import type { WorkspaceSearchParams } from "@/lib/seo-workspace-routes";

export const dynamic = "force-dynamic";
export const metadata = { title: "集群站点 · Flatkey SEO" };

export default async function Page({ searchParams }: {searchParams: Promise<WorkspaceSearchParams>}) {
  const params = await searchParams;
  let period;
  try {
    period = overviewPeriod(typeof params.planWeek === "string" ? params.planWeek : null);
  } catch {
    return <main><PageHeader active="clusters" /><p role="alert">请选择有效的周五日期。</p></main>;
  }
  return <ClusterDashboard period={period}/>;
}
