import {authorizeWorkflow, workflowErrorResponse, workflowHeaders} from "@/lib/seo-workflow-http";
import {WorkflowError} from "@/lib/seo-workflow-state";
import {loadKeywordLibrary} from "@/lib/services/keyword-library";
import {weeklyBacklinks} from "@/lib/services/backlinks";
import {backlinkDirectory} from "@/lib/work-directory";
import {libraryPage} from "@/lib/keyword-library-view";

export const dynamic="force-dynamic";
export const runtime="nodejs";

export async function GET(request: Request) {
  try {
    if (request.headers.has("authorization")) throw new WorkflowError("human_required","请使用网页登录。",403);
    const {actor,localPreview}=await authorizeWorkflow(request);
    if (actor!=="human" || process.env.NODE_ENV==="development" && !localPreview)
      throw new WorkflowError("human_required","请登录后查看词库。",403);
    const params=new URL(request.url).searchParams;
    if (params.has("entry") && !/^[a-f0-9]{32}$/.test(params.get("entry")||""))
      throw new WorkflowError("invalid_record","请选择有效的原词。",400);
    const withLinks=params.get("mode")==="active" || (params.get("mode")==="research" && params.get("exact")==="1" && !!params.get("q"));
    const [data,links]=await Promise.all([
      loadKeywordLibrary(localPreview),
      withLinks ? weeklyBacklinks(localPreview).then(book=>backlinkDirectory(book.items).rows).catch(()=>undefined) : undefined,
    ]);
    return Response.json(libraryPage(data,params,new Date(),links),{headers:workflowHeaders});
  } catch (error) { return workflowErrorResponse(error); }
}
