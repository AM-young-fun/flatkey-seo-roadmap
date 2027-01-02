import { prisma } from "@/lib/prisma";
import { authorizeWorkflow, readWorkflowBody, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { intakeEvidenceCommand } from "@/lib/content-intake-evidence";
import { amendContentIntakeEvidence } from "@/lib/services/content-intake-evidence";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export async function POST(request:Request) {
  try {
    const {actor,localPreview}=await authorizeWorkflow(request,true);
    if(localPreview)throw new WorkflowError("collector_required","请使用正式管理入口。",403);
    const input=intakeEvidenceCommand.parse(await readWorkflowBody(request));
    const result=await prisma.$transaction(tx=>amendContentIntakeEvidence(tx,input,actor,new Date()),
      {isolationLevel:"Serializable",timeout:30000});
    return Response.json(result,{headers:workflowHeaders});
  }catch(error){return workflowErrorResponse(error);}
}
