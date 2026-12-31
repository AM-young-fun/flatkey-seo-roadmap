import { regressionRead, regressionRecord } from "@/lib/model-regression";
import { readRegression, saveRegression } from "@/lib/services/model-regression";
import { z } from "zod";
import { readWorkflowBody,workflowHeaders,workflowErrorResponse } from "@/lib/seo-workflow-http";
import { authenticateImportToken } from "@/lib/services/import-tokens";
import { readBatch,saveBatch } from "@/lib/services/seo-batch";
import { readArgs,saveArgs } from "@/lib/seo-batch";
import { readSignalArgs,saveSignalArgs } from "@/lib/seo-signals";
import { readSignal,saveSignal,ctrTasks } from "@/lib/services/seo-signals";
import { retrospectiveRead, retrospectiveWrite } from "@/lib/seo-retrospective";
import { readRetrospective, saveRetrospective } from "@/lib/services/seo-retrospective";
import { evidenceRead, evidenceRecord, readBacklinkEvidence, saveBacklinkEvidence } from "@/lib/services/backlink-evidence";
import { valuationRead, valuationRecord, readValuationReceipt, saveColdValuation } from "@/lib/services/cold-valuation";
import { controlsRead, controlsRecord, readSiteControls, saveSiteControls } from "@/lib/services/cold-site-controls";
import { siteReviewRead, siteReviewRecord, readSiteReviewReceipt, saveSiteReview } from "@/lib/services/cold-site-receipts";
import { sessionRead, sessionRecord, readSessionReceipt, saveSessionReceipt } from "@/lib/services/cold-site-attribution";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const versions=["2025-11-25","2025-06-18","2025-03-26"];
const tools=[
  {name:"seo_model_regression_read",description:"List outstanding 7/14/28 day measurements or read one immutable record.",
   inputSchema:z.toJSONSchema(regressionRead),annotations:{readOnlyHint:true}},
  {name:"seo_model_regression_record",description:"Preview or confirm one verified model release or finalized search window.",
   inputSchema:z.toJSONSchema(regressionRecord),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_cold_site_attribution_read",description:"Read one closed LA day of cold-start session aggregates.",
   inputSchema:z.toJSONSchema(sessionRead),annotations:{readOnlyHint:true}},
  {name:"seo_cold_site_attribution_record",description:"Preview or confirm one pinned per-site cold-start aggregate.",
   inputSchema:z.toJSONSchema(sessionRecord),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_cold_site_evaluation_read",description:"Read one site's pinned cold-start evaluation and matched LA windows.",
   inputSchema:z.toJSONSchema(siteReviewRead),annotations:{readOnlyHint:true}},
  {name:"seo_cold_site_evaluation_record",description:"Preview or confirm an immutable cold-start review for one site. No submissions or payments.",
   inputSchema:z.toJSONSchema(siteReviewRecord),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_cold_site_controls_read",description:"Read one independent four-site session control record by collection day.",
   inputSchema:z.toJSONSchema(controlsRead),annotations:{readOnlyHint:true}},
  {name:"seo_cold_site_controls_record",description:"Preview or confirm immutable session controls for four existing assessments.",
   inputSchema:z.toJSONSchema(controlsRecord),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_cold_valuation_read",description:"Read an exact cold-start valuation receipt, separate from the directory inventory.",
   inputSchema:z.toJSONSchema(valuationRead),annotations:{readOnlyHint:true}},
  {name:"seo_cold_valuation_record",description:"Preview or confirm a pinned cold-start source report. Aggregates cannot establish same-session conversions.",
   inputSchema:z.toJSONSchema(valuationRecord),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_backlink_evidence_read",description:"Read the immutable receipt for one Flatkey backlink observation. No session identifiers or correspondence.",
   inputSchema:z.toJSONSchema(evidenceRead),annotations:{readOnlyHint:true}},
  {name:"seo_backlink_evidence_record",description:"Preview or confirm an exact day of verified placement evidence or a publisher review. No approval, outreach or payment.",
   inputSchema:z.toJSONSchema(evidenceRecord),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_batch_read",description:"Read the separate browser research report and its revision for a Beijing day.",
   inputSchema:z.toJSONSchema(readArgs),annotations:{readOnlyHint:true}},
  {name:"seo_batch_record",description:"Append an evidence-bound partial research report. Never publishes or alters confirmed metrics and task quotas.",
   inputSchema:z.toJSONSchema(saveArgs),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_signals_read",description:"Read a dated observation including browser totals, registration, Ahrefs, topics, cold-start counts, archived baselines or CTR.",
   inputSchema:z.toJSONSchema(readSignalArgs),annotations:{readOnlyHint:true}},
  {name:"seo_signals_record",description:"Append a verified observation, cold-start summary or separately dated historical baseline. CTR scans create or resume landing page reviews. No publication or delivery credit.",
   inputSchema:z.toJSONSchema(saveSignalArgs),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
  {name:"seo_retrospective_read",description:"Read an exact weekly or monthly retrospective and its digest. Omit revision for the latest.",
   inputSchema:z.toJSONSchema(retrospectiveRead),annotations:{readOnlyHint:true}},
  {name:"seo_retrospective_record",description:"Preview a sanitized retrospective. Confirm only the exact preview with commit=true and confirmDigest. Append a report revision without creating tasks or changing approvals.",
   inputSchema:z.toJSONSchema(retrospectiveWrite),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}}
];
const respond=(v:unknown,status=200)=>Response.json(v,{status,headers:workflowHeaders});
const schema=z.object({jsonrpc:z.literal("2.0"),id:z.union([z.string().max(150),z.int()]).optional(),method:z.string(),params:z.record(z.string(),z.unknown()).optional()});
export async function POST(req:Request){
  try {
    if(req.headers.has("origin")||!req.headers.has("authorization")||!await authenticateImportToken(req))
      return respond({code:"collector_required"},403);
    if(!/^application\/json\s*(;|$)/i.test(req.headers.get("content-type")||""))return respond({code:"invalid_content_type"},415);
    const version=req.headers.get("mcp-protocol-version");
    if(version&&!versions.includes(version))return respond({code:"unsupported_version"},400);
    const input = new URL(req.url).searchParams.get("input");
    const evidence = input==="backlink-evidence";
    const session = input==="cold-site-attribution";
    const msg=schema.safeParse(await readWorkflowBody(req,evidence||session?2*1024*1024:65536));
    if(!msg.success)return respond({jsonrpc:"2.0",id:null,error:{code:-32600,message:"invalid_request"}},400);
    const {id,method,params}=msg.data;
    if(session && (method!=="tools/call" || params?.name!=="seo_cold_site_attribution_record"))
      return respond({code:"invalid_request"},400);
    if(evidence && (method!=="tools/call" || !["seo_backlink_evidence_record","seo_cold_valuation_record","seo_cold_site_evaluation_record","seo_cold_site_controls_record"].includes(String(params?.name))))
      return respond({code:"invalid_request"},400);
    if(id===undefined)return new Response(null,{status:202,headers:workflowHeaders});
    const reply=(result:unknown)=>respond({jsonrpc:"2.0",id,result});
    if(method==="initialize"){
      const requested=String(params?.protocolVersion);
      return reply({protocolVersion:versions.includes(requested)?requested:versions[0],capabilities:{tools:{listChanged:false}},
        serverInfo:{name:"flatkey-seo-platform",version:"1.0.0"}});
    }
    if(method==="ping")return reply({});
    if(method==="tools/list")return reply({tools});
    if(method!=="tools/call")return respond({jsonrpc:"2.0",id,error:{code:-32601,message:"method_not_found"}});
    if(!tools.some(t=>t.name===params?.name))return respond({jsonrpc:"2.0",id,error:{code:-32602,message:"unknown_tool"}});
    try {
      let value;
      if(params?.name==="seo_model_regression_read")value=await readRegression(params.arguments);
      else if(params?.name==="seo_cold_site_evaluation_read")value=await readSiteReviewReceipt(params.arguments);
      else if(params?.name==="seo_cold_site_attribution_read")value=await readSessionReceipt(params.arguments);
      else if(params?.name==="seo_cold_site_controls_read")value=await readSiteControls(params.arguments);
      else if(params?.name==="seo_cold_valuation_read")value=await readValuationReceipt(params.arguments);
      else if(params?.name==="seo_backlink_evidence_read")value=await readBacklinkEvidence(params.arguments);
      else if(params?.name==="seo_batch_read")value={record:await readBatch(readArgs.parse(params.arguments).day)};
      else if(params?.name==="seo_retrospective_read")value={record:await readRetrospective(params.arguments)};
      else if(params?.name==="seo_signals_read"){
        const args=readSignalArgs.parse(params.arguments);
        const record=await readSignal(args.day,args.channel,0,undefined,undefined,args.site);
        value={record,...(record?.report.channel==="ctr"?{tasks:await ctrTasks(record.report)}:{})};
      }else {
        if(process.env.VERCEL_ENV!=="production"||!process.env.DATABASE_URL||process.env.SEO_PLATFORM_SNAPSHOT_DIR)throw Error("production_only");
        if(params?.name==="seo_model_regression_record")value=await saveRegression(params.arguments);
        else if(params?.name==="seo_cold_site_evaluation_record")value=await saveSiteReview(params.arguments);
        else if(params?.name==="seo_cold_site_attribution_record")value=await saveSessionReceipt(params.arguments);
        else if(params?.name==="seo_cold_site_controls_record")value=await saveSiteControls(params.arguments);
        else if(params?.name==="seo_cold_valuation_record")value=await saveColdValuation(params.arguments);
        else if(params?.name==="seo_backlink_evidence_record")value=await saveBacklinkEvidence(params.arguments);
        else if(params?.name==="seo_retrospective_record")value=await saveRetrospective(params.arguments);
        else value=params?.name==="seo_signals_record"?await saveSignal(params.arguments):await saveBatch(params?.arguments);
      }
      return reply({structuredContent:value,content:[{type:"text",text:JSON.stringify(value)}]});
    } catch(e){
      const text=e instanceof z.ZodError?"invalid_report":e instanceof Error&&["production_only","source_conflict","revision_conflict","invalid_date"].includes(e.message)?e.message:"check_readback";
      return reply({isError:true,content:[{type:"text",text}]});
    }
  } catch(error){return workflowErrorResponse(error)}
}
