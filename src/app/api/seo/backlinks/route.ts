import { BacklinkError } from "@/lib/backlinks";
import { authorizeWorkflow, readWorkflowBody, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { backlinkWorkspace } from "@/lib/services/backlinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function respond(request: Request, write: boolean) {
  try {
    if (request.headers.has("authorization")) {
      throw new WorkflowError("human_required", "外链台账仅接受网页登录。", 403);
    }
    const { actor, localPreview } = await authorizeWorkflow(request, write);
    if (actor !== "human" || (process.env.NODE_ENV === "development" && !localPreview)
      || (write && process.env.VERCEL_ENV === "preview")) {
      throw new WorkflowError("backlinks_forbidden", "该环境不能操作正式外链台账。", 403);
    }
    const input = write ? await readWorkflowBody(request, 128 * 1024) : undefined;
    return Response.json(await backlinkWorkspace(localPreview, input, new URL(request.url).searchParams.get("compact")==="1"), { headers: workflowHeaders });
  } catch (error) {
    if (error instanceof BacklinkError) {
      return Response.json({ message: error.message }, { status: error.status, headers: workflowHeaders });
    }
    return workflowErrorResponse(error);
  }
}

export function GET(request: Request) { return respond(request, false); }
export function POST(request: Request) { return respond(request, true); }
