import { authorizeWorkflow, readWorkflowBody, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { appendWorkflowRunEvidence } from "@/lib/services/seo-workflow";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await authorizeWorkflow(request, true);
    const result = await appendWorkflowRunEvidence(await readWorkflowBody(request), auth.actor, auth.localPreview);
    return Response.json(result, { headers: workflowHeaders });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}
