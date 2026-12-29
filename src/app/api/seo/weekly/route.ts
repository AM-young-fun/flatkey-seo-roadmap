import {authorizeWorkflow,workflowErrorResponse,workflowHeaders} from "@/lib/seo-workflow-http";
import {WorkflowError} from "@/lib/seo-workflow-state";
import {loadWorkflowSnapshot} from "@/lib/services/seo-workflow";
import {weeklyAssignments} from "@/lib/overview-progress";
import {weeklyBacklinks} from "@/lib/services/backlinks";
import {day,linkRows,menuWeeks,period,searchRows,summary} from "@/lib/weekly-board";

export const dynamic="force-dynamic";
export const runtime="nodejs";

export async function GET(request:Request){
 try{
  if(request.headers.has("authorization")) throw new WorkflowError("human_required","请使用网页登录。",403);
  const {actor,localPreview}=await authorizeWorkflow(request);
  if(actor!=="human"||process.env.NODE_ENV==="development"&&!localPreview)
    throw new WorkflowError("human_required","需登录后查看周计划。",403);
  const q=new URL(request.url).searchParams, page=q.get("planWeek");
  const window=period(page);
  if(page&&page!==window.start)throw new WorkflowError("invalid_week","请选择有效的周五日期。",400);
  const [workflow,book]=await Promise.allSettled([loadWorkflowSnapshot({allHistory:true},localPreview),weeklyBacklinks(localPreview)]);
  if(workflow.status==="rejected"&&book.status==="rejected")throw workflow.reason;
  const data=workflow.status==="fulfilled"?searchRows(workflow.value,window):null;
  const snapshot=workflow.status==="fulfilled"?workflow.value:null;
  const calendar=snapshot?.flatkeyWeeks?.find(w=>w.start===window.start);
  const assigned=calendar?.agendaVersion&&snapshot?
    weeklyAssignments({start:window.start,end:window.end},snapshot,null,new Date()).assignments:null;
  const readyIds=new Set(calendar?.slots.flatMap(s=>s.order&&assigned?.has(s.order.id)?[s.order.taskId??s.order.id]:[])??[]);
  const keywords=data?.keywords.filter(row=>!assigned||row.level==="done"||row.level==="archived"||
    readyIds.has(row.id)||assigned.has(row.id)&&!row.toolResearch);
  const links=book.status==="fulfilled"?linkRows(book.value.items,window):null;
  const latest=[...(workflow.status==="fulfilled"?workflow.value.tasks.filter(t=>!t.deletedAt&&t.siteDomain==="flatkey.ai").map(t=>day(t.dueAt)):[]),
    ...(book.status==="fulfilled"?book.value.items.map(t=>day(t.nextDate)):[])].sort().at(-1)||"";
  const view=q.get("view")||"overview";
  const section=q.get("section");
  const unplanned=book.status==="fulfilled"?linkRows(book.value.items,window,true):null;
  const rows=view==="keywords"?(section==="assets"?data?.assets:section==="inventory"?data?.inventory:section==="issues"?data?.issues:section==="archive"?keywords?.filter(r=>r.level==="archived"):keywords?.filter(r=>r.level!=="archived")):view==="backlinks"?(section==="unplanned"?unplanned:links):null;
  const text=(q.get("q")||"").trim().toLocaleLowerCase().slice(0,200);
  const level=q.get("status")||"all";
  const filtered=(rows||[]).filter(r=>(level==="all"||(level==="carry"?r.carried:level==="held"?r.status==="AI 已通过 · 待确认":level==="hot"?["追热点","加推"].includes(r.action):r.level===level))&&(!text||
     [r.name,r.keyword,r.action,r.country,r.locale,r.queryLanguage,r.url,r.source,r.id,r.status,...(r.tags||[])].join(" ").toLocaleLowerCase().includes(text)));
  const size=30;
  const index=Math.min(Math.max(1,Math.floor(Number(q.get("page"))||1)),Math.max(1,Math.ceil(filtered.length/size)));
  return Response.json({window,menu:menuWeeks(window.current,latest,window.start),localPreview,
    keywords:keywords?summary(keywords):null,links:links?summary(links):null,published:data?.published??null,
    blocked:data?.issues.filter(i=>i.level!=="done").length??null,
    held:keywords?.filter(i=>i.status.includes("AI 已通过")).length??null,
    unplanned:unplanned?.length??null,archived:keywords?.filter(r=>r.level==="archived").length??null,counts:rows?summary(rows):null,rows:filtered.slice((index-1)*size,index*size),total:filtered.length,index,size,
    due:data?.issues.filter(i=>i.level==="blocked").slice(0,5)??[]}, {headers:workflowHeaders});
 }catch(e){return workflowErrorResponse(e);}
}
