import { z } from "zod";
import { NextResponse } from "next/server";
import { authorizeWorkflow, readWorkflowBody, workflowHeaders, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { prisma } from "@/lib/prisma";
import { changeSnapshot, snapshotReceipt, snapshotPointer, observationBinding } from "@/lib/services/platform-store";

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
    const query=new URL(request.url).searchParams;
    const values=query.getAll("observations");
    const base=values.length ? z.tuple([observationBinding]).parse(values)[0] : undefined;
    const scope=base===undefined ? {} : {observations:base};
    if (!write && query.get("recovery")==="1") {
      const state=await snapshotPointer(prisma,base);
      return NextResponse.json({...scope,pointer:state,verified:false,releaseAllowed:false},{headers:workflowHeaders});
    }
    if (!write) return NextResponse.json({...scope,...await snapshotReceipt(prisma,base)},{headers:workflowHeaders});
    const body=await readWorkflowBody(request,3900000);
    const command=base===undefined ? body : z.object({observations:z.literal(base),command:z.unknown()}).strict().parse(body).command;
    const result=await changeSnapshot(prisma,command,base);
    return NextResponse.json({...scope,...result},{headers:workflowHeaders});
  } catch(error) { return workflowErrorResponse(error); }
}
export function GET(request: Request) { return handle(request,false); }
export function POST(request: Request) { return handle(request,true); }
