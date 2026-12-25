import { authorizeWorkflow, readWorkflowBody, workflowHeaders, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { readColdLibrary, appendColdLibrary } from "@/lib/services/cold-library";

export const runtime="nodejs";
export const dynamic="force-dynamic";
async function handle(request:Request,write:boolean) {
  try{
    const {actor,localPreview}=await authorizeWorkflow(request,write);
    if(actor!=="collector"||localPreview||request.headers.has("origin")||!request.headers.has("authorization")||
      new URL(request.url).search||write&&(process.env.VERCEL_ENV==="preview"||process.env.NODE_ENV==="development"))
      return Response.json({code:"collector_required"},{status:403,headers:workflowHeaders});
    const record=write?await appendColdLibrary(await readWorkflowBody(request,3000000)):await readColdLibrary();
    return Response.json({record},{headers:workflowHeaders});
  }catch(error){
    if(error instanceof Error&&["source_conflict","revision_conflict","invalid_cold_version"].includes(error.message))
      return Response.json({code:error.message},{status:409,headers:workflowHeaders});
    return workflowErrorResponse(error);
  }
}
export function GET(request:Request){return handle(request,false);}
export function POST(request:Request){return handle(request,true);}
