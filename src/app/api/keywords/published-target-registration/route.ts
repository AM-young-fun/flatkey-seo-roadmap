import { publishedTargetRegistrationSchema } from "@/lib/published-target-registration";
import { authorizeWorkflow, readWorkflowBody, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { displayDataChanged } from "@/lib/services/display-change";
import { registerPublishedTargets } from "@/lib/services/published-target-registration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function POST(request: Request) {
  try {
    const auth = await authorizeWorkflow(request, true);
    if (auth.actor !== "human" || auth.localPreview) {
      throw new WorkflowError("published_target_human_required", "旧文原词登记须由已登录用户在同源管理页审核", 403);
    }
    const command = publishedTargetRegistrationSchema.parse(await readWorkflowBody(request, 128 * 1024));
    const result = await registerPublishedTargets(command);
    if (result.status === "APPLIED" && !result.replay) await displayDataChanged();
    return Response.json(result, { headers: workflowHeaders });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}
