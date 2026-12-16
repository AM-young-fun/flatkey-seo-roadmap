import { BacklinkError } from "@/lib/backlinks";
import { readWorkflowBody, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { backlinkCollection } from "@/lib/services/backlinks";
import { authenticateImportToken } from "@/lib/services/import-tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request, write: boolean) {
  try {
    if (request.headers.has("origin") || !request.headers.has("authorization") || !await authenticateImportToken(request))
      throw new WorkflowError("collector_required", "需要采集凭据。", 403);
    const input = write ? await readWorkflowBody(request, 128 * 1024) : undefined;
    const scopeOnly=!write && new URL(request.url).searchParams.get("view")==="scope";
    return Response.json(await backlinkCollection(input,scopeOnly), { headers: workflowHeaders });
  } catch (error) {
    if (error instanceof BacklinkError)
      return Response.json({ message: error.message }, { status: error.status, headers: workflowHeaders });
    return workflowErrorResponse(error);
  }
}

export function GET(request: Request) { return handle(request, false); }
export function POST(request: Request) { return handle(request, true); }
