import { authorizeWorkflow,readWorkflowBody,workflowErrorResponse,workflowHeaders } from "@/lib/seo-workflow-http";
import { recheckPublicationLiveQa } from "@/lib/services/publication-live-qa";
export const dynamic="force-dynamic";export const runtime="nodejs";
export async function POST(request:Request){try{await authorizeWorkflow(request,true);return Response.json(await recheckPublicationLiveQa(await readWorkflowBody(request)),{headers:workflowHeaders});}catch(error){return workflowErrorResponse(error);}}
