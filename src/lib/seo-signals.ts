import { createHash } from "node:crypto";
import { z } from "zod";

// Self-contained so the local stdio client and the authenticated collector use identical canonical bytes.
const date = z.iso.date();
const count = z.int().nonnegative().max(1_000_000_000);
const score = z.number().min(0).max(100);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().min(1).max(300).regex(/^[^<>@\p{Cc}\p{Cf}]+$/u).refine(s => Boolean(s.trim()));
const today = (d:Date) => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(d);
const offset = (day:string,n:number) => new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const base = {day:date, observedAt:z.iso.datetime(), source:hash, site:z.literal("flatkey.ai"), releaseAllowed:z.literal(false)};
const platform = z.strictObject({label:text,prompts:count,pages:count,pausedLabel:z.boolean()});
const organicRow=z.strictObject({keyword:text,country:z.string().regex(/^[A-Z]{2}$/),rank:z.int().min(1).max(100),
  url:z.string().max(1000).url().regex(/^https:\/\/flatkey\.ai\//),updated:text});
const ahrefs = z.strictObject({...base,channel:z.literal("ahrefs"),urUrl:z.literal("https://flatkey.ai/"),
  rankings:z.array(organicRow).max(400).optional(),
  metrics:z.strictObject({dr:score,ur:score,backlinks:count,referringDomains:count,organicTraffic:count,organicKeywords:count,top3OrganicKeywords:count}),
  visibility:z.strictObject({prompts:count,pages:count,platforms:z.array(platform).max(20)})})
  .refine(r=>r.metrics.referringDomains<=r.metrics.backlinks && r.metrics.top3OrganicKeywords<=r.metrics.organicKeywords &&
    (!r.rankings || (new Set(r.rankings.map(t=>t.keyword)).size===r.metrics.organicKeywords &&
      new Set(r.rankings.filter(t=>t.rank<=3).map(t=>t.keyword)).size===r.metrics.top3OrganicKeywords &&
      new Set(r.rankings.map(t=>t.country+"|"+t.keyword)).size===r.rankings.length)) &&
    new Set(r.visibility.platforms.map(p=>p.label)).size===r.visibility.platforms.length);
const official = new Set(["www.anthropic.com","anthropic.com","ai.google.dev","aistudio.google.com","blog.google","deepmind.google",
  "developers.googleblog.com","openai.com","developers.openai.com","platform.openai.com","api-docs.deepseek.com","x.ai",
  "docs.grok.com","docs.x.ai","www.minimax.io","qwenlm.github.io","mistral.ai","z.ai","www.kimi.com","docs.mistral.ai"]);
const url = z.url({protocol:/^https$/}).max(450).refine(s=>{
  const u=new URL(s);
  return !u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.href===s&&u.pathname!=="/"&&official.has(u.hostname);
});
const topic = z.strictObject({title:text,date,sourceUrl:url,sourceHash:hash});
const topics = z.strictObject({...base,channel:z.literal("topics"),items:z.array(topic).min(1).max(30)})
  .refine(r=>r.items.every(i=>i.date>=offset(r.day,-6)&&i.date<=r.day) &&
    new Set(r.items.map(i=>i.title.toLowerCase())).size===r.items.length);
const comparison = z.strictObject({intent:text,titleSnippet:text,structure:text,internalLinks:text,technical:text});
const publicResult=z.url({protocol:/^https$/}).max(500).refine(value=>{
  const u=new URL(value);
  return value===u.href&&!u.port&&!u.username&&!u.password&&!u.hash&&
    /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(u.hostname)&&!/\.(local|internal|localhost)$/.test(u.hostname)&&
    (!u.search||(u.hostname==="www.youtube.com"&&u.pathname==="/watch"&&/^\?v=[a-zA-Z0-9_-]{11}$/.test(u.search)));
});
const result = z.strictObject({rank:z.int().min(1).max(10),url:publicResult,bodyVerified:z.boolean(),angle:text});
const pair = z.strictObject({
  path:z.string().max(320).regex(/^\/(?:(?:es|pt)\/)?(?:blog|models|tools)\/[a-zA-Z0-9_~-]+(?:\/[a-zA-Z0-9_~-]+)*$/),
  query:text.refine(s=>!/(?:https?:\/\/|(?:\d[\s-]*){9,}|\b(?:sk|pk)-[a-z0-9_-]{10,})/i.test(s)),country:z.string().regex(/^[A-Z]{2}$/),
  queryLanguage:text,impressions:count.min(100),clicks:count,position:z.number().min(1).max(10),visits:count.nullable(),
  pairVerified:z.boolean(),finalityConfirmed:z.boolean(),validThrough:z.iso.datetime().nullable(),comparison,
  hypotheses:z.array(text).max(10),gaps:z.array(text).max(12),results:z.array(result).max(10)
}).refine(r=>(r.clicks/r.impressions<(r.position<=3 ? .03 : r.position<=5 ? .02 : .01) ||
  r.impressions>=1000 && r.clicks/r.impressions<.015) &&
  r.results.every((v,i)=>v.rank===i+1)&&new Set(r.results.map(v=>v.url)).size===r.results.length);
const ctr = z.strictObject({...base,channel:z.literal("ctr"),start:date,end:date,items:z.array(pair).min(1).max(60)})
  .refine(r=>r.start===offset(r.end,-27)&&r.end<r.day&&r.end>=offset(r.day,-7)&&
    new Set(r.items.map(t=>JSON.stringify([t.path,t.query,t.country]))).size===r.items.length);
const registrationPeriod=z.strictObject({start:date,end:date,registrations:count,organicRegistrations:count,
  allSource:hash,organicSource:hash}).refine(p=>p.organicRegistrations<=p.registrations);
const registration=z.strictObject({...base,channel:z.literal("registration"),property:z.literal("541304395"),
  timezone:z.literal("America/Los_Angeles"),registrationScope:z.literal("property-distinct-first-user-v1"),
  event:z.literal("sign_up_success"),metric:z.literal("totalUsers"),periods:z.tuple([registrationPeriod,registrationPeriod])
}).refine(r=>{
  // Freeze at the scheduled 11:00 Beijing slot, even for an afternoon recovery.
  const end=offset(r.day,-2),start=offset(end,-((new Date(end).getUTCDay()+2)%7));
  return r.periods.every((p,i)=>p.start===offset(start,-7*i)&&p.end===offset(end,-7*i))&&
    new Set(r.periods.flatMap(p=>[p.allSource,p.organicSource])).size===4;
});
export const signalSchema=z.discriminatedUnion("channel",[ahrefs,topics,ctr,registration])
  .refine(r=>today(new Date(r.observedAt))===r.day);
export const readSignalArgs=z.strictObject({day:date,channel:z.enum(["ahrefs","topics","ctr","registration"])});
export const saveSignalArgs=z.strictObject({expectedRevision:count,report:signalSchema});
export type Signal=z.infer<typeof signalSchema>;
export type SignalRecord={revision:number;digest:string;report:Signal};
export const signalDigest=(r:Signal)=>createHash("sha256").update(JSON.stringify(signalSchema.parse(r))).digest("hex");
export function advanceSignal(previous:SignalRecord|null,input:unknown,now=new Date()):SignalRecord{
  const {report,expectedRevision}=saveSignalArgs.parse(input);
  if(report.day!==today(now)||Date.parse(report.observedAt)>+now)throw Error("invalid_date");
  const digest=signalDigest(report);
  if(previous?.digest===digest)return previous;
  if((previous?.revision??0)!==expectedRevision)throw Error("revision_conflict");
  if(previous){
    const old=previous.report;
    if(old.day!==report.day||old.channel!==report.channel||old.source===report.source||
      Date.parse(old.observedAt)>Date.parse(report.observedAt))throw Error("source_conflict");
    if(old.channel==="registration")throw Error("source_conflict");
    if(old.channel==="ahrefs"&&report.channel==="ahrefs"&&old.rankings&&!report.rankings)throw Error("source_conflict");
    if(old.channel==="topics"&&report.channel==="topics"&&old.items.some(t=>
      !report.items.some(i=>i.title===t.title&&t.date===i.date&&t.sourceUrl===i.sourceUrl)))throw Error("source_conflict");
    if(old.channel==="ctr"&&report.channel==="ctr"&&(old.end!==report.end||old.items.some(t=>
      !report.items.some(i=>i.path===t.path&&i.query===t.query&&i.country===t.country&&(!t.pairVerified||i.pairVerified)&&
        (!t.finalityConfirmed||i.finalityConfirmed)&&(t.visits===null||i.visits!==null)))))throw Error("source_conflict");
  }
  return {revision:expectedRevision+1,digest,report};
}
