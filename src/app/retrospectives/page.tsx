import { redirect } from "next/navigation";
import { overviewPeriod } from "@/lib/library-overview";
import type { WorkspaceSearchParams } from "@/lib/seo-workspace-routes";

export default async function LegacyReport({searchParams}:{searchParams:Promise<WorkspaceSearchParams>}) {
  const params=await searchParams;
  const week=params.planWeek??(params.period==="monthly"?undefined:params.start);
  let destination="/";
  if(typeof week==="string" && /^\d{4}-\d\d-\d\d$/.test(week)){
    try { destination="/?planWeek="+overviewPeriod(week).start; } catch { /* Invalid archive links return to the current week. */ }
  }
  redirect(destination);
}
