import { currentReply, visibleReply } from "./backlink-receipts";
import { currentStatus, statusLabels } from "./backlink-status";
import { stoppedContact, type Backlink } from "./backlink-types";
import { editorialLabels as copy } from "./editorial-labels";
import { seoToday, workWeekDateRange } from "./seo-date-range";

export function competitorHref(item:Pick<Backlink,"market"|"keyword"|"targetUrl">) {
  if (!["US","ES","BR","JP"].includes(item.market) || !item.targetUrl.startsWith("https://flatkey.ai/") ||
      !item.keyword.trim() || /[@\p{Cc}]|https?:\/\//iu.test(item.keyword)) return;
  return "/competitors?"+new URLSearchParams({q:item.keyword,country:item.market,site:"flatkey.ai"});
}

function beijing(value?:string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return seoToday(new Date(value));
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
