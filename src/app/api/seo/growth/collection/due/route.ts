import { cookies } from "next/headers";
import { AUTH_COOKIE_NAME,isAuthEnabled,isValidAuthToken } from "@/lib/auth";
import { privateAnalyticsHeaders } from "@/lib/seo-analytics-access";
import { authorizeSavedRankingCoverage } from "@/lib/services/ranking-coverage-access";
import { prepareDueGrowthPeriod } from "@/lib/services/growth-cadence";
export const dynamic="force-dynamic";export const runtime="nodejs";export const maxDuration=300;
export async function POST(request:Request){
 const human=isAuthEnabled()&&await isValidAuthToken((await cookies()).get(AUTH_COOKIE_NAME)?.value),origin=request.headers.get("origin"),same=origin===new URL(request.url).origin;
 if(human?!same:!await authorizeSavedRankingCoverage(request)||Boolean(origin))return Response.json({message:"需要同源登录用户或原采集凭据"},{status:403,headers:privateAnalyticsHeaders});
 try{return Response.json(await prepareDueGrowthPeriod(),{headers:privateAnalyticsHeaders});}catch{return Response.json({status:"NEEDS_REVIEW",paidRequests:0,message:"原期次预备未完成；未批准或提交付费采集"},{status:503,headers:privateAnalyticsHeaders});}
}
