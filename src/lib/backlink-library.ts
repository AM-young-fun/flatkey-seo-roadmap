import { currentReply, visibleReply } from "./backlink-receipts";
import { currentStatus, statusLabels } from "./backlink-status";
import { legacyOutcome, stages, stoppedContact, type Backlink } from "./backlink-types";
import { editorialLabels as copy } from "./editorial-labels";
import { seoToday, workWeekDateRange } from "./seo-date-range";
import { nextSeoWorkdayDate } from "./seo-workday";
import { type FlowDisplay } from "./backlink-flow";

export function competitorHref(item:Pick<Backlink,"market"|"keyword"|"targetUrl">) {
  if (!["US","ES","BR","JP"].includes(item.market) || !item.targetUrl.startsWith("https://flatkey.ai/") ||
      !item.keyword.trim() || /[@\p{Cc}]|https?:\/\//iu.test(item.keyword)) return;
  return "/competitors?"+new URLSearchParams({q:item.keyword,country:item.market,site:"flatkey.ai"});
}

function beijing(value?:string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return seoToday(new Date(value));
}

/** Inbox checks only. A due date supplies no permission to send a message. */
export function nextInboxCheck(item:Backlink) {
  const delivered=item.history.find(h=>h.label===stages.contacted&&h.flowProof&&h.flowDigest&&h.observedAt);
  if(!delivered||!item.flow?.lastContact||item.watch||item.stage!=="contacted")return;
  const sent=beijing(item.flow.lastContact);
  if(!sent)return;
  const checks=new Set(item.history.filter(h=>h.label==="收件箱已核对"&&h.flowProof&&h.flowDigest)
    .map(h=>beijing(h.observedAt)));
  let date=sent;
  for(let n=1;n<=10;n++){
    date=nextSeoWorkdayDate(new Date(date+"T00:00:00+08:00"));
    if((n===5||n===10)&&![...checks].some(d=>d>=date))return date;
  }
}

export function publisherFollowUp(item:Backlink,flow:FlowDisplay,now:Date) {
  const lastAttempt=[item.flow?.lastContact,item.watch?.submittedAt]
    .map(beijing).filter(date=>date&&date<=seoToday(now));
  for(const e of item.history){
    const outcome=e.label==="跟进"?e.outcome??legacyOutcome(e.note??""):undefined;
    if(![stages.contacted,"已发出","已投稿","已提交","发送成功","询价已发出","已跟进回复","核实投递"].includes(e.label)&&
      !["limited","unconfirmed","bounced","uncertain"].includes(outcome??""))continue;
    const logged=beijing(e.at);
    const actual=/^(?:Codex · )?(\d{4}-\d\d-\d\d)(?: · |。)/.exec(e.note??"")?.[1];
    const date=actual&&actual<=logged?beijing(actual):logged;
    if(date&&date<=seoToday(now))lastAttempt.push(date);
  }
  const last=lastAttempt.sort().at(-1);
  if(!flow.bucket||flow.bucket==="returned"||flow.failure==="price")return {lastAttempt:last};
  if(item.stage==="contacted"&&item.flow?.lastContact&&!item.watch&&!flow.failure&&flow.bucket==="waiting"){
    return {lastAttempt:last,nextCheck:nextInboxCheck(item)};
  }
  const slot=flow.bucket==="contact"?"10:35":"10:50";
  const today=seoToday(now);
  const planned=nextSeoWorkdayDate(now,+now<Date.parse(today+"T"+slot+":00+08:00"));
  const nextCheck=item.nextDate&&beijing(item.nextDate)===item.nextDate&&item.nextDate>planned&&!flow.failure&&flow.bucket!=="quote"
    ?nextSeoWorkdayDate(new Date(item.nextDate+"T00:00:00+08:00"),true):planned;
  return {lastAttempt:last,nextCheck};
}

// Each week represents activity, not a new acquisition. Include true receipt
// dates even when the human recorded a reply in a later Beijing week.
export function activityWeeks(item:Backlink) {
  const days = [
    ...item.history.map(e=>beijing(e.at)),beijing(visibleReply(item)?.receivedAt),
    item.watch?.submittedAt, ...(item.watch?.checks.map(v=>v.date)??[]),
    item.publication?.date, item.metrics?.date,
    stoppedContact(item.history,item.watch) || item.stage==="closed" ? undefined : item.nextDate,
  ];
  const weeks=new Set(item.opportunityWeeks);
  for(const day of days) if(day && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)))
    weeks.add(workWeekDateRange(day).start);
  return weeks;
}

export function libraryMatch(item:Backlink,params:Pick<URLSearchParams,"get">,weeks:Set<string>) {
  const week=params.get("planWeek"), country=params.get("country") || params.get("dir0");
  const term=params.get("term"), target=params.get("target"), reply=params.get("reply");
  return (!week || week==="all" || weeks.has(week)) && (!country || item.market===country) &&
    (!term || item.keyword===term || !!item.relatedKeywords?.includes(term)) &&
    (!target || item.targetUrl===target && !/[?#@]/.test(target)) &&
    (!reply || (currentReply(item)?.kind??"none")===reply);
}

export function replyView(item:Backlink) {
  const reply=currentReply(item);
  if (!reply) return;
  const data=visibleReply(item);
  const status=currentStatus(item).key;
  const next=stoppedContact(item.history,item.watch) || ["closed","rejected","live","found"].includes(status)
    ? statusLabels[status] : !data ? copy.recheck : reply.kind==="auto" ? "待人工回复" : copy.wait;
  return {
    kind:reply.kind==="auto" ? "自动回复" : "人工回复",
    date:beijing(data?.receivedAt || reply.event.at),
    summary:data?.excerpt || copy.noReply, terms:data?.terms, quote:data?.quote,
    currency:data?.currencyUnspecified ? copy.currency : undefined, next,
  };
}
