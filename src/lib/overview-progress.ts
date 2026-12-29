import { channel, current } from "../../scripts/lib/flatkey-signals.cjs";
import { editorialReady } from "../../scripts/lib/flatkey-weekly.cjs";
import type { ReviewSnapshot } from "./flatkey-editorial";
import type { PlatformPanel } from "./platform-snapshot";
import { pendingBlogReadbacks } from "./blog-readback";
import { userCancelled } from "./flatkey-target";
import { lifecycleLists } from "./retirement-view";
import { seoToday, type DateRange } from "./seo-date-range";

type Snapshot = Pick<ReviewSnapshot,"flatkeyWeeks"|"tasks"|"publications"|"historicalImports">;
type Progress = { done:number|null; total:number|null };
const empty = ():Progress => ({done:null,total:null});
const zero = () => ({done:0,total:0});
const blogLocale = {
  "en-US": {market:"US",language:"en"},
  "es-ES": {market:"ES",language:"es"},
  "pt-BR": {market:"BR",language:"pt"},
  "ja-JP": {market:"JP",language:"ja"},
} as const;

export type TaskChannel = "regular"|"trending"|"rapid_hotspot"|"refresh"|"models"|"tool";

// Both the overview counters and directory tabs use the same original orders.
export function weeklyAssignments(range:DateRange, snapshot:Snapshot|undefined, knowledge:PlatformPanel|null, now:Date) {
  const assignments=new Map<string,{channel:TaskChannel;done:boolean}>();
  const inside = (day?:string|null) => !!day && day>=range.start && day<=range.end;
  const today = seoToday(now);
  const week = snapshot?.flatkeyWeeks?.find(w=>w.start===range.start);
  // The panel can carry a previous week's CMS receipt. Its refresh day
  // cannot certify delivery in a different business week.
  const checkedAt = knowledge?.blogReadback?.checkedAt;
  const checked = checkedAt ? new Date(checkedAt) : null;
  const sourceDay = knowledge?.sourceDay;
  const verified = checkedAt && checked && checked<=now && inside(seoToday(checked)) &&
    sourceDay && inside(sourceDay) && sourceDay<=today ? {checkedAt,sourceDay} : null;
  const pending = snapshot && pendingBlogReadbacks(knowledge?.blogReadback,snapshot,range);
  const live = new Set(pending?.rows.filter(r=>r.state!=="recheck").map(r=>r.orderId));
  const tasks = new Map(snapshot?.tasks?.map(t=>[t.id,t]));
  const releases = (snapshot?.publications??[]).filter(p=>p.siteDomain==="flatkey.ai" &&
    (p.status==="published" || p.status==="verified") && inside(seoToday(new Date(p.publishedAt))));
  const history = (snapshot?.historicalImports??[]).flatMap(a=>a.siteDomain==="flatkey.ai"
    ? a.publications.filter(p=>p.verificationState!=="published_unverified" && inside(seoToday(new Date(p.publishedAt))))
      .map(p=>({...p,taskId:p.sourceTaskId})) : []);
  const receipts = [...releases,...history];
  const blogs = {regular:zero(),trending:zero(),rapid:zero(),refresh:zero()};
  const seen = new Set<string>(), urls = new Set<string>();
  // A real delivery from a deferred slot is visible, but must never fill an active slot.
  const deferred=new Map<string,{channel:TaskChannel;done:boolean}>();
  const deferredBlogs=zero();
  // A small number of historical GPU rewrites predate explicit query languages.
  // Accept only the original, exact readback here. Never infer a language or authorize work.
  const legacyReadbacks = new Set((knowledge?.blogReadback?.rows??[]).flatMap(r=>{
    if(r.kind!=="refresh" || !inside(seoToday(new Date(r.version))))return [];
    const matches = (snapshot?.flatkeyWeeks??[]).flatMap(w=>w.slots.filter(s=>s.order?.id===r.orderId));
    if(matches.length!==1)return [];
    const s=matches[0],o=s.order;
    return s.gpuDeferred && o && (!o.queryLanguage || o.queryLanguage==="unknown") &&
      o.sourceHash===r.sourceHash && (!o.draftHash || o.draftHash===r.contentHash) &&
      s.date===r.planned && s.kind===r.kind && s.country===blogLocale[r.locale].market &&
      s.language===r.locale && o.country===s.country && o.pageUrl===r.url && o.keyword===r.query
      ? [r.orderId] : [];
  }));
  if(week?.agendaVersion) for(const slot of week.slots) {
    const order = slot.order, id = slot.taskId || order?.taskId;
    const task = id ? tasks.get(id) : undefined;
    const key = order?.id || id;
    if(!key || seen.has(key) || !inside(slot.date) || slot.kind==="tool" ||
      task?.deletedAt || task?.loopWork?.withdrawn || (task && task.siteDomain!=="flatkey.ai") ||
      (slot.taskId && order?.taskId && slot.taskId!==order.taskId))continue;
    const kind = order ? channel(order) : slot.lane;
    const type = slot.kind==="refresh" ? "refresh" : kind==="regular" ? "regular" :
      kind==="planned_hotspot" || kind==="planned_model_series" || kind==="extra" ? "trending" :
      kind==="rapid_hotspot" ? "rapid_hotspot" : null;
    if(!type)continue;
    const lane=blogs[type==="rapid_hotspot"?"rapid":type];
    const url = order?.pageUrl || task?.pageUrl;
    const done = live.has(key) || (slot.gpuDeferred && legacyReadbacks.has(key)) || (!!id && !!url && receipts.some(p=>
      p.taskId===id && p.pageUrl===url && p.country===slot.country &&
      (p.language===slot.language || p.language===slot.language.split("-")[0]) &&
      p.kind===(slot.kind==="refresh"?"optimization":"source_blog") &&
      (!task?.contentVersion || task.contentVersion===p.contentVersion) &&
      (!order?.draftHash || p.contentVersion.replace(/^sha256:/,"")===order.draftHash)));
    // An expired lead is no longer work to do. A proven delivery stays in history.
    if(!done && !slot.gpuDeferred && !editorialReady(slot,task,now))continue;
    if(!done && ((task && userCancelled(task)) || (order?.story && !current(order,now))))continue;
    seen.add(key);
    const counted=Boolean(done && url && !urls.has(url));
    if(counted && url)urls.add(url);
    const cohort=slot.gpuDeferred ? deferred : assignments;
    const count=slot.gpuDeferred ? deferredBlogs : lane;
    cohort.set(key,{channel:type,done:counted});
    count.total++;
    if(counted)count.done++;
  }
  const blog = (item:ReturnType<typeof zero>):Progress => !week?.agendaVersion ? empty() :
    {total:item.total,done:range.start>today || (!verified && !item.done && item.total) ? null : item.done};
  const checks = {models:zero(),delivery:zero(),growth:zero(),hotfix:zero()};
  for(const task of tasks.values()) {
    if(task.siteDomain!=="flatkey.ai" || task.deletedAt || userCancelled(task) || task.kind!=="review" ||
      !task.loopWork || task.loopWork.withdrawn || !inside(seoToday(new Date(task.dueAt))))continue;
    if(task.loopWork.group==="models")assignments.set(task.id,{channel:"models",done:task.status==="verified"});
    const item = checks[task.loopWork.group];
    item.total++;
    if(task.status==="verified")item.done++;
  }
  const tools = new Set<string>();
  for(const item of week?.items??[]) {
    if(item.kind!=="tool" || !inside(item.date))continue;
    const task = tasks.get(item.taskId);
    if(!task || task.deletedAt || userCancelled(task) || task.maintenance?.refresh || ("pageFollowUp" in task && task.pageFollowUp) || task.kind!=="landing" || task.siteDomain!=="flatkey.ai")continue;
    const done=!!task.pageUrl && releases.some(p=>p.kind==="landing" && p.taskId===task.id && p.pageUrl===task.pageUrl &&
      (!task.contentVersion || p.contentVersion===task.contentVersion));
    assignments.set(task.id,{channel:"tool",done});
    if(done && task.pageUrl)tools.add(task.pageUrl.replace(/^https:\/\/flatkey\.ai(\/[a-z]{2})?\//,"/"));
  }
  const progress = {regular:blog(blogs.regular),trending:blog(blogs.trending),rapid:blog(blogs.rapid),
    refresh:blog(blogs.refresh),deferredBlogs:blog(deferredBlogs)};
  return {assignments,deferred,week,checks,tools,blogs,blog,progress,verified};
}

// The collector sees only progress and existing identifiers from the same calculation as the UI.
export function weeklyProgressReport(range:DateRange,snapshot:Snapshot,knowledge:PlatformPanel|null,now:Date) {
  const {assignments,deferred,week,progress,verified}=weeklyAssignments(range,snapshot,knowledge,now);
  const future=range.start>seoToday(now);
  const rows=[assignments,deferred].flatMap(group=>Array.from(group).flatMap(([id,item])=>{
    if(item.channel==="models" || item.channel==="tool")return [];
    const done=future || (!item.done && !verified) ? null : item.done;
    return [{id,channel:item.channel,deferred:group===deferred,done}];
  }));
  return {schema:"seo-week-progress-v1",storage:"database",start:range.start,end:range.end,
    planIds:week?.planIds??[],agendaVersion:week?.agendaVersion??null,
    checkedAt:verified?.checkedAt??null,
    sourceDay:verified?.sourceDay??null,
    ...progress,rows,write:false,claimAllowed:false,releaseAllowed:false};

}

export function overviewProgress(range:DateRange, snapshot:Snapshot|undefined, knowledge:PlatformPanel|null,
  retirements:PlatformPanel|null, links:number|null, now=new Date()) {
  const {week,checks,tools,progress,verified}=weeklyAssignments(range,snapshot,knowledge,now);
  const inside = (day?:string|null) => !!day && day>=range.start && day<=range.end;
  const today=seoToday(now);
  const inventory = retirements && inside(retirements.sourceDay) && retirements.status!=="absent" &&
    retirements.status!=="failed" && Array.isArray(retirements.rows) &&
    Array.isArray(retirements.productionChecks) ? lifecycleLists(retirements)["410"] : null;
  const checked = inventory?.reduce((latest,row)=>{
    const check=row.evidence as {checkedAt?:string}|undefined;
    return row.evidenceType==="production" && check?.checkedAt ? Math.max(latest,Date.parse(check.checkedAt)||0) : latest;
  },0);
  const ctr = knowledge?.ctr;
  return {
    ...progress,
    models:snapshot ? checks.models : empty(), delivery:checks.delivery, growth:checks.growth, hotfix:checks.hotfix,
    links:{done:links,total:2},
    tools:week ? {done:range.start<=today ? tools.size : null,total:week.toolCap} : empty(),
    retirement:inventory ? {done:inventory.filter(r=>r.state==="effective").length,total:inventory.length} : empty(),
    retirementDay:checked ? seoToday(new Date(checked)) : null,
    ctr:ctr && inside(ctr.day) ? {done:ctr.delivered,total:ctr.target,day:ctr.day} : null,
    checkedAt:week?.agendaVersion ? verified?.checkedAt : undefined,
  };
}
