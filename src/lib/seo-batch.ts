import { createHash } from "node:crypto";
import { z } from "zod";
import { seoToday, shiftDay } from "./seo-date-range";

const count=z.int().nonnegative().max(1e9);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const host=z.enum(["flatkey.ai","mochichatbot.com","jev-llm.com","rackrate.org","modelfit.cc","rougecue.org"]);
const daily=z.strictObject({site:host,source:hash,clicks:count,impressions:count,position:z.number().positive().max(1e5).nullable()})
  .refine(r=>r.clicks<=r.impressions && (r.position===null)===(r.impressions===0));
const page=z.strictObject({
  path:z.string().max(350).regex(/^\/(?:[a-z]{2}\/)?(?:blog\/[a-z0-9_-]+|pricing|models\/[a-zA-Z0-9_./-]+|tools\/[a-zA-Z0-9_./-]+)$/)
    .refine(p=>!p.includes("//")&&!p.includes("..")&&!p.includes("/./")),
  impressions:count, clicks:count, position:z.number().positive().max(1e5),owner:z.enum(["existing","unconfirmed"])
}).refine(r=>r.impressions>=500&&r.clicks<=r.impressions);
const term=z.strictObject({
  query:z.string().min(1).max(250).regex(/^[^<>@\p{Cc}\p{Cf}]+$/u).refine(q=>!!q.trim()),
  impressions:count,clicks:count,position:z.number().positive().max(1e5),
}).refine(r=>r.impressions>0&&r.clicks<=r.impressions);
export const batchSchema=z.strictObject({
  day:z.iso.date(), cutoff:z.iso.date(), capturedAt:z.iso.datetime(), source:z.literal("browser-research-v1"),
  status:z.literal("partial"), releaseAllowed:z.literal(false), snapshot:hash, platformCheck:hash,
  pages:count,queries:count,owned:count,archived:count,unlisted:count,unconfirmed:count,
  checks:count,missingPeriods:count,missingSiteDays:count,missingReports:count,
  daily:z.array(daily).max(6),focus:z.array(page).max(15),terms:z.array(term).max(15).optional()
}).refine(b=>b.cutoff===shiftDay(b.day,-2)&&seoToday(new Date(b.capturedAt))===b.day&&
  (!b.terms||(b.terms.length<=b.queries&&new Set(b.terms.map(t=>t.query)).size===b.terms.length))&&
  b.pages===b.owned+b.archived+b.unlisted+b.unconfirmed&&b.focus.length<=b.owned+b.unconfirmed&&
  b.focus.filter(p=>p.owner==="existing").length<=b.owned&&b.focus.filter(p=>p.owner==="unconfirmed").length<=b.unconfirmed&&
  b.missingPeriods+b.missingSiteDays+b.missingReports<=b.checks&&
  new Set(b.focus.map(p=>p.path)).size===b.focus.length&&new Set(b.daily.map(p=>p.site)).size===b.daily.length);
export type Batch=z.infer<typeof batchSchema>;
export const batchDigest=(b:Batch)=>createHash("sha256").update(JSON.stringify(batchSchema.parse(b))).digest("hex");
export const readArgs=z.strictObject({day:z.iso.date()});
export const saveArgs=z.strictObject({expectedRevision:count,report:batchSchema});
export type BatchRecord={report:Batch;revision:number;digest:string};
export function advanceBatch(current:BatchRecord|null,request:unknown,now=new Date()):BatchRecord {
  const {expectedRevision,report}=saveArgs.parse(request);
  if(report.day!==seoToday(now)||Date.parse(report.capturedAt)>now.getTime())throw Error("invalid_date");
  const digest=batchDigest(report);
  if(current?.digest===digest)return current;
  if((current?.revision??0)!==expectedRevision)throw Error("revision_conflict");
  if(current&&(current.report.day!==report.day||Date.parse(current.report.capturedAt)>Date.parse(report.capturedAt)||
    current.report.daily.some(r=>!report.daily.some(s=>s.site===r.site&&s.source===r.source&&JSON.stringify(r)===JSON.stringify(s)))||
    (current.report.snapshot===report.snapshot&&
      (JSON.stringify(current.report.focus)!==JSON.stringify(report.focus)||
       JSON.stringify(current.report.terms)!==JSON.stringify(report.terms)||
       current.report.pages!==report.pages||current.report.queries!==report.queries||
       current.report.archived!==report.archived||current.report.owned!==report.owned||
       current.report.unlisted!==report.unlisted||current.report.unconfirmed!==report.unconfirmed))||
    (current.report.platformCheck===report.platformCheck&&
      (current.report.missingPeriods!==report.missingPeriods||current.report.missingReports!==report.missingReports||
       current.report.missingSiteDays!==report.missingSiteDays||current.report.checks!==report.checks))))
    throw Error("source_conflict");
  return {revision:expectedRevision+1,digest,report};
}
