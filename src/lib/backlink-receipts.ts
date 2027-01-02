import { z } from "zod";
import type { Backlink, BacklinkBook } from "./backlink-types";
import { independentSource, sourceFamily } from "./backlink-scope";
import { stages, followUpOutcomes, legacyOutcome } from "./backlink-types";
import { isSeoWorkday } from "./seo-workday";
import { seoToday, shiftDay } from "./seo-date-range";
import { editorialLabels as copy } from "./editorial-labels";

const hash=z.string().regex(/^[a-f0-9]{64}$/);
const text=z.string().trim().min(1).max(600)
  .refine(s=>!(/[\p{Cc}\u202a-\u202e\u2066-\u2069<>@]|(?:mailto|javascript|data):|(?:gmail|mail\.google|docs\.google)\.|(?:[0-9][ .-]?){10,}|(?:sk|pk)-[a-z0-9]{12}|(?:password|bearer|api[_-]?key|token|signature)\s*[:= ]/iu.test(s)));
const content=z.strictObject({
  kind:z.enum(["human","auto"]), receivedAt:z.iso.datetime({offset:true}),
  excerpt:text, terms:text.optional(),
  quote:z.string().regex(/^(?:(?:USD|EUR|GBP|BRL|CNY) |[$€£¥])\d{1,7}(?:[.,]\d{1,2})?$/).optional(),
  currencyUnspecified:z.literal(true).optional()
});
const receipt=content.extend({proof:hash});
export type ReplyReceipt=z.infer<typeof receipt>;
export type ReplyDisplay=z.infer<typeof content>;

// A lost acknowledgement can mean the original mutation already committed.
// Keep the read separate, even when it fails. A newer version alone does not
// prove that the requested change was applied.
export async function saveBacklinkOnce<T>(send: () => Promise<T>, read: () => Promise<T>, verify: boolean) {
  let sent: T | undefined;
  let error: unknown;
  try { sent = await send(); } catch (failure) { error = failure; }
  const checked = verify || !sent ? await read().catch(() => undefined) : sent;
  return { sent, checked, error };
}

export const replyUpdate=z.strictObject({
  action:z.literal("replyEvidence"),id:z.string().min(1).max(200),loggedAt:z.iso.datetime({offset:true}),
  market:z.enum(["US","ES","BR","JP","GLOBAL"]), keyword:z.string().refine(value=>text.safeParse(value).success),sourceUrl:z.url().max(2048),targetUrl:z.url().max(2048),
  receipt
});
const restart=new Set<string>([stages.candidate,stages.pending,stages.approved,"免费候选待审核",stages.contacted,"已发出","已投稿","已提交","发送成功"]);
export function currentReply(t:Backlink) {
  for(const event of t.history){
    if(restart.has(event.label))break;
    if(event.label===stages.replied)return {kind:"human" as const,event};
    if(event.label===followUpOutcomes.auto || event.label==="跟进" && (event.outcome??legacyOutcome(event.note||""))==="auto")
      return {kind:"auto" as const,event};
  }
}
function safeReceipt(t:Backlink,r:ReplyReceipt) {
  if (/[?#@]/.test(t.sourceUrl+t.targetUrl)) return false;
  if(r.kind==="auto" && (r.quote||r.currencyUnspecified))return false;
  if(r.currencyUnspecified&& !r.quote?.startsWith("$"))return false;
  if (r.quote) {
    const amount=r.quote.replace(/\D/g,"");
    if (!r.excerpt.match(/\d+(?:[.,]\d+)*/g)?.some(value=>value.replace(/\D/g,"")===amount)) return false;
  }
  for(const s of [r.excerpt,r.terms||""]){
    for(const [url] of s.matchAll(/https?:\/\/[^\s,，"）)]+/gi))
      if(![t.sourceUrl,t.targetUrl].includes(url) || /[?#]/.test(url))return false;
  }
  return true;
}
export function visibleReply(t:Backlink):ReplyDisplay|undefined {
  const current=currentReply(t);
  const r=receipt.safeParse(current?.event.receipt);
  if(!r.success || !current || r.data.kind!==current.kind || !safeReceipt(t,r.data) ||
    !(Date.parse(r.data.receivedAt)<=Date.parse(current.event.at)+60000))return;
  const {kind,receivedAt,excerpt,terms,quote,currencyUnspecified}=r.data;
  return {kind,receivedAt,excerpt,terms,quote,currencyUnspecified};
}
// Attach sanitized evidence to an existing, current reply. This operation cannot
// create a contact, change stage, set a reminder, spend money or send mail.
export function attachReply(book:BacklinkBook, input:unknown, now=new Date()) {
  const parsed=replyUpdate.safeParse(input);
  if(!parsed.success)return;
  const op=parsed.data,r=op.receipt, t=book.items.find(i=>i.id===op.id);
  if(!t||op.sourceUrl!==t.sourceUrl||op.targetUrl!==t.targetUrl||op.market!==t.market||op.keyword!==t.keyword||
    Date.parse(r.receivedAt)>now.getTime()||Date.parse(op.loggedAt)>now.getTime()||!safeReceipt(t,r))return;
  const current=currentReply(t);
  if(!current||current.kind!==r.kind||current.event.at!==op.loggedAt||
    Date.parse(r.receivedAt)>Date.parse(current.event.at)+60000)return;
  const old=current.event.receipt;
  if(old)return JSON.stringify(receipt.safeParse(old).data)===JSON.stringify(r)?book:undefined;
  if(book.items.some(row=>row.history.some(ev=>ev.receipt?.proof===r.proof)))return;
  return {...book,items:book.items.map(i=>i!==t?i:{...i,history:i.history.map(e=>e===current.event?{...e,receipt:r}:e)})};
}
export function opportunityWeek(now:Date) {
  const day=seoToday(now);
  return shiftDay(day,-((new Date(day+"T00:00:00Z").getUTCDay()+2)%7));
}
export function countOpportunities(book:BacklinkBook,now:Date) {
  const week=opportunityWeek(now);
  const first = new Map<string,string>();
  for (const item of book.items) {
    if (!item.opportunityWeeks?.length || !item.targetUrl.startsWith("https://flatkey.ai/") || !independentSource(item.sourceUrl)) continue;
    const key = sourceFamily(item.sourceUrl);
    for (const stamp of item.opportunityWeeks) {
      const prior = first.get(key);
      if (!prior || stamp < prior) first.set(key, stamp);
    }
  }
  return [...first.values()].filter(stamp=>stamp===week).length;
}
const admittedLabels = new Set<string>([...restart, stages.replied, stages.live, "人工验收上线"]
  .filter(label=>label!==stages.candidate));
export function previouslyAdmitted(item:Backlink) {
  return Boolean(item.opportunityWeeks?.length || item.watch || item.publication ||
    ["pending","approved","contacted","replied","live"].includes(item.stage) ||
    item.history.some(e=>admittedLabels.has(e.label)));
}
// Record the first admission on each original publisher, across all languages.
// Historic receipts, visits, replies, verification and past sends never consume a slot.
export function guardOpportunities(before:BacklinkBook,after:BacklinkBook,now:Date) {
  if(after===before||seoToday(now)<"2026-12-21")return after;
  const old=new Map(before.items.map(i=>[i.id,i]));
  const week=opportunityWeek(now);
  const added=after.items.filter(i=>{
    const prior=old.get(i.id);
    return ["pending","approved"].includes(i.stage) && (!prior || !previouslyAdmitted(prior));
  });
  if(!added.length)return after;
  if(added.some(i=>!independentSource(i.sourceUrl) || !i.targetUrl.startsWith("https://flatkey.ai/") ||
      /[?#]/.test(i.targetUrl) || i.market==="GLOBAL")) return;
  if(!isSeoWorkday(now)||now.getTime()<Date.parse(seoToday(now)+"T10:15:00+08:00")||
    countOpportunities(before,now)+added.length>2)return;
  const reserved=new Set(before.items.filter(i=>i.opportunityWeeks?.includes(week)).map(i=>sourceFamily(i.sourceUrl)));
  if(added.some(i=>reserved.has(sourceFamily(i.sourceUrl))))return;
  return {...after,items:after.items.map(i=>added.includes(i)?{...i,opportunityWeeks:[...i.opportunityWeeks||[],week]}:i)};
}
export const replyTitle=(reply:ReplyDisplay)=>reply.quote?
  [copy.quote,reply.quote,reply.currencyUnspecified?copy.currency:""].filter(Boolean).join(" · "):reply.excerpt.slice(0,76)+(reply.excerpt.length>76?"…":"");
