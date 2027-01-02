import type {DirectoryData, DirectoryRow} from "./work-directory";
import {countryLabel} from "./keyword-topics";
import {flowTabs} from "./backlink-flow";
import { editorialLabels } from "./editorial-labels";
import { loopLabels as l } from "./loop-labels";

export const backlinkStages = {
  all:"全部",pending:"待处理",waiting:"待回复",auto:"自动回复",replied:"已回复",submitted:"已投稿",
  verify:"待验收",live:"已上线",bounced:"退信",exception:"其他异常",rejected:"已拒绝",closed:"已关闭",
};
export const stageLabels=(work:boolean):Record<string,string>=>work?
  {all:"全部",pending:"待处理",preapproved:l.preapproved,check:"待复核",made:"已完成",archived:"候补与历史"}:backlinkStages;
export const actionStages = { approval:l.approval, today:"当天可领取" };
export function linkStage(r:DirectoryRow) {
  if(r.statusCode==="bounced"||r.statusCode==="submitted"||r.statusCode==="auto")return r.statusCode;
  return r.statusGroup || "pending";
}
export const linkKey=(country:string,keyword:string)=>JSON.stringify([country,keyword]);
export function exactTarget(row: Pick<DirectoryRow,"url"|"targetHidden">) {
  if (!row.url || row.targetHidden) return "";
  try {
    const u=new URL(row.url);
    return u.origin==="https://flatkey.ai" && !u.username && !u.password && !u.search &&
      u.pathname!=="/" ? u.origin+u.pathname : "";
  } catch {return "";}
}
export const targetLabel=(url:string)=>url.startsWith("https://flatkey.ai/")?url.slice("https://flatkey.ai".length):"目标页待核";
export function backlinkIndex(rows:DirectoryRow[]) {
  const index=new Map<string, DirectoryRow[]>();
  for (const row of rows) {
    const seen=new Set<string>();
    for(const {country,keyword} of row.associations?.length?row.associations:[row]){
      const key=linkKey(country,keyword);
      if(!keyword||seen.has(key))continue;
      seen.add(key);
      const group=index.get(key)??[];
      group.push(row);
      index.set(key,group);
    }
  }
  return index;
}
export function linkSummary(rows:DirectoryRow[]){
  const counts=new Map<string,number>();
  for(const row of rows) {
    const label=row.statusCode==="contacted"?"待回复":row.status;
    counts.set(label,(counts.get(label)||0)+1);
  }
  return Array.from(counts,([label,count])=>({label,count})).sort((a,b)=>b.count-a.count);
}
export const stageOf=(r:DirectoryRow)=>r.done?"made":r.archived?"archived":r.verification?"check":r.preapproved?"preapproved":"pending";
export const productionLabels={all:"全部",pending:"待处理",made:"已制作",archived:"候补与历史"};
export type PlanRow=DirectoryRow & {productionStage?:"pending"|"made"};
// Legacy schedule URLs carry the editorial order ID. Resolve only inside
// the selected week's visible results, with exact row IDs taking priority.
export function directoryRecord(rows:DirectoryRow[], id:string|null, work:boolean) {
  if(!id)return;
  const exact=rows.find(row=>row.id===id);
  if(exact||!work)return exact;
  const matches=rows.filter(row=>row.marker?.orderId===id);
  return matches.length===1?matches[0]:undefined;
}
export const market=(code:string)=>code==="GLOBAL"?"全球":countryLabel(code);
type Level = {key:string; title:string; total:number};
export type FolderPath = {key:string; title:string}[];
const named = (s:string) => s || "未绑定原词";

// Unscoped inbound backlink links search all weeks. Pin the loaded week on
// local navigation so adding a record or filter never switches the data set.
export function directoryUrl(href:string, delta:Record<string,string>, scope?:Pick<DirectoryData,"view"|"planWeek">) {
  const url=new URL(href);
  if (scope?.view==="backlinks") url.searchParams.set("planWeek",scope.planWeek);
  if (!("record" in delta) && !("index" in delta)) url.searchParams.delete("index");
  for (const [key,value] of Object.entries(delta)) {
    if (value) url.searchParams.set(key,value);
    else url.searchParams.delete(key);
  }
  return url;
}

export const taskTypes={
  regular:l.regular,trending:l.planned_hotspot,models:"模型优化",rapid_hotspot:l.rapid_hotspot,refresh:l.refresh,tool:"新增工具",
};
export function taskChannel(row:DirectoryRow){
  // Research retains its original topic even when it has no execution channel.
  if(row.taskChannel!==undefined && !(row.taskChannel===null && (row.preapproved || row.status===editorialLabels.research)))return row.taskChannel;
  const kind=row.marker?.channel;
  if(kind==="planned_hotspot"||kind==="planned_model_series")return "trending";
  return kind==="unverified"?null:kind;
}
export function matchesChannel(row:DirectoryRow,channel:string){
  if(!channel)return true;
  if(channel==="planned_hotspot"||channel==="planned_model_series")return row.marker?.channel===channel;
  return taskChannel(row)===channel;
}

// The overview links to these filtered lists. Count visible orders, not reserved slots.
export function overviewTasks(data: DirectoryData) {
  const filter = new URLSearchParams({ view: "plan", planWeek: data.planWeek, stage: "research" });
  const { rows, counts } = directoryView(data, filter);
  const researchTypes = Object.entries(taskTypes).flatMap(([channel, label]) => {
    const count = rows.filter(row => matchesChannel(row, channel)).length;
    return count ? [{ channel, label, count }] : [];
  }).sort((a, b) => b.count - a.count);
  return {
    approval: counts.approval,
    today: counts.today,
    research: rows.length,
    researchTypes: researchTypes.reduce((sum, item) => sum + item.count, 0) === rows.length ? researchTypes : [],
  };
}

export function directoryView(data:DirectoryData, params:URLSearchParams) {
  const work=data.view==="work";
  const kind=params.get("writing");
  const writing=work&&params.get("view")==="plan"&&(kind==="new"||kind==="refresh")?kind:null;
  const current=data.planWeek===data.current;
  const today=!!writing&&current&&params.get("when")!=="week";
  const available=!!data.schedule && data.schedule.start===data.planWeek &&
    (writing==="refresh"?data.schedule.summary.readyRefresh:data.schedule.summary.readyNew)!=null;
  const query=(params.get("search")||"").trim().toLowerCase();
  const status=params.get("stage");
  const labels:Record<string,string>=work?stageLabels(true):{...backlinkStages,...flowTabs};
  const plan = work && params.get("view")==="plan";
  if (plan) Object.assign(labels,actionStages);
  const matchingWeek = data.schedule?.start === data.planWeek;
  const approvals = new Set(matchingWeek ? data.schedule?.approvalIds : []);
  const availableToday = new Set(current && matchingWeek ? data.schedule?.todayIds : []);
  const research = new Set<string>();
  const reviewedDrafts = new Set<string>();
  const namedOrders = new Set<string>();
  const scheduled = work && data.schedule && data.schedule.start===data.planWeek && data.schedule.scheduledIds ? new Set(data.schedule.scheduledIds) : null;
  if (work && data.schedule) {
    labels.research = editorialLabels.research;
    for (const slot of data.schedule.slots) {
      const order = slot.order;
      if (plan && order?.keyword?.trim() && !slot.gpuDeferred) {
        const id=order.taskId || slot.taskId || order.id;
        namedOrders.add(id);
        if(order.state==="held" && order.draftHash)reviewedDrafts.add(id);
      }
      if (order?.state!=="research" || slot.gpuDeferred)continue;
      const id=order.taskId || slot.taskId || order.id;
      if (!scheduled?.has(id) && !data.schedule.preapprovedIds?.includes(id))research.add(id);
    }
  }
  const active=writing?"all":status&&Object.hasOwn(labels,status)?status:work&&data.schedule&&data.planWeek!=="all"?
    "pending":"all";
  const term=work?null:params.get("term");
  const target=work?null:params.get("target");
  const title=(i:number,key:string)=>i===0?market(key):!work&&i===3?targetLabel(key):key;
  const library=plan;
  const depth=work&&!library?5:4, path:FolderPath=[];
  for(let i=0;i<depth;i++){
    const key=params.get("dir"+i);
    if(!key)break;
    path.push({key,title:title(i,key)});
  }
  const levels=new Map<number,Map<string, Level>>();
  const counts=Object.fromEntries(Object.keys(labels).map(key=>[key,0]));
  const rows:PlanRow[]=[];
  const channelItems:DirectoryRow[]=[];
  let total=0;
  const channel=params.get("channel");
  for(const row of data.rows) {
    if(writing&&(!available||row.writing?.kind!==writing||today&&!row.writing.today||
      row.done||row.archived||row.verification||row.taskChannel==="tool"||row.taskChannel==="models"||
      research.has(row.id)||row.status===editorialLabels.research))continue;
    const inChannel=!work||!channel||matchesChannel(row,channel);
    const isResearch=work && (research.has(row.id) || row.status===editorialLabels.research) &&
      !row.done && !row.marker?.expired && !data.schedule?.cancelledIds?.includes(row.id);
    if(isResearch)labels.research=editorialLabels.research;
    const preapproved=work && row.preapproved===true && !row.done;
    // Only project the keyword status here. The original evidence and action
    // filters still determine which orders can be written or approved.
    const namedWork=plan && !writing && !row.archived && !!row.keyword?.trim() &&
      (namedOrders.has(row.id) || scheduled?.has(row.id) || isResearch || preapproved || row.done ||
        row.taskChannel==="tool" || row.taskChannel==="models" || !scheduled);
    const productionStage=namedWork ? row.done || reviewedDrafts.has(row.id) ? "made" : "pending" : undefined;
    const excluded=scheduled && !scheduled.has(row.id) && !row.done && !row.verification && !preapproved &&
      !row.archived && !isResearch && !namedWork && row.taskChannel!=="tool" && row.taskChannel!=="models";
    if (excluded || (work && (row.marker?.expired || data.schedule?.cancelledIds?.includes(row.id)) && !row.done && !row.archived)) continue;
    const detail=work?isResearch?"research":stageOf(row):linkStage(row);
    const stage=productionStage ?? (!work&&row.flow?row.flow.bucket||"":detail);
    const legacy=!work&&!Object.hasOwn(flowTabs,active);
    const orderId = row.marker?.orderId ?? row.id;
    const blog = plan && !row.done && row.taskChannel !== "tool" && row.taskChannel !== "models";
    const approval = blog && row.verification === true && approvals.has(orderId);
    const due = blog && !row.verification && availableToday.has(orderId);
    const inAll=!!productionStage || !isResearch&&!preapproved;
    const inStage = active==="approval" ? approval : active==="today" ? due :
      active==="all" ? inAll : active===(legacy?detail:stage) ||
      (plan && (active==="research" || active==="preapproved" || active==="check") && active===detail);
    const included=inChannel&&inStage;
    const match=!query||[row.name,row.action,row.id,row.url,row.publishedUrl,row.source,row.status,row.replySummary,row.replyDetails?.excerpt,row.replyDetails?.terms,row.articleType,row.statusReason,labels[stage],
      ...(work?[row.topic,row.intent]:[row.flow?.step,row.flow?.reason,row.flow?.price,row.flow?.next])].some(v=>v?.toLowerCase().includes(query));
    const seen=new Set<string>();
    let selected=false, counted=false;
    const associations=row.associations?.length?row.associations:[row];
    let matched:NonNullable<DirectoryRow["matchedAssociation"]>|undefined;
    for(const a of associations) {
      const destination=work?"":exactTarget(a.targetUrl?{url:a.targetUrl}:row)||"unknown";
      if(target && destination!==target)continue;
      if(term && a.keyword!==term)continue;
      if (!match && ![a.country,market(a.country),a.business,a.keyword,a.targetUrl,a.sourceUrl,a.rankedPage]
        .some(v=>v?.toLowerCase().includes(query))) continue;
      if(included&&!counted){total++;counted=true;}
      const keys=library?[a.country,a.business,row.topic,row.intent]:work?[a.country,row.action,a.business,row.topic,row.intent]:[a.country,a.business,named(a.keyword),destination];
      let fits=true;
      for(let i=0;i<keys.length;i++) {
        const key=keys[i], id=i+"\n"+key;
        if(included && !seen.has(id)) {
          seen.add(id);
          const group=levels.get(i)??new Map<string,Level>();
          if(!levels.has(i))levels.set(i,group);
          const item=group.get(key)??{key,title:title(i,key),total:0};
          item.total++;
          group.set(key,item);
        }
        if(i>=path.length)break;
        if(key!==path[i].key){fits=false;break;}
      }
      if(fits){
        selected=true;
        matched??=a;
      }
    }
    if(!selected)continue;
    if(work&&inStage)channelItems.push(row);
    if(!inChannel)continue;
    if(approval)counts.approval++;
    if(due)counts.today++;
    if(inAll)counts.all++;
    if(isResearch)counts.research??=0;
    if(stage)counts[stage]++;
    if(detail!==stage && (work?detail!=="pending":!Object.hasOwn(flowTabs,detail)))counts[detail]++;
    if(included)rows.push(productionStage?{...row,productionStage}:!work&&matched?{...row,business:matched.business,country:matched.country,
      keyword:matched.keyword,...(matched.targetUrl?{matchedAssociation:matched}:{})}:row);
  }
  const tree=Array.from({length:depth},(_,i)=>{
    const group=levels.get(i)??new Map<string,Level>();
    if(path[i]&&!group.has(path[i].key))group.set(path[i].key,{...path[i],total:0});
    return [...group.values()].sort((a,b)=>b.total-a.total||a.title.localeCompare(b.title,"zh-CN"));
  });
  // On a live planning week show today's work first, followed by upcoming dates.
  // Keep history and backlink events in reverse chronological order.
  const onCalendar = (row:DirectoryRow)=>!!(work && data.schedule && row.articleType &&
    (row.executionWeek===data.schedule.start || row.editorial && data.schedule.dates.includes(row.date)) &&
    data.schedule.start>=data.current);
  const rank = (row:DirectoryRow)=>onCalendar(row) ? (data.today && row.date<data.today ? 1 : 0) : 2;
  const priority=(r:DirectoryRow)=>r.marker?.channel==="rapid_hotspot"&&!r.marker.expired?0:1;
  rows.sort((a,b)=>priority(a)-priority(b)||rank(a)-rank(b) ||
    (rank(a)===0?a.date.localeCompare(b.date):b.date.localeCompare(a.date)) ||
    a.name.localeCompare(b.name,"zh-CN"));
  return {path,active,counts,tree,rows,total,writing,today,available,current,channelItems};
}
