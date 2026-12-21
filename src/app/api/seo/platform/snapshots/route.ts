import { NextResponse } from "next/server";
import { authorizeWorkflow, readWorkflowBody, workflowHeaders, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { prisma } from "@/lib/prisma";
import { changeSnapshot, snapshotReceipt, snapshotPointer } from "@/lib/services/platform-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request, write: boolean) {
  try {
    const { actor, localPreview } = await authorizeWorkflow(request, write);
    if (actor !== "collector" || localPreview || request.headers.has("origin")) {
      return NextResponse.json({code:"collector_required"},{status:403,headers:workflowHeaders});
    }
    if (process.env.SEO_PLATFORM_SNAPSHOT_DIR) {
      return NextResponse.json({code:"mounted_source"},{status:409,headers:workflowHeaders});
    }
    if (!write && new URL(request.url).searchParams.get("recovery")==="1") {
      const state=await snapshotPointer(prisma);
      return NextResponse.json({pointer:state,verified:false,releaseAllowed:false},{headers:workflowHeaders});
    }
    const result=write
      ? await changeSnapshot(prisma,await readWorkflowBody(request,3900000))
      : await snapshotReceipt(prisma);
    return NextResponse.json(result,{headers:workflowHeaders});
  } catch(error) { return workflowErrorResponse(error); }
}
export function GET(request: Request) { return handle(request,false); }
export function POST(request: Request) { return handle(request,true); }
