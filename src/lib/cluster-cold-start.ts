import { z } from "zod";
import { validRange, shiftDay } from "./seo-date-range";

// Keep channel addresses, publisher records and evidence files in the private
// collector. The internal dashboard only accepts per-site grouped counts.
export const channelGroups = {
  ready:["verified"], completed:["live"],
  pending:["evidence","account","expired","submitted","existing","safety","blocked","ambiguous"],
  excluded:["fee","exchange","unavailable","product"],
} as const;
const domains = ["rackrate.org","modelfit.cc","rougecue.org"] as const;
const day = z.string().refine(d=>validRange({start:d,end:d}));
const count = z.number().int().nonnegative().safe();
const group = z.strictObject({
  state:z.enum(["ready","pending","excluded","completed"]),
  reason:z.enum([...channelGroups.ready,...channelGroups.pending,...channelGroups.excluded,...channelGroups.completed]),
  count:count.positive(), lastObserved:day.nullable(), undated:count,
}).refine(g=>(channelGroups[g.state] as readonly string[]).includes(g.reason) &&
  g.undated<=g.count && (g.lastObserved===null)===(g.undated===g.count));
const site = z.strictObject({
  siteDomain:z.enum(domains), total:count.positive(), ready:count, pending:count, excluded:count, completed:count,
  groups:z.array(group).min(1).max(20),
}).refine(s=>new Set(s.groups.map(g=>g.reason)).size===s.groups.length &&
  s.total===s.ready+s.pending+s.excluded+s.completed &&
  (Object.keys(channelGroups) as (keyof typeof channelGroups)[]).every(state=>
    s[state]===s.groups.filter(g=>g.state===state).reduce((sum,g)=>sum+g.count,0)) &&
  s.groups.every(g=>g.state!=="ready" || g.undated===0) &&
  s.groups.every(g=>g.reason!=="safety" || s.siteDomain==="rougecue.org"));
const coldStart = z.strictObject({
  schema:z.literal("cluster-cold-start-v1"), day, checkedAt:z.iso.datetime(),
  mode:z.enum(["daily","preview"]), status:z.enum(["verified","partial"]),
  sites:z.array(site).length(3), releaseAllowed:z.literal(false), sendAllowed:z.literal(false), paidRequests:z.literal(0),
}).refine(c=>new Set(c.sites.map(s=>s.siteDomain)).size===3 &&
  c.sites.every(s=>s.total===c.sites[0].total && (c.status==="verified" || s.ready===0) &&
    s.groups.every(g=>!g.lastObserved || g.lastObserved<=c.day)) &&
  new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(c.checkedAt))===c.day &&
  (c.mode==="preview" || Date.parse(c.checkedAt)>=Date.parse(c.day+"T11:00:00+08:00")));

export type ClusterColdStart = z.infer<typeof coldStart>;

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
