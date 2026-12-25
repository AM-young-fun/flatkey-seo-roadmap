import { authorizeWorkflow, workflowHeaders, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { readColdLibrary } from "@/lib/services/cold-library";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request) {
  try {
    const {actor,localPreview}=await authorizeWorkflow(request);
    if(actor!=="human"||request.headers.has("authorization"))
      return Response.json({code:"session_required"},{status:403,headers:workflowHeaders});
    return Response.json({record:localPreview?null:await readColdLibrary()},{headers:workflowHeaders});
  }catch(error){return workflowErrorResponse(error);}
}
