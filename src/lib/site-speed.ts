import { z } from "zod";
import { seoToday } from "./seo-date-range";

const n=z.number().int().min(0).max(10000000);
const counts={pages:n,mobile:n,desktop:n,paired:n,unresolved:n,failed:n,alerts:n,field:n,origin:n};
type Totals=Record<keyof typeof counts,number>;
const plausible=(r:Totals)=>r.mobile+r.desktop-r.paired<=r.pages-r.unresolved &&
  r.paired<=Math.min(r.mobile,r.desktop) && r.failed<=2*(r.pages-r.unresolved)-r.mobile-r.desktop &&
  r.alerts<=r.mobile+r.desktop && r.field+r.origin<=r.mobile+r.desktop;
const part=(names:readonly string[])=>z.array(z.strictObject({name:z.enum(names),...counts})
  .refine(r=>r.pages>0&&plausible(r))).max(names.length);

const locales=["en","zh","es","fr","pt","ru","ja","vi","de","id"] as const;
const publicPath=z.string().regex(/^\/[a-zA-Z0-9_~-][a-zA-Z0-9._~/-]{0,299}$/)
 .refine(p=>!/(?:\.\.|\/\/|\d{10,}|\/\.(?:\/|$)|\/(?:api|_next|private|login|log-in|signin|sign-in|sign-up|signup|auth|oauth|account|admin|dashboard|console|settings|logout|register|checkout|billing|user|profile|internal|[45]0[0134])(?:\/|$))/i.test(p));
const device=z.enum(["ok","held","retest","stale","missing","failed"]);
const missing=z.strictObject({path:publicPath,locale:z.enum([...locales,"other"]),mobile:device,desktop:device})
 .refine(p=>(p.mobile!=="ok"||p.desktop!=="ok")&&((p.mobile==="held")===(p.desktop==="held")));
function consistent(list:z.infer<typeof missing>[],pending:number,total:Totals,retests:number){
  const n=(f:(p:z.infer<typeof missing>)=>boolean)=>list.filter(f).length;
  return pending>=total.pages-total.paired&&pending<=Math.min(total.pages,total.pages-total.paired+retests)
    && list.length<=pending && new Set(list.map(p=>p.path)).size===list.length
    && n(p=>p.mobile==="held")<=total.unresolved
    && n(p=>p.mobile==="retest")+n(p=>p.desktop==="retest")<=retests
    && n(p=>p.mobile==="failed")+n(p=>p.desktop==="failed")<=total.failed
    && n(p=>p.mobile==="ok")<=total.mobile&&n(p=>p.desktop==="ok")<=total.desktop;
}
const schema=z.strictObject({
  day:z.iso.date(),at:z.iso.datetime(),source:z.string().regex(/^[a-f0-9]{64}$/),
  status:z.enum(["complete","partial"]),reconciled:z.boolean(),roots:n,total:z.strictObject(counts).refine(plausible),
  sections:part(["compute","models","prompts","docs","blog","tools","compare","pricing","other"]),
  locales:part(["en","zh","es","fr","pt","ru","ja","vi","de","id","other"]),
  pending:n,missing:z.array(missing).max(5000),groups:n,retests:n,reopened:n,observing:n,verified:n
}).refine(r=>seoToday(new Date(r.at))===r.day &&
  consistent(r.missing,r.pending,r.total,r.retests) &&
  (r.status==="partial"||r.reconciled&&r.total.pages>0&&r.total.paired===r.total.pages&&r.retests===0) &&
  [r.sections,r.locales].every(list=>new Set(list.map(row=>row.name)).size===list.length &&
    (Object.keys(counts) as (keyof Totals)[]).every(key=>list.reduce((v,row)=>v+row[key],0)===r.total[key])));
export type SiteSpeed=z.infer<typeof schema>;
export function verifiedSiteSpeed(input:unknown,day:unknown,asOf:number){
  const parsed=schema.safeParse(input);
  return parsed.success && typeof day==="string" && parsed.data.day<=day && Date.parse(parsed.data.at)<=asOf;
}

const reason=z.enum(["locale_not_yet_supported","target_url_missing","target_url_scope_invalid","version_stale",
  "source_pair_mismatch","availability_readback_incomplete","original_query_language_missing","language_inventory_missing",
  "existing_reservation","local_demand_missing","version_not_verified"]);
const languageRow=z.strictObject({locale:z.enum(locales),status:z.enum(["pending","available","blocked","unsupported"]),reason:reason.nullable()})
 .refine(r=>r.status==="unsupported"?r.reason==="locale_not_yet_supported":r.status==="blocked"?
    r.reason!==null&&r.reason!=="locale_not_yet_supported":r.reason===null);
const tools=z.strictObject({day:z.iso.date(),week:z.iso.date(),at:z.iso.datetime(),source:z.string().regex(/^[a-f0-9]{64}$/),
 items:z.array(z.strictObject({path:publicPath.refine(p=>/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(p)),
   version:n.positive(),rows:z.array(languageRow).length(locales.length)
    .refine(list=>new Set(list.map(x=>x.locale)).size===locales.length)})).max(100)
}).refine(r=>new Set(r.items.map(t=>t.path)).size===r.items.length && seoToday(new Date(r.at))===r.day &&
  new Date(r.week).getUTCDay()===5&&r.day>=r.week&&Date.parse(r.day)-Date.parse(r.week)<7*86400000);
export type ToolLanguages=z.infer<typeof tools>;
export function verifiedToolLanguages(input:unknown,day:unknown,asOf:number){
 const parsed=tools.safeParse(input);
 return parsed.success&&typeof day==="string"&&parsed.data.day<=day&&Date.parse(parsed.data.at)<=asOf;
}
