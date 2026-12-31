import { createHash } from "node:crypto";
import { z } from "zod";
import { authorizeAnalyticsRead, privateAnalyticsHeaders } from "@/lib/seo-analytics-access";
import { readWorkflowBody } from "@/lib/seo-workflow-http";
import { ensure, grants, legacy } from "@/lib/portfolio";
import { failure, input, list, projectRun, receipt, record, type Access } from "@/lib/services/portfolio";
import { jobs, type Job } from "@/lib/portfolio-jobs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const acl=z.strictObject({
  browser:z.strictObject({domains:z.array(z.string()),manage:z.boolean()}),
  collectors:z.array(z.strictObject({digest:z.string().regex(/^[a-f0-9]{64}$/),domains:z.array(z.string())})),
  grants
});
const respond=(data:unknown,status=200)=>Response.json(data,{status,headers:privateAnalyticsHeaders});
async function authorize(request:Request):Promise<Access> {
  const configured=process.env.SEO_PORTFOLIO_ACCESS;
  const {browser,collectors,grants}=configured?acl.parse(JSON.parse(configured)):
    {browser:{domains:legacy().map(s=>s.domain),manage:true},collectors:[],grants:[]};
  const origin=request.headers.get("origin");
  const token=request.headers.get("authorization");
  if(token) {
    ensure(!origin && token.startsWith("Bearer ") && token.length>=39,"scope",403);
    const digest=createHash("sha256").update(token.slice(7)).digest("hex");
    const collector=collectors.find(c=>c.digest===digest);
    ensure(collector,"scope",403);
    return {domains:collector.domains,manage:false,ingest:true,grants};
  }
  ensure(!!process.env.LOGIN_PWD && await authorizeAnalyticsRead(request) && browser.domains.length>0 &&
    (origin?origin===new URL(request.url).origin:request.method==="GET"),"scope",403);
  return {...browser,ingest:false,grants,pendingOnly:!configured};
}
const run=z.strictObject({job:z.string().refine(k=>Object.hasOwn(jobs,k)),day:z.iso.date(),slot:z.string().regex(/^\d\d:\d\d$/),
  opening:z.string().regex(/^[0-9a-f]{64}$/)});
export async function GET(request:Request) {
  try {
    const access=await authorize(request);
    const query=new URL(request.url).searchParams;
    if(query.has("digest")) {
      const digest=z.string().regex(/^[0-9a-f]{64}$/).parse(query.get("digest"));
      const site=z.string().regex(/^site-[0-9a-f]{24}$/).parse(query.get("site"));
      return respond(await receipt(access,site,digest));
    }
    if(query.has("job")) {
      const {job,day,slot,opening}=run.parse(Object.fromEntries(query));
      return respond({job,day,slot,opening,sites:await projectRun(access,job as Job,day,slot,opening)});
    }
    return respond(await list(access,query.get("site")??undefined));
  } catch(error) {
    const result=failure(error);
    return respond({code:result.code},result.status);
  }
}
export async function POST(request:Request) {
  try {
    const access=await authorize(request);
    const data=input.parse(await readWorkflowBody(request,256*1024));
    return respond(await record(access,data));
  } catch(error) {
    const result=failure(error);
    return respond({code:result.code},result.status);
  }
}
