import { seoLoopCommandSchema } from "@/lib/seo-loop";
import { authorizeWorkflow, readWorkflowBody, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { listSeoLoop, updateSeoLoop } from "@/lib/services/seo-loop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function respond(request: Request, write: boolean) {
  try {
    const { actor, localPreview } = await authorizeWorkflow(request, write);
    if ((actor === "human" && (request.headers.has("authorization")
      || ![null, "same-origin", "none"].includes(request.headers.get("sec-fetch-site"))))
      || (process.env.NODE_ENV === "development" && !localPreview)
      || (write && process.env.VERCEL_ENV === "preview")) {
      throw new WorkflowError("loop_forbidden", "请求来源或环境无效", 403);
    }
    const params = new URL(request.url).searchParams;
    if (!write) {
      const view = params.get("count") === "1" ? "count" : params.get("rankings") === "1" ? "rankings"
        : params.get("archive") === "1" ? "archive" : "reports";
      return Response.json(await listSeoLoop(localPreview, view), { headers: workflowHeaders });
    }
    const command = seoLoopCommandSchema.parse(await readWorkflowBody(request, actor === "collector" ? 3800000 : 8192));
    if ((actor === "collector") !== (command.action === "publish")) {
      throw new WorkflowError("loop_forbidden", "导入须用采集凭据，已读及决策须由网页登录操作", 403);
    }
    const result = await updateSeoLoop(localPreview, command);
    const data = command.action === "publish" ? result
      : await listSeoLoop(localPreview, params.get("archive") === "1" ? "archive" : "reports");
    return Response.json(data, { headers: workflowHeaders });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}

export function GET(request: Request) { return respond(request, false); }
export function POST(request: Request) { return respond(request, true); }
