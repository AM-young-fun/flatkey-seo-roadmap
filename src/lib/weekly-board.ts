import { executionMap, JP_FROM } from "../../scripts/lib/flatkey-task-scope.cjs";
import { toolNeedsResearch } from "../../scripts/lib/flatkey-tool-day.cjs";
import { loopLabels } from "./loop-labels";
import { userCancelled } from "./flatkey-target";
import type { ReviewSnapshot as WorkflowSnapshot } from "./flatkey-editorial";
import { blogPage, editorialState, validBlogMarket } from "./flatkey-editorial";
import { currentStatus, statusLabels } from "./backlink-status";
import { visitLabels, stoppedContact, type Backlink } from "./backlink-types";

export const firstWeek="2026-12-18";
export const views={overview:"总览",keywords:"关键词建设",backlinks:"外链建设"} as const;
export type View=keyof typeof views;
const clock=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const laClock=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"});
export function day(instant:string|Date|undefined|null){
  if (!instant) return "";
  if(typeof instant==="string"&&/^\d{4}-\d\d-\d\d$/.test(instant))return Number.isFinite(Date.parse(instant))&&shift(instant,0)===instant?instant:"";
  const parsed=new Date(instant);
  return Number.isFinite(parsed.getTime())?clock.format(parsed):"";
}
export function shift(date:string,days:number){return new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10)}
export function weekOf(date:string){
  return date<firstWeek?"past":shift(date,-((new Date(date).getUTCDay()+2)%7));
}
export function period(selected?:string|null,now=new Date()){
  const today=day(now), current=weekOf(today);
  const valid=selected&&(/^\d{4}-\d\d-\d\d$/.test(selected))&&selected>=firstWeek&&selected<=shift(today,730)&&new Date(selected).getUTCDay()===5&&shift(selected,0)===selected;
  const start=selected==="past"?"past":valid?selected:current;
  return {today,laToday:laClock.format(now),current,start,end:start==="past"?shift(firstWeek,-1):shift(start,6)};
}
export function menuWeeks(current:string,latest:string,selected:string){
  const origin=current==="past"?firstWeek:current;
  const farthest=shift(origin,730);
  const until=[shift(origin,49),latest,selected].filter(x=>day(x)&&x<=farthest).sort().at(-1)!;
  const result=["past"];
  for(let date=firstWeek;date<=until;date=shift(date,7))result.push(date);
  return result;
}
type Period=ReturnType<typeof period>;
type Level="done"|"open"|"blocked"|"review"|"active"|"archived";
export type Detail={label:string;value:string;url?:string};
export type Row={id:string;kind:"keyword"|"link"|"issue"|"effect"|"asset";name:string;action:string;date:string;
  original:string;status:string;level:Level;carried:boolean;country:string;locale:string;queryLanguage?:string;toolResearch?:boolean;
  url?:string;source?:string;keyword?:string;tags?:string[];detail:Detail[];href?:string};
export function summary(rows:Row[]){
  const active=rows.filter(r=>r.level!=="archived");
  const done=active.filter(r=>r.level==="done").length;
  const carry=active.filter(r=>r.carried).length;
  return {total:active.length,added:active.length-carry,carry,done,open:active.length-done};
}
export function falls(date:string,p:Period){return Boolean(date)&&date<=p.end&&(p.start==="past"||date>=p.start)}
function placement(date:string,closed:string,p:Period,archive=false){
  if(!date||date>p.end||date<firstWeek&&p.start!=="past")return null;
  const carried=!falls(date,p);
  // Simulate no future completions. The next cohort is a forecast, never a new task or dispatch.
  if(carried&&(archive||p.start==="past"||closed&&closed<p.start||p.start>shift(p.current==="past"?firstWeek:p.current,7)))return null;
  return {carried,date:carried?p.start:date,original:date,finished:Boolean(closed&&closed<=p.end)};
}
const language=(s?:string|null)=>s?.split(/[-_]/)[0].toUpperCase()||"待核";
const labels:Record<string,string>={verified:"已验收",published:"待验收",ready:"待处理",planned:"已排期",researching:"调研中",drafting:"制作中",review_pending:"待审核",approved:"待确认",observing:"观察中",failed:"失败",blocked:"受阻"};
const kinds:Record<string,string>={blog:"新博客",optimization:"旧页优化",landing:"落地页",technical:"技术检查",research:"选题研究",cluster:"专题",review:"复查",promotion:"加推"};
export function safeHref(url?:string|null) {
  try{const u=new URL(url||"");return u.protocol==="https:"&&!u.username&&!u.password ? u.href:undefined}catch{return undefined}
}
const entry=(label:string,value?:string|number|null,url?:string|null):Detail=>({label,value:value==null||value===""?"待核":String(value),url:safeHref(url)});
const desc=(s?:string|null)=>(s||"待核").replace(/\s+/g," ").slice(0,340);
const sortRows=(a:Row,b:Row)=>a.date.localeCompare(b.date)||a.original.localeCompare(b.original)||a.id.localeCompare(b.id);
export function linkRows(items:Backlink[],p:Period,unscheduled=false){
  const rows:Row[]=[];
  for(const t of items){
    const events=[...t.history].filter(e=>day(e.at)).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    const contacted=day(t.watch?.submittedAt)||day(events.find(e=>/已联系|已发出|已投稿|已提交|发送成功/.test(e.label))?.at);
    const live=day(t.publication?.date);
    const next=day(t.nextDate);
    const original=[day(events[0]?.at),contacted,live].filter(Boolean).sort()[0]||next;
    if(unscheduled!==!original)continue;
    const asOf=events.filter(e=>day(e.at)<=p.end);
    const prior=!unscheduled&&Boolean(day(events.at(-1)?.at)>p.end||contacted>p.end||live>p.end);
    const checks=(t.watch?.checks||[]).filter(c=>day(c.date)<=p.end);
    const last=checks.at(-1);
    const history=t.history.filter(e=>day(e.at)<=p.end);
    const watch=t.watch?{...t.watch,checks}:undefined;
    const observed=currentStatus({...t,history,watch});
    const blocked=(prior||!["closed","live","replied"].includes(t.stage))&&(stoppedContact(history,watch)||observed.key==="limited"||observed.key==="unconfirmed");
    const closed=t.stage==="closed"?day(events.at(-1)?.at):"";
    const sent=Boolean((contacted&&contacted<=p.end)||(!prior&&["contacted","replied","live"].includes(t.stage)));
    const verified=Boolean(live&&live<=p.end);
    // Each follow-up represents a read-only check. No sent, blocked or live source becomes an outreach job.
    const follow=Boolean(!blocked&&!closed&&sent&&next&&next>=firstWeek&&next>original&&next<=p.end&&
      (!live||next>live)&&(!last||day(last.date)<next)&&last?.result!=="found");
    const slot=unscheduled?{date:"",original:"",carried:false,finished:false}:
      placement(follow?next:original,follow?"":closed||live,p);
    if(!slot||slot.carried&&(blocked||!follow&&sent&&!(closed&&falls(closed,p))&&!(live&&falls(live,p))))continue;
    const state=prior?asOf.at(-1)?.label||"历史记录":statusLabels[observed.key];
    const due=follow&&next<=p.today;
    const action=blocked?"停止联系":slot.finished?(verified?"已验收":"已关闭"):follow?(verified?"复查效果":"回访验收"):
      last?.result==="found"?"验收链接":t.stage==="replied"&&!prior?"核对回复":sent?"等待回复":"核实来源";
    const level:Level=blocked?"blocked":slot.finished?"done":follow?(due?"open":"active"):sent?"active":t.stage==="pending"?"review":"open";
    const detail=[entry("原始关键词",t.keyword),entry("目标市场",t.market),entry("来源页面",t.sourceUrl,t.sourceUrl),
      entry("目标页面",t.targetUrl,t.targetUrl),entry("原始计划",original),entry("已联系",contacted<=p.end?contacted:null),entry("下次回访",blocked?null:next)];
    if(!prior&&observed.reason)detail.push(entry("结果",observed.reason));
    const screening=t.profile?.screening;
    if(screening)detail.push(entry("来源语言",screening.language==="other"?screening.sourceLocale:screening.language),entry("稿件语言",screening.draftLanguage==="other"?screening.draftLocale:screening.draftLanguage));
    if(t.profile)detail.push(entry("站方规则",t.profile.checkedAt,t.profile.evidenceUrl));
    if(t.relatedKeywords?.length)detail.push(entry("关联原词",t.relatedKeywords.join(" · ")));
    if(t.competitor)detail.push(entry("竞品自然排名","#"+t.competitor.position+" · "+t.competitor.keyword,t.competitor.url));
    if(t.publication&&verified)detail.push(entry("已核链接",t.publication.anchor+" · "+t.publication.rel,t.publication.url));
    if(t.metrics&&day(t.metrics.date)<=p.end&&verified)detail.push(entry("转化记录",t.metrics.date+" · 访问 "+t.metrics.visits+" · 注册 "+t.metrics.signups+" · 付款 "+t.metrics.payers));
    else detail.push(entry("转化记录","暂无已核数据"));
    if(last)detail.push(entry("最近核对",day(last.date)+" · "+visitLabels[last.result],last.url));
    detail.push(...asOf.slice(-8).reverse().map(e=>entry(day(e.at),e.label)));
    rows.push({id:t.id,kind:"link",name:t.name,action:unscheduled&&!blocked?"核对排期":action,status:blocked?state:follow?due?"待复查":"未到期":state,level,
      carried:slot.carried||follow&&original<p.start,date:slot.date,original,country:t.market,locale:({US:"EN",ES:"ES",BR:"PT",JP:"JA",GLOBAL:"待核"})[t.market],
      keyword:t.keyword,url:safeHref(t.targetUrl),source:safeHref(t.sourceUrl),detail,href:"/backlinks?view=all&taskId="+encodeURIComponent(t.id)+"&planWeek="+p.start});
  }
  return rows.sort(sortRows);
}

export function searchRows(snapshot:WorkflowSnapshot,p:Period){
  const effective=executionMap(snapshot.flatkeyWeeks||[]);
  const rows:Row[]=[], assets:Row[]=[],issues:Row[]=[];
  const inventory=new Map<string,Row>();
  const queryUrls=new Map<string,Set<string>>();
  const termsByUrl=new Map<string,Set<string>>();
  const termKey=(term:string,market:string,locale:string)=>JSON.stringify([term,market,language(locale)]);
  const indexTerm=(url:string,term?:string|null,market?:string|null,locale?:string|null)=>{
    if(!term||!locale||!market||!safeHref(url))return;
    const key=termKey(term,market,locale);
    const urls=queryUrls.get(key)||new Set<string>();
    urls.add(url);queryUrls.set(key,urls);
    const terms=termsByUrl.get(url)||new Set<string>();
    terms.add(term);termsByUrl.set(url,terms);
  };
  const history=new Map<string,Detail[]>(), byTask=new Map<string,Detail[]>(), done=new Map<string,string>();
  const publicationsById=new Map(snapshot.publications.filter(x=>x.siteDomain==="flatkey.ai").map(x=>[x.id,x]));
  const tasksById=new Map(snapshot.tasks.filter(x=>x.siteDomain==="flatkey.ai").map(x=>[x.id,x]));
  const events=new Set<string>(), originals=new Map<string,string>();
  const delivered={blog:new Set<string>(),landing:new Set<string>(),refresh:new Set<string>(),localization:new Set<string>()};
  const count=(kind:string,url:string,date:string,lang:string,title:string,id:string,version:string,keyword:string|null,country:string|null)=>{
    const key=[url,version,kind].join("|");
    if(events.has(key)||!date||date>p.today||date>p.end||!safeHref(url))return;
    events.add(key);
    indexTerm(url,keyword,country,lang);
    const prior=originals.get(url);
    if(!prior||prior>date)originals.set(url,date);
    const category=kind==="source_blog"?"blog":kind==="landing"||kind==="cluster"?"landing":kind==="prompt"?"prompt":
      kind==="optimization"?"refresh":kind==="translation"||kind==="backfill_translation"?"localization":null;
    if(!category)return;
    if(category!=="prompt"&&falls(date,p))delivered[category].add(url);
    const trail=history.get(url)||[];
    trail.push(entry(date,({blog:"首发",landing:"页面上线",refresh:"优化",localization:"语言版本",prompt:"Prompt"})[category]+" · "+version));
    history.set(url,trail);
    const item:Row={id:key,kind:"asset",name:title||keyword||url,keyword:keyword||undefined,url:safeHref(url),action:({blog:"博客首发",landing:"落地页",refresh:"旧页优化",localization:"语言版本",prompt:"Prompt"})[category],
      country:country||"待核",locale:language(lang),carried:false,date,original:date,level:"done",status:"已上线",
      detail:[entry("关联任务",id),entry("原词",keyword),entry("版本",version)]};
    if(falls(date,p))assets.push(item);
    const current=inventory.get(url);
    if(!current||date>current.date)inventory.set(url,item);
  };
  for(const x of snapshot.publications){
    if(x.siteDomain!=="flatkey.ai"||!["verified","published"].includes(x.status))continue;
    count(x.kind,x.pageUrl,day(x.publishedAt),x.language||"",x.title,x.taskId,x.contentVersion,x.keyword,x.country);
    if(x.status==="verified"&&x.verifiedAt&&x.kind!=="translation"&&x.kind!=="backfill_translation"&&(!tasksById.get(x.taskId)?.contentVersion||tasksById.get(x.taskId)?.contentVersion===x.contentVersion))done.set(x.taskId,day(x.verifiedAt));
  }
  for(const archive of snapshot.historicalImports){
    if(archive.siteDomain!=="flatkey.ai")continue;
    for(const x of archive.publications)if(x.verificationState!=="published_unverified")
      count(x.kind,x.pageUrl,day(x.publishedAt),x.language,x.title,x.sourceTaskId,x.contentVersion,x.keyword,x.country);
  }
  for(const o of snapshot.optimizations){
    if(o.siteDomain!=="flatkey.ai")continue;
    const b=o.baseline;
    const log=byTask.get(o.taskId)||[];
    log.push(entry("改前 · "+b.source,b.periodStart+" – "+b.periodEnd+" · "+b.timezone+" · 点击 "+(b.clicks??"—")+" · 展示 "+(b.impressions??"—")+" · 自然访问 "+(b.organicVisits??"—")));
    for(const v of [...o.observations].sort((a,b)=>b.checkedAt.localeCompare(a.checkedAt))){
      if(day(v.checkedAt)>p.end)continue;
      const c=v.comparison;
      const label=day(v.checkedAt)+" · "+v.windowDays+" 天";
      if(!c||c.status!=="comparable"){log.push(entry(label,"不可直接比较 · "+desc(c?.reason||v.note)));continue;}
      const before=c.before,after=c.after;
      log.push(entry(label+" · "+c.source,before.periodStart+" – "+before.periodEnd+" → "+after.periodStart+" – "+after.periodEnd+" · "+c.timezone));
      const fields=c.source==="GSC"?{clicks:"点击",impressions:"展示",ctr:"点击率",averagePosition:"平均位置"}:
        {organicVisits:"自然访问",registrations:"注册",activation:"激活",payment:"付款"};
      for(const [k,label] of Object.entries(fields)){
        const field=k as keyof typeof before.metrics;
        const a=before.metrics[field],b=after.metrics[field];
        if(a==null&&b==null)continue;
        const fmt=(n:number|null)=>n==null?"—":k==="ctr"?(n*100).toFixed(2)+"%":String(Math.round(n*100)/100);
        log.push(entry(label,fmt(a)+" → "+fmt(b)));
      }
    }
    byTask.set(o.taskId,log);
    const latest=[...o.changes].filter(x=>x.publicationId).sort((a,b)=>b.changedAt.localeCompare(a.changedAt))[0];
    if(!latest)continue;
    const published=publicationsById.get(latest.publicationId!);
    if(!published||published.pageUrl!==o.pageUrl||published.contentVersion!==latest.contentVersion||!["verified","published"].includes(published.status))continue;
    for(const days of [7,14,28]){
      const date=shift(laClock.format(new Date(published.publishedAt)),days+1);
      if(date>p.laToday||date>p.end)continue;
      const checks=o.observations.filter(v=>v.comparison?.changeId===latest.id&&Number(v.windowDays)===days&&v.comparison.status==="comparable"&&day(v.checkedAt)<=p.today);
      const checked=checks.map(v=>day(v.checkedAt)).filter(Boolean).sort()[0]||"";
      const stage=placement(date,checked,p);
      if(!stage)continue;
      rows.push({id:o.id+"-"+days,kind:"effect",name:o.keyword,action:days+" 天复查",url:safeHref(o.pageUrl),date:stage.date,original:date,
        carried:stage.carried,locale:language(o.language),country:o.country,level:stage.finished?"done":"open",status:stage.finished?"已复查":"待复查",detail:[entry("原任务",o.taskId),entry("版本",latest.contentVersion),...log],href:"/work/"+encodeURIComponent(o.taskId)+"?planWeek="+p.start});
    }
  }
  for(const t of snapshot.tasks){
    if(t.siteDomain!=="flatkey.ai"||t.deletedAt||t.channel==="product"||t.channel==="github"||t.kind==="promotion")continue;
    const blog=blogPage(t)&&!["technical","review"].includes(t.kind);
    const old=Boolean(blog&&t.language&&((t.language.split(/[-_]/)[0]==="ja" && day(t.dueAt)<JP_FROM) || !["en","es","pt","ja"].includes(t.language.split(/[-_]/)[0])));
    const missing=blog&&!old&&!validBlogMarket(t);
    const cancelled=userCancelled(t);
    const item=effective.get(t.id);
    const verified=["verified","observing"].includes(t.status);
    const closed=item?.completed||((verified||cancelled)&&done.get(t.id))||(verified?day(t.updatedAt):"");
    const original=day(t.dueAt);
    const slot=placement(cancelled?closed||original:item?.completed||item?.date||original,closed,p,old||cancelled);
    if(!slot)continue;
    slot.original=original;
    if(!cancelled&&item?.date&&!item.completed)slot.carried=item.date!==original;
    const review=editorialState(t);
    const r=review==="invalid"||review==="stale"?undefined:t.editorialReview;
    const needsResearch=!slot.finished&&!cancelled&&["planned","ready","researching"].includes(t.status)&&
      toolNeedsResearch(t,item);
    const rawLanguage=needsResearch?undefined:r?.queryLanguage||t.wordLanguage||undefined;
    const reviewLabel={held:"AI 已通过 · 待确认",pending:"待独立审核",invalid:"审核记录无效",stale:"内容变更 · 待复审",revise:"退回修改"}[review];
    const blocked=missing||needsResearch||["failed","blocked"].includes(t.status)||["invalid","stale","revise"].includes(review);
    const status=slot.finished?"已完成":cancelled?"用户已取消":old?"仅保留历史":missing?"核对语言与市场":closed&&closed>p.end?"已顺延":needsResearch?loopLabels.research:review!=="pending"?reviewLabel:labels[t.status]||t.status;
    const level:Level=old&&p.start!=="past"?"archived":slot.finished?"done":old||cancelled?"archived":blocked?"blocked":review==="held"||["approved","review_pending"].includes(t.status)?"review":["drafting","researching","published"].includes(t.status)?"active":"open";
    const detail=[entry("原任务",t.id),entry("原定日期",slot.original),entry("原词语言",rawLanguage),entry("页面语言",t.language),entry("市场",t.country),entry("任务",t.title)];
    if(t.topicId)detail.push(entry("选题",t.topicId));
    if(t.brief?.reason)detail.push(entry("选题依据",desc(t.brief.reason)));
    if(t.failureReason)detail.push(entry("受阻原因",desc(t.failureReason)));
    if(t.research?.intent)detail.push(entry("意图",desc(t.research.intent)));
    if(blog&&!old&&!cancelled&&!slot.finished)detail.push(entry("独立审核",reviewLabel));
    if(t.contentVersion)detail.push(entry("当前版本",t.contentVersion));
    if(r)detail.push(entry("目标读者",r.audience),entry("独有内容",r.contribution),entry("写稿",r.writer),entry("审核",r.reviewer+" · "+day(r.reviewedAt)),
      entry("AI 评分",Object.values(r.scores).reduce((a,b)=>a+b,0)+" / 100"),entry("意见",r.feedback),...r.blockers.map(s=>entry("否决项",s)));
    if(needsResearch)detail.push(entry("下一步","核实原词、语言、市场和对应网址"));
    else if(!old&&!cancelled&&!slot.finished)detail.push(entry("下一步",review==="held"?"保留草稿，等待确认":blog?(missing?"核实原词、语言、市场和对应网址":review==="pending"?"完善草稿并提交独立审核":review==="revise"?"按审核意见修订并重新送审":"重新核对当前版本并送审"):desc(t.nextAction||"待核")));
    detail.push(...(byTask.get(t.id)||[]));
    if(t.pageUrl)detail.push(...(history.get(t.pageUrl)||[]));
    if(t.keyword&&t.country&&t.language){
      const matches=queryUrls.get(termKey(t.keyword,t.country,t.language))||[];
      for(const url of matches)if(url!==t.pageUrl)detail.push(entry("同市场原词落点",url,url));
    }
    for(const issue of snapshot.issues){
      if(issue.siteDomain!=="flatkey.ai"||day(issue.firstSeenAt)>p.end||issue.taskId!==t.id&&(!t.pageUrl||issue.pageUrl!==t.pageUrl))continue;
      detail.push(entry(issue.priority+" · "+(issue.resolvedAt&&day(issue.resolvedAt)<=p.end?"已解决":"待处理"),desc(issue.title)));
    }
    rows.push({id:t.id,kind:"keyword",name:t.keyword||t.title,keyword:t.keyword||undefined,locale:language(t.language),country:t.country||"待核",
      ...(needsResearch?{toolResearch:true}:{}),
      queryLanguage:rawLanguage,url:safeHref(t.pageUrl),action:t.capacityClass==="authorized_hotspot_extra"?"追热点":t.capacityClass==="authorized_weekly_growth_extra"||t.capacityClass==="authorized_uncensored_extra"?"加推":t.pageType==="tool"?"工具页":kinds[t.kind]||t.kind,
      tags:[t.topicId,t.capacityClass,t.title].filter(Boolean) as string[],date:slot.date,original:slot.original,carried:slot.carried,status,level,detail,
      href:"/work/"+encodeURIComponent(t.id)+"?planWeek="+p.start});
  }
  for(const i of snapshot.issues){
    if(i.siteDomain!=="flatkey.ai")continue;
    const slot=placement(day(i.firstSeenAt),day(i.resolvedAt),p);
    if(!slot)continue;
    issues.push({id:i.id,kind:"issue",locale:"—",country:"—",name:i.title,action:i.priority+" · 异常跟进",
      date:slot.date,original:slot.original,carried:slot.carried,level:slot.finished?"done":"blocked",status:slot.finished?"已解决":"待处理",url:safeHref(i.pageUrl),
      detail:[entry("影响",desc(i.impact)),entry("下一步",desc(i.nextAction)),entry("原任务",i.taskId)]});
  }
  for(const asset of new Set([...assets,...inventory.values()]))if(asset.url){
    asset.original=originals.get(asset.url)||asset.date;
    const keywords=termsByUrl.get(asset.url);
    if(keywords?.size)asset.tags=[...keywords];
    for(const val of keywords||[])if(val!==asset.keyword)asset.detail.push(entry("历史原词",val));
    asset.detail.push(...(byTask.get(asset.detail[0].value)||[]));
    asset.detail.push(entry("最早可核记录",asset.original),...(history.get(asset.url)||[]).sort((a,b)=>b.label.localeCompare(a.label)));
  }
  return {keywords:rows.sort(sortRows),inventory:[...inventory.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)),assets:assets.sort(sortRows),issues:issues.sort(sortRows),
    published:{blogs:delivered.blog.size,landings:delivered.landing.size,refresh:delivered.refresh.size,languages:delivered.localization.size}};
}
