import {authorizeWorkflow, workflowErrorResponse, workflowHeaders} from "@/lib/seo-workflow-http";
import {WorkflowError} from "@/lib/seo-workflow-state";
import {loadKeywordLibrary} from "@/lib/services/keyword-library";
import {keywordLibraryBacklinks} from "@/lib/services/backlinks";
import {backlinkDirectory} from "@/lib/work-directory";
import {loadPanel} from "../../../../lib/services/platform-panels";
import {withExactResearch} from "../../../../lib/keyword-library";
import {librarySite,restrictLibraryScope} from "../../../../lib/keyword-library-sites";
import {libraryPage} from "@/lib/keyword-library-view";
import {profileRead,timedRead} from "../../../../lib/read-profile";

export const dynamic="force-dynamic";
export const runtime="nodejs";

export async function GET(request: Request) {
  try {
    if (request.headers.has("authorization")) throw new WorkflowError("human_required","请使用网页登录。",403);
    const {actor,localPreview}=await authorizeWorkflow(request);
    if (actor!=="human" || process.env.NODE_ENV==="development" && !localPreview)
      throw new WorkflowError("human_required","请登录后查看词库。",403);
    const params=new URL(request.url).searchParams;
    const site=librarySite(params.get("site"));
    if (!site || params.getAll("site").length>1)
      throw new WorkflowError("invalid_record","站点参数无效",400);
    if (params.has("entry") && !/^[a-f0-9]{32}$/.test(params.get("entry")||""))
      throw new WorkflowError("invalid_record","请选择有效的原词。",400);
    restrictLibraryScope(params,site);
    const query=params.get("q")||"";
    const research=params.get("mode")==="research" && params.get("exact")==="1" && !!query && !params.has("collection");
    const withLinks=site==="flatkey.ai" && (params.get("mode")==="active" || research);
    const assigned=params.get("mode")==="active" && (!params.has("collection") || params.get("collection")==="assigned");
    const result=await profileRead(async()=>{
      const [data,links,panel]=await Promise.all([
        timedRead("library",()=>loadKeywordLibrary(localPreview,site,site!=="flatkey.ai" && params.get("collection")==="global",assigned)),
        withLinks ? timedRead("links",()=>keywordLibraryBacklinks(localPreview).then(book=>backlinkDirectory(book.items).rows)).catch(()=>undefined) : undefined,
        research ? timedRead("competitors",()=>loadPanel("competitors",localPreview)).catch(()=>undefined) : null,
      ]);
      return timedRead("page",async()=>{
        const archive=panel===undefined ? {...data,warnings:[...data.warnings,"竞品分析 · 读取失败，请重试"]}
          : withExactResearch(data,panel,query,params.get("country"));
        return Response.json(libraryPage(archive,params,new Date(),links),{headers:workflowHeaders});
      });
    });
    const response=result.value;
    response.headers.set("Server-Timing", [...result.phases.map(({phase,durationMs})=>`${phase};dur=${durationMs}`),`total;dur=${result.durationMs}`].join(", "));
    if(params.get("profile")==="1"){
      const payloadBytes=Buffer.byteLength(await response.text());
      return Response.json({durationMs:result.durationMs,phases:result.phases,payloadBytes},{headers:response.headers});
    }
    return response;
  } catch (error) { return workflowErrorResponse(error); }
}
