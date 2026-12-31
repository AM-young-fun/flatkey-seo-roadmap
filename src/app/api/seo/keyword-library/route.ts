import {authorizeWorkflow, workflowErrorResponse, workflowHeaders} from "@/lib/seo-workflow-http";
import {WorkflowError} from "@/lib/seo-workflow-state";
import {loadKeywordLibrary,keywordHistoryComplete} from "@/lib/services/keyword-library";
import {keywordLibraryBacklinks} from "@/lib/services/backlinks";
import {backlinkDirectory} from "@/lib/work-directory";
import {loadPanel} from "../../../../lib/services/platform-panels";
import {withExactResearch} from "../../../../lib/keyword-library";
import {librarySite,restrictLibraryScope} from "../../../../lib/keyword-library-sites";
import {libraryPage} from "@/lib/keyword-library-view";
import {profileRead,timedRead} from "../../../../lib/read-profile";
import {unstable_cache} from "next/cache";
import {dashboardRange,seoToday} from "../../../../lib/seo-date-range";
import {prisma} from "../../../../lib/prisma";

export const dynamic="force-dynamic";
export const runtime="nodejs";

// Only the authenticated, unfiltered, first Flatkey page is shared. Read
// authorization on every request. The cache never contains a session, a
// search string, a private ledger or an unvalidated source packet.
async function sourceRevision() {
  const [row] = await prisma.$queryRaw<{revision:string}[]>`SELECT pg_current_snapshot()::text AS revision`;
  const now = new Date();
  return [row.revision,seoToday(now),dashboardRange(1,now).end].join(":");
}

function defaultPage(params:URLSearchParams) {
  return params.get("mode")==="active" && params.get("scope")==="all" && params.get("stage")==="all" &&
    [...params.keys()].every(k=>["mode","scope","stage","profile"].includes(k));
}

async function firstPage(read:(revision?:string)=>Promise<Response>, core:boolean) {
  let produced:Response|undefined;
  try {
    const revision=await timedRead("revision",sourceRevision);
    const lookup=unstable_cache(async (version:string)=>{
      const started=Date.now();
      produced=await read(version);
      const body=await produced.clone().json() as ReturnType<typeof libraryPage>;
      if((!core && !body.linksAvailable) || body.missing.length || body.warnings.some(w=>w!=="近期 GSC 数据待更新" && w!=="历史排名记录未读齐") ||
        !body.rows.length || await sourceRevision()!==version)throw Error("uncacheable_keyword_page");
      return {body,started};
    },["keyword-library-first-page-v1",core?"core":"full",process.env.VERCEL_GIT_COMMIT_SHA??"local"],{revalidate:60});
    const value=await lookup(revision);
    // Next can return a stale entry during background revalidation. Keep the
    // original one-minute limit even across function instances and deployments.
    const age=Date.now()-value.started;
    if(age>=0 && age<60_000) {
      if(!produced)return timedRead("first-page-hit",async()=>Response.json(value.body,{headers:workflowHeaders}));
      return produced;
    }
    return produced??read(revision);
  } catch {
    return produced??read();
  }
}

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
    const core=params.has("core");
    if(core){
      if(params.get("core")!=="1" || params.getAll("core").length!==1 || site!=="flatkey.ai")
        throw new WorkflowError("invalid_record","站点参数无效",400);
      params.delete("core");
      if(!defaultPage(params))throw new WorkflowError("invalid_record","站点参数无效",400);
    }
    if(params.has("historyCheck")){
      if(site!=="flatkey.ai" || localPreview || params.get("historyCheck")!=="1" || [...params.keys()].length!==1)
        throw new WorkflowError("invalid_record","站点参数无效",400);
      const complete=await keywordHistoryComplete().catch(()=>false);
      return Response.json({complete},{headers:workflowHeaders});
    }
    const query=params.get("q")||"";
    const research=params.get("mode")==="research" && params.get("exact")==="1" && !!query && !params.has("collection");
    const withLinks=!core && site==="flatkey.ai" && (params.get("mode")==="active" || research);
    const assigned=params.get("mode")==="active" && (!params.has("collection") || params.get("collection")==="assigned");
    const listOnly=assigned && !params.has("entry") && params.get("details")!=="page";
    const read=async(revision?:string)=>{
      const [data,links,panel]=await Promise.all([
        timedRead("library",()=>loadKeywordLibrary(localPreview,site,site!=="flatkey.ai" && params.get("collection")==="global",assigned,revision,listOnly)),
        withLinks ? timedRead("links",()=>keywordLibraryBacklinks(localPreview).then(book=>backlinkDirectory(book.items).rows)).catch(()=>undefined) : undefined,
        research ? timedRead("competitors",()=>loadPanel("competitors",localPreview)).catch(()=>undefined) : null,
      ]);
      return timedRead("page",async()=>{
        const archive=panel===undefined ? {...data,warnings:[...data.warnings,"竞品分析 · 读取失败，请重试"]}
          : withExactResearch(data,panel,query,params.get("country"));
        const page=libraryPage(archive,params,new Date(),links);
        // An unread ledger has no numerical counts. The full request returns
        // a self-contained page, including filters, under its own revision.
        const result=core ? {...page,linksPending:true,linkCounts:{},
          rows:page.rows.map(row=>({...row,otherLinks:undefined}))} : page;
        return Response.json(result,{headers:workflowHeaders});
      });
    };
    const result=await profileRead(()=>!localPreview && process.env.DATABASE_URL && !process.env.SEO_PLATFORM_SNAPSHOT_DIR && defaultPage(params)
      ? firstPage(read,core) : read());
    const response=result.value;
    response.headers.set("Server-Timing", [...result.phases.map(({phase,durationMs})=>`${phase};dur=${durationMs}`),`total;dur=${result.durationMs}`].join(", "));
    if(params.get("profile")==="1"){
      const payloadBytes=Buffer.byteLength(await response.text());
      return Response.json({durationMs:result.durationMs,phases:result.phases,payloadBytes},{headers:response.headers});
    }
    return response;
  } catch (error) { return workflowErrorResponse(error); }
}
