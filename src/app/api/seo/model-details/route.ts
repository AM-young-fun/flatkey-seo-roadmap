import { authorizeWorkflow, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { readModelDetails } from "@/lib/services/model-details";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { actor, localPreview } = await authorizeWorkflow(request);
    if (actor !== "human") return Response.json({ error: "human_required" }, { status: 403, headers: workflowHeaders });
    return Response.json(await readModelDetails(localPreview), { headers: workflowHeaders });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}
