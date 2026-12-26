import { z } from "zod";
import type { ReviewSnapshot } from "./flatkey-editorial";
import { seoToday, type DateRange } from "./seo-date-range";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const stamp = z.iso.datetime({offset:true});
const locales = {
  "en-US": {market:"US",prefix:"",language:"en"},
  "es-ES": {market:"ES",prefix:"es/",language:"es"},
  "pt-BR": {market:"BR",prefix:"pt/",language:"pt"},
  "ja-JP": {market:"JP",prefix:"ja/",language:"ja"},
} as const;
const order = z.strictObject({
  orderId:z.string().regex(/^ed-[a-f0-9]{24}$/),
  sourceHash:digest, contentHash:digest,
  locale:z.enum(["en-US","es-ES","pt-BR","ja-JP"]),
  query:z.string().min(1).max(300).refine(q=>q.trim().length>0 &&
    !/https?:\/\/|@|\b(?:sk|pk|fk-ak)-[\w-]{8,}|bearer\s+\w+|\p{Cc}/iu.test(q)),
  url:z.string().max(512).regex(/^https:\/\/flatkey\.ai\/(?:(?:es|pt|ja)\/)?blog\/[a-z0-9][a-z0-9_-]*$/),
  kind:z.enum(["new","refresh"]), planned:z.iso.date(), firstPublished:stamp, version:stamp,
  score:z.number().int().min(90).max(100),
  desktop:z.literal(true),mobile:z.literal(true),http:z.literal(200),selfCanonical:z.literal(true),
  sitemap:z.literal(true), published:z.literal(true),
}).refine(r=>r.url.startsWith("https://flatkey.ai/"+locales[r.locale].prefix+"blog/") &&
  r.sourceHash!==r.contentHash &&
  (r.kind==="new"?seoToday(new Date(r.firstPublished))===seoToday(new Date(r.version)):
    Date.parse(r.firstPublished)<Date.parse(r.version)));

// Display evidence only. This schema is deliberately not a workflow mutation,
// a write grant or an alternative to any editorial or CMS confirmation gate.
export const blogReadbackSchema = z.strictObject({
  source:z.literal("cms-public-readback-v1"), checkedAt:stamp, receipt:digest,
  releaseAllowed:z.literal(false),rows:z.array(order).min(1).max(150),
}).refine(r=>new Set(r.rows.map(x=>x.orderId)).size===r.rows.length &&
  new Set(r.rows.map(x=>x.url)).size===r.rows.length &&
  r.rows.every(x=>Math.max(Date.parse(x.firstPublished),Date.parse(x.version))<=Date.parse(r.checkedAt) && x.planned<=seoToday(new Date(r.checkedAt))));
export type BlogReadback = z.infer<typeof blogReadbackSchema>;

type Evidence = Pick<ReviewSnapshot,"flatkeyWeeks"|"publications"|"historicalImports">;
export function pendingBlogReadbacks(report:BlogReadback|undefined, data:Evidence, week:DateRange) {
  if (!report) return;
  const slots = (data.flatkeyWeeks??[]).flatMap(w=>w.slots.filter(s=>s.order));
  const rows = report.rows.flatMap(r=>{
    // The week is determined by the actual Beijing publication/update day.
    const date = seoToday(new Date(r.kind==="new"?r.firstPublished:r.version));
    if(date<week.start || date>week.end)return [];
    const {market,language}=locales[r.locale];
    const options = slots.filter(s=>s.order?.id===r.orderId);
    const slot = options.length===1 ? options[0] : undefined;
    const o=slot?.order;
    // GPU capacity is a scheduling signal. It must not invalidate a verified
    // production readback for the original order.
    const bound = Boolean(slot && o && o.sourceHash===r.sourceHash &&
      slot.date===r.planned && slot.kind===r.kind && slot.country===market && slot.language===r.locale &&
      o.country===market && o.keyword===r.query && o.pageUrl===r.url && (!o.draftHash || o.draftHash===r.contentHash) &&
      o.queryLanguage?.split("-")[0]===language && (!o.taskId || !slot.taskId || slot.taskId===o.taskId));
    const taskId=bound ? slot?.taskId || o?.taskId : undefined;
    const sameVersion=(x:{pageUrl:string;contentVersion:string;kind:string;publishedAt:string;language?:string|null;country?:string|null})=>
      x.pageUrl===r.url && (x.contentVersion===r.contentHash || x.contentVersion==="sha256:"+r.contentHash) &&
      x.kind===(r.kind==="new"?"source_blog":"optimization") && x.country===market &&
      (x.language===r.locale || x.language===language) && Number.isFinite(Date.parse(x.publishedAt)) &&
      seoToday(new Date(x.publishedAt))===date;
    if(taskId && (data.publications.some(x=>x.siteDomain==="flatkey.ai" && x.taskId===taskId &&
      (x.status==="verified"||x.status==="published") && sameVersion(x)) ||
      data.historicalImports.some(a=>a.siteDomain==="flatkey.ai" && a.publications.some(x=>
        x.sourceTaskId===taskId && ["live_verified","artifact_verified"].includes(x.verificationState) && sameVersion(x))))) return [];
    const state = !bound ? "recheck" as const : taskId ? "receipt" as const : "binding" as const;
    return [{orderId:r.orderId,planned:r.planned,date,locale:r.locale,query:r.query,url:r.url,
      kind:r.kind,score:r.score,state}];
  });
  if(!rows.length)return;
  rows.sort((a,b)=>b.date.localeCompare(a.date)||a.kind.localeCompare(b.kind)||a.url.localeCompare(b.url));
  return {checkedAt:report.checkedAt,rows};
}
export type PendingBlogReadbacks=NonNullable<ReturnType<typeof pendingBlogReadbacks>>;
