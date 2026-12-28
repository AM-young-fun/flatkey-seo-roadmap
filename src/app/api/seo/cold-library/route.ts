import { authorizeWorkflow, workflowHeaders, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { readColdLibrary } from "@/lib/services/cold-library";
import { readColdValuation } from "@/lib/services/cold-valuation";
import { coldValuationCard } from "@/lib/cold-valuation";
import { readColdCard } from "@/lib/services/cold-valuation";
import { readSiteDashboards } from "@/lib/services/cold-site-dashboard";
import { dashboardControls } from "@/lib/services/cold-site-controls";
import { latestSessionCard } from "@/lib/services/cold-site-attribution";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request) {
  try {
    const {actor,localPreview}=await authorizeWorkflow(request);
    if(actor!=="human"||request.headers.has("authorization"))
      return Response.json({code:"session_required"},{status:403,headers:workflowHeaders});
    if (localPreview) return Response.json({record:null,valuation:null},{headers:workflowHeaders});
    const [record, report] = await Promise.all([readColdLibrary(), readColdValuation().catch(() => null)]);
    const valuation = report ? await readColdCard(report).catch(() => coldValuationCard(report)) : null;
    const reviews = await readSiteDashboards(record?.report);
    const [controls, sessions] = await Promise.all([
      dashboardControls(reviews).catch(() => []),
      Promise.all(reviews.map(r=>latestSessionCard(r.site).catch(()=>null))),
    ]);
    return Response.json({record,valuation,reviews,controls,sessions:sessions.filter(Boolean)},{headers:workflowHeaders});
  }catch(error){return workflowErrorResponse(error);}
}
