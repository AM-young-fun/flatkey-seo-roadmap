import { reviewedResultsPage } from "@/lib/growth-reviewed-results";
import { loadGrowthReviewedResults } from "@/lib/services/growth-reviewed-results";
import { growthMarketCompletionSchema } from "@/lib/growth-market-completion";
import { completeGrowthMarkets,readGrowthMarketCompletion } from "@/lib/services/growth-market-completion";
import { cookies } from "next/headers";
import { AUTH_COOKIE_NAME,isAuthEnabled,isValidAuthToken } from "@/lib/auth";
import { privateAnalyticsHeaders,authorizeAnalyticsRead } from "@/lib/seo-analytics-access";
import { authorizeSavedRankingCoverage } from "@/lib/services/ranking-coverage-access";
import { readImportJson } from "@/lib/ranking-import";
import { GROWTH_COLLECTION_KIND,GrowthCollectionError,growthCollectionCommandSchema } from "@/lib/growth-collection";
import { remainingApproval } from "@/lib/growth-cost-review";
import { approveRemainingCost,previewFlatkeyCollection,loadGrowthCollection,loadGrowthCollectionScopeGaps,loadGrowthSupplementResults,saveGrowthCollection } from "@/lib/services/growth-collection";
import { resumeGrowthCollectionRun } from "@/lib/services/serp-monitor";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=300;
const response=(value:unknown,status=200)=>Response.json(value,{status,headers:privateAnalyticsHeaders});
async function humanCookie(){return isAuthEnabled()&&await isValidAuthToken((await cookies()).get(AUTH_COOKIE_NAME)?.value);}
function failure(error:unknown){return error instanceof GrowthCollectionError?response({code:error.code,message:error.message},error.status):response({code:`${GROWTH_COLLECTION_KIND}-unavailable`,message:"采集清单操作未完成，请读取原版本/账本后重试；不要重复提交采集"},503);}
export async function GET(request:Request){try{if(!await authorizeAnalyticsRead(request)&&!await authorizeSavedRankingCoverage(request))return response({message:"请先登录或使用只读采集凭据"},401);const params=new URL(request.url).searchParams;
  const device=params.get("device")??"desktop";
  if(params.getAll("device").length>1 || (device!=="desktop"&&device!=="mobile") ||
    (device==="mobile" && ["supplement","results","reviewedResults","marketRequestId"].some(k=>params.has(k))))
    return response({message:"采集设备与所选记录不匹配"},400);
  if(params.has("preview")){
    if(params.get("preview")!=="next"||params.getAll("preview").length!==1||
      [...params.keys()].some(key=>!["device","preview"].includes(key)))return response({message:"请选择下期和设备"},400);
    return response(await previewFlatkeyCollection(device));
  }
  if(params.has("reviewedResults"))return response(await loadGrowthReviewedResults(reviewedResultsPage(params)));
  if(params.has("marketRequestId")){const id=params.get("marketRequestId")!;if(!/^[\w.:-]{1,160}$/.test(id))return response({message:"原请求号无效"},400);return response(await readGrowthMarketCompletion(id));}const period=params.get("periodKey")??undefined;
  const supplement=params.get("supplement")==="1";
  if(params.get("results")==="1"){
    if(!supplement||!period)return response({message:"需要指定补采期次"},400);
    return response(await loadGrowthSupplementResults(period));
  }
  return response(params.get("scopeGaps")==="1"&&!supplement?await loadGrowthCollectionScopeGaps(period,device):await loadGrowthCollection(period,supplement,device));}catch(error){return failure(error);}}
export async function POST(request:Request){try{
  const cookie=await humanCookie(),origin=request.headers.get("origin"),sameOrigin=origin===new URL(request.url).origin;
  const collector=!cookie&&await authorizeSavedRankingCoverage(request);
  if(cookie?!sameOrigin:!collector||Boolean(origin))return response({message:"需要同源已登录用户或无Origin的有效采集凭据"},403);
  const body=await readImportJson(request),markets=growthMarketCompletionSchema.safeParse(body);if(markets.success)return response(await completeGrowthMarkets(markets.data,cookie?"human":"collector"));
  const remaining=remainingApproval.safeParse(body);
  if(remaining.success){
    if(!cookie||!sameOrigin)return response({code:"human_approval_required"},403);
    return response(await approveRemainingCost(remaining.data,"human"));
  }
  const parsed=growthCollectionCommandSchema.safeParse(body);if(!parsed.success)return response({message:"操作参数无效"},400);
  if(parsed.data.action==="approve"&&(!cookie||!sameOrigin))return response({message:"只有真实同源登录用户可批准该确切清单和费用"},403);
  const saved=await saveGrowthCollection(parsed.data,cookie?"human":"collector");
  // The only paid-capable edge is an explicit consume of an already approved
  // exact manifest. prepare/approve/reserve never call the provider.
  if(!saved.replay&&parsed.data.action==="resume"&&saved.state.runId)return response({...saved,run:await resumeGrowthCollectionRun(saved.state.runId,{allowSubmit:parsed.data.allowSubmit,deadline:Date.now()+225000})});
  return response(saved);
}catch(error){return failure(error);}}
