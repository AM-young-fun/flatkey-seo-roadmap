import { validRange, shiftDay } from "./seo-date-range";
import { coldStart, type ClusterColdStart, type SignalRecord } from "./seo-signals";
export { channelGroups, type ClusterColdStart } from "./seo-signals";

export function verifiedColdStart(raw:unknown, sourceDay:unknown, asOf=Date.now()):ClusterColdStart|null {
  if (!raw || typeof sourceDay!=="string" || !validRange({start:sourceDay,end:sourceDay})) return null;
  const {data}=coldStart.safeParse(raw);
  if (!data || !Number.isFinite(asOf) || Date.parse(data.checkedAt)>asOf) return null;
  if (data.mode==="daily"?data.day!==sourceDay:data.day<sourceDay) return null;
  return data;
}

export function coldStartWeek(raw:unknown,sourceDay:unknown,week:{today:string;start:string;end:string}) {
  const value=verifiedColdStart(raw,sourceDay);
  if (!value || value.day>week.today || value.day<week.start || value.day>week.end) return null;
  const checkAt=value.day+"T11:00:00+08:00";
  const nextDay=Date.parse(value.checkedAt)<Date.parse(checkAt)?value.day:shiftDay(value.day,1);
  return {...value,stale:value.day<week.today,nextDay};
}

export function latestColdStart(ordinary:ReturnType<typeof coldStartWeek>,record:SignalRecord|null,
    week:{today:string;start:string;end:string}){
  const r=record?.report;
  if(r?.channel!=="cold-start"||r.review.mode!=="preview"||r.review.status!=="verified"||
    r.review.day!==r.day||r.observedAt!==r.review.checkedAt)return ordinary;
  const manual=coldStartWeek(r.review,r.day,week);
  if(!manual||ordinary&&Date.parse(manual.checkedAt)<=Date.parse(ordinary.checkedAt))return ordinary;
  return manual;
}
