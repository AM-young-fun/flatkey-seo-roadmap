import "server-only";
import {createHash} from "node:crypto";
import {z} from "zod";
import {BacklinkError, intakeKey} from "./backlinks";
import {backlinkFlow, contactReview, currentPrice, flowTabs, priceSignal, verifiedContactReview, verifiedPublication, type OutreachKind} from "./backlink-flow";
import {currentReply, visibleReply, countOpportunities, opportunityWeek, replyUpdate} from "./backlink-receipts";
import {backlinkPage, competitorIssue, exactAdmissionTarget, independentSource, sourceFamily, type BacklinkScopeData} from "./backlink-scope";
import {stoppedContact, reviewDate, type Backlink, type BacklinkBook} from "./backlink-types";
import {isSeoWorkday} from "./seo-workday";
import {seoToday, shiftDay} from "./seo-date-range";
import {nextInboxCheck} from "./backlink-library";
import type { ColdCheck } from "./services/backlink-cold";

// The collector can record observed facts and a one-shot dispatch reservation.
// It has no operation for admitting a publisher, approving a price, or spending.
const sha=(input:unknown)=>createHash("sha256").update(JSON.stringify(input)).digest("hex");
function eventHash(input:Event){
  const ordered=JSON.stringify(input,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  return createHash("sha256").update(ordered).digest("hex");
}
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const stamp=z.iso.datetime({offset:true});
const common={
  key:digest,family:digest,binding:digest,observedAt:stamp,proof:digest,
};
const web=z.url().max(2048).refine(raw=>/^https?:\/\//.test(raw)&&!/[?#@\s\\]/.test(raw)&&
  new URL(raw).href===raw&&new URL(raw).hostname.includes("."));
const contactQuality=z.strictObject({
  sourceUrl:web,target:web,rankedPage:web,checkedAt:stamp,reportProof:digest,
  proofs:z.array(digest).length(4),score:z.int().min(80).max(100),
  dimensions:z.array(z.int().nonnegative()).length(6),
}).refine(q=>{
  const weights=[25,25,20,15,10,5];
  return q.dimensions.every((p,i)=>p<=weights[i]&&p%(weights[i]/5)===0)&&
    q.dimensions.reduce((a,b)=>a+b,0)===q.score&&new Set([...q.proofs,q.reportProof]).size===5;
});
const eventSchema=z.discriminatedUnion("action",[
  z.strictObject({...common,action:z.literal("reserve"),kind:z.enum(["contact","inquiry","reply"]),
    authorization:digest,material:digest,conversation:digest.nullable(),replyProof:digest.nullable(),
    qualityProof:digest.optional(),quality:contactQuality.optional()}),
  z.strictObject({...common,action:z.literal("delivered"),reservation:digest,conversation:digest,message:digest,sentAt:stamp,
    authorization:digest,material:digest}),
  z.strictObject({...common,action:z.literal("inbound"),conversation:digest,message:digest,receipt:replyUpdate.shape.receipt,
    priceChecked:z.literal(true)}),
  z.strictObject({...common,action:z.literal("historicalReply"),message:digest,sourceDigest:digest,sentAt:stamp,sourceUrl:web,target:web,
    receipt:replyUpdate.shape.receipt,disposition:z.enum(["reply","rejected"])}),
  z.strictObject({...common,action:z.literal("checked"),conversation:digest}),
  z.strictObject({...common,action:z.literal("failure"),code:z.enum(["source","address","bounce","contact","rejected","optOut",
    "inquiry","submission","limited","acceptance","lost","unreachable"]),reservation:digest.optional(),contactReview:contactReview.optional()}),
  z.strictObject({...common,action:z.literal("placement"),url:web,anchor:z.string().trim().min(1).max(300)
    .refine(s=>!/[<>@\p{Cc}]/u.test(s)),target:web,rel:z.enum(["editorial","sponsored","both","nofollow","ugc"]),
    published:z.iso.date(),status:z.literal(200),indexable:z.literal(true),visible:z.literal(true),exactDestination:z.literal(true),
    paid:z.boolean()}),
]);
export const flowInput=z.strictObject({version:z.int().positive(),digest,event:eventSchema});
type Event=z.infer<typeof eventSchema>;
function requireFact(value:unknown):asserts value {
  if(!value)throw new BacklinkError("外链依据不足或记录已更新，请核对原记录。",409);
}
function identity(i:Backlink) {
  return {key:sha(["row",i.id]),family:sha(["family",sourceFamily(i.sourceUrl)]),binding:sha(["binding",i.market,i.keyword,i.targetUrl])};
}
function publicTarget(i:Backlink,book:BacklinkBook,now:Date) {
  const check=book.landingChecks?.[i.targetUrl], page=backlinkPage(i.targetUrl);
  const age=check?now.getTime()-Date.parse(check.checkedAt):NaN;
  return !!page&&!page.home&&i.targetUrl==="https://flatkey.ai"+page.path&&
    page.lang===({US:"en",ES:"es",BR:"pt-BR",JP:"ja",GLOBAL:""})[i.market]&&check?.status===200&&
    check.canonical===true&&check.indexable===true&&check.language===true&&check.inSitemap===true&&age>=0&&age<=86400000;
}
function currentOffer(i:Backlink,now:Date) {
  const price=currentPrice(i,now);
  const reply=currentReply(i);
  if(reply?.kind==="human"&&(!visibleReply(i)||!reply.event.receipt||!(Date.parse(reply.event.at)<=now.getTime())))return;
  if(price&&!price.choice)return;
  if(price?.choice==="decline")return;
  if(reply?.kind!=="human")return;
  const proof=reply.event.receipt?.proof;
  return proof&&i.flow?.answered!==proof?proof:undefined;
}
function nextAction(i:Backlink,book:BacklinkBook,now:Date,bucket:ReturnType<typeof backlinkFlow>["bucket"],
  shared:boolean):OutreachKind|null {
  // JP page evidence supports research only. It does not expand dispatch authority.
  if(i.market==="JP"||shared||!independentSource(i.sourceUrl)||i.flow?.pending||i.watch||i.publication||!intakeKey(i)||
     i.channel==="sponsor"||i.category==="gpu"||stoppedContact(i.history,i.watch)||!publicTarget(i,book,now)||
     !isSeoWorkday(now)||now.getTime()<Date.parse(seoToday(now)+"T10:15:00+08:00"))return null;
  if(bucket==="contact"&&i.stage==="approved"&&i.draft?.trim()&&i.pitch?.trim()&&!i.flow?.lastContact&&
    !i.history.some(e=>["已联系","已回复","已发出","已投稿","已提交","发送成功"].includes(e.label)))return "contact";
  if(bucket!=="waiting"||!["contacted","replied"].includes(i.stage)||!i.flow?.conversation)return null;
  const reply=currentOffer(i,now);
  if(!reply)return null;
  return currentPrice(i,now)?.choice==="approve"?"reply":"inquiry";
}
export function flowSnapshot(book:BacklinkBook,version:number,now=new Date(),cold?:ColdCheck) {
  const families=new Map<string,number>(),intakes=new Map<string,number>();
  for(const i of book.items){
    const family=sourceFamily(i.sourceUrl),address=intakeKey(i);
    families.set(family,1+(families.get(family)??0));
    if(address)intakes.set(address,1+(intakes.get(address)??0));
  }
  const counts:Record<string,number>=Object.fromEntries(Object.keys(flowTabs).map(k=>[k,0]));
  counts.all=book.items.length;
  const rows=book.items.map(i=>{
    const {bucket,failure}=backlinkFlow(i,book.landingChecks?.[i.targetUrl],now);
    const price=currentPrice(i,now), pending=i.flow?.pending;
    const overlap=cold?.(i);
    // Do not turn a directory receipt into a return or suppress an incoming
    // reply. Existing editorial conversations can continue after a free listing.
    const shared=(families.get(sourceFamily(i.sourceUrl))??0)>1||(intakes.get(intakeKey(i)??"")??0)>1||
      (!!overlap && overlap!=="unavailable" && (i.stage==="approved" || !!i.flow?.conversation && overlap!=="contact"));
    const candidate=failure||overlap==="unavailable"?null:nextAction(i,book,now,bucket,shared);
    const freeRoute=candidate==="contact"&&i.channel==="free"&&i.profile?.method==="form"&&
      i.profile.screening?.availability==="free"&&i.profile.screening.access==="direct"&&
      i.profile.screening.destination==="deep"&&!!i.profile.requirements?.trim()&&
      URL.canParse(i.contact)&&sourceFamily(i.contact)===sourceFamily(i.sourceUrl);
    if(bucket)counts[bucket]++;
    return {...identity(i),stage:i.stage,bucket,failure:failure??null,shared,checked:publicTarget(i,book,now),
      decision:price?.choice??null,priceProof:price?.proof??null,replyProof:currentOffer(i,now)??null,
      reservation:pending?.proof??null,conversation:i.flow?.conversation??null,lastSeen:i.flow?.lastSeen??null,
      candidate,
      receipts:i.history.flatMap(e=>e.flowProof&&e.flowDigest?[[e.flowProof,e.flowDigest]]:[]),
      ...(failure&&bucket!=="returned"?{held:true}:{}),...(freeRoute?{freeRoute:true}:{})};
  }).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
  requireFact(new Set(rows.map(r=>r.key)).size===rows.length);
  const data={schema:"backlink-flow-v1",version,day:seoToday(now),week:opportunityWeek(now),
    used:countOpportunities(book,now),limit:2,counts,rows};
  return {...data,digest:sha(data)};
}

function eventLabel(e:Event):string {
  return {reserve:"联系结果待核",checked:"收件箱已核对",inbound:"已回复",historicalReply:"已回复",delivered:"已联系",
    failure:"跟进",placement:"已核验上线"}[e.action];
}
export function recordFlow(book:BacklinkBook,version:number,input:unknown,now:Date,scope?:BacklinkScopeData,cold?:ColdCheck) {
  const parsed=flowInput.safeParse(input);
  requireFact(parsed.success);
  const {event:e}=parsed.data;
  const snapshot=flowSnapshot(book,version,now,cold);
  requireFact(parsed.data.version===version&&snapshot.digest===parsed.data.digest);
  const row=snapshot.rows.find(r=>r.key===e.key);
  requireFact(row&&row.family===e.family&&row.binding===e.binding);
  const original=book.items.find(i=>identity(i).key===e.key);
  requireFact(original);
  const t=structuredClone(original),f=t.flow??(t.flow={});
  const at=Date.parse(e.observedAt),today=seoToday(now);
  requireFact(at<=now.getTime()&&seoToday(new Date(at))===today&&(!f.lastSeen||at>=Date.parse(f.lastSeen)));
  const seen=book.items.flatMap(i=>i.history);
  requireFact(!seen.some(h=>h.flowProof===e.proof||h.receipt?.proof===e.proof));
  const history:Backlink["history"][number]={at:now.toISOString(),label:eventLabel(e),note:"",
    flowProof:e.proof,flowDigest:eventHash(e),observedAt:e.observedAt};
  if("conversation" in e&&e.conversation){
    requireFact(!f.conversation||e.conversation===f.conversation);
    requireFact(!book.items.some(i=>i.id!==t.id&&i.flow?.conversation===e.conversation));
  }
  if("message" in e){
    requireFact(!seen.some(h=>h.messageKey===e.message));
    history.messageKey=e.message;
  }
  switch(e.action){
    case "reserve": {
      const target=exactAdmissionTarget(t,scope);
      requireFact(target&&!competitorIssue(t,target)&&row.candidate===e.kind&&!f.pending);
      requireFact(e.kind==="contact"?(!e.conversation&&!e.replyProof):!!e.conversation&&!!e.replyProof&&e.replyProof===row.replyProof);
      if(e.kind!=="contact")requireFact(!!f.conversation&&e.conversation===f.conversation);
      requireFact(!t.expenses.some(c=>c.state==="pending"||c.state==="reserved"||c.state==="paid"));
      requireFact(e.authorization!==e.material&&e.proof!==e.material&&e.proof!==e.authorization);
      if(e.kind==="contact"){
        const q=e.quality;
        requireFact(q&&e.qualityProof&&![e.proof,e.authorization,e.material].includes(e.qualityProof)&&
          q.sourceUrl===t.sourceUrl&&q.target===t.targetUrl&&
          target.serp?.pages.some(p=>p.url===q.rankedPage&&p.position<=10)&&
          (!t.competitor||t.competitor.url===q.rankedPage)&&
          sourceFamily(q.rankedPage)!==sourceFamily(q.sourceUrl)&&sourceFamily(q.rankedPage)!=="flatkey.ai"&&
          Date.parse(q.checkedAt)<=at&&
          now.getTime()-Date.parse(q.checkedAt)<=86400000&&seoToday(new Date(q.checkedAt))===today);
        history.quality={...q,proof:e.qualityProof};
      }else requireFact(!e.quality&&!e.qualityProof);
      f.pending={proof:e.proof,kind:e.kind,at:e.observedAt,authorization:e.authorization,material:e.material,
        ...(e.replyProof?{replyProof:e.replyProof}:{})};
      if(e.kind!=="contact")history.label="回复结果待核";
      break;
    }
    case "delivered": {
      const p=f.pending;
      requireFact(p&&p.proof===e.reservation&&p.authorization===e.authorization&&p.material===e.material&&
        Date.parse(e.sentAt)>=Date.parse(p.at)&&Date.parse(e.sentAt)<=at);
      f.conversation=e.conversation;f.lastContact=e.sentAt;
      if(p.kind==="contact"){
        requireFact(!f.answered&&["approved","contacted","replied"].includes(t.stage));
        if(t.stage==="approved")t.stage="contacted";
        if(t.stage==="replied")history.label="核实投递";
        const sent=seoToday(new Date(e.sentAt));
        history.note=sent+" · 核实投递";
        if(t.channel==="free"&&t.profile?.method!=="email")t.watch={submittedAt:sent,checks:[]};
        t.nextDate=t.watch?shiftDay(sent,1):nextInboxCheck({...t,history:[history,...t.history]});
      }else{
        requireFact(p.replyProof);
        f.answered=p.replyProof;history.label=p.kind==="inquiry"?"询价已发出":"已跟进回复";
        t.nextDate=shiftDay(seoToday(new Date(e.sentAt)),7);
      }
      delete f.pending;
      break;
    }
    case "historicalReply": {
      // A recovered reply belongs to an existing outreach attempt. Keep it
      // separate from delivery proofs and never create a conversation.
      const receipt=e.receipt;
      requireFact(t.sourceUrl===e.sourceUrl&&t.targetUrl===e.target&&t.stage==="contacted"&&row.bucket==="waiting"&&!row.shared&&!row.reservation&&
        !row.failure&&!f.conversation&&!f.lastContact&&!currentReply(t)&&!t.publication&&
        ["editorial","research"].includes(t.channel)&&independentSource(t.sourceUrl));
      requireFact(receipt.kind==="human"&&receipt.proof===e.proof&&Date.parse(e.sentAt)<=Date.parse(receipt.receivedAt)&&
        Date.parse(receipt.receivedAt)<=at&&t.history.some(h=>h.label==="已联系"&&Date.parse(h.at)<=Date.parse(receipt.receivedAt)+60000));
      requireFact(e.proof===sha([e.key,e.family,e.binding,e.message,e.sourceDigest,e.sentAt,e.disposition,
        receipt.receivedAt,receipt.excerpt,receipt.terms??null,receipt.quote??null]));
      history.receipt=receipt;
      if(e.disposition==="rejected"){
        requireFact(!priceSignal([receipt.excerpt,receipt.terms].join(" "),receipt.quote));
        f.failure=history.failure="rejected";
      }
      t.stage="replied";
      requireFact(visibleReply({...t,history:[history]}));
      break;
    }
    case "inbound": {
      requireFact(["contacted","replied","live"].includes(t.stage)&&!["optOut","rejected","unreachable"].includes(row.failure||""));
      const r=e.receipt;
      requireFact(r.kind!=="auto"||!priceSignal([r.excerpt,r.terms].join(" ")));
      requireFact(e.proof===r.proof&&Date.parse(r.receivedAt)<=at&&
        (!f.lastContact||Date.parse(r.receivedAt)>=Date.parse(f.lastContact)));
      const prior=currentReply(t);
      const previous=prior?.event.receipt?.receivedAt||prior?.event.at;
      requireFact(!previous||Date.parse(r.receivedAt)>Date.parse(previous));
      history.receipt=r;
      if(r.kind==="auto"){history.label="跟进";history.outcome="auto";}
      else if(t.stage!=="live")t.stage="replied";
      requireFact(visibleReply({...t,history:[history]}));
      f.conversation=e.conversation;f.latestMessage=e.message;
      break;
    }
    case "checked":
      requireFact(["contacted","replied"].includes(t.stage)&&!row.failure&&
        !t.history.some(h=>h.label==="收件箱已核对"&&h.observedAt&&seoToday(new Date(h.observedAt))===today));
      f.conversation=e.conversation;
      if(t.stage==="contacted"&&!t.watch&&f.lastContact)
        t.nextDate=nextInboxCheck({...t,history:[history,...t.history]});
      break;
    case "failure": {
      const permanent=e.code==="optOut"||e.code==="rejected";
      requireFact(!f.failure||permanent&&row.bucket!=="returned"||e.code==="optOut"&&f.failure!=="optOut"||
        e.code==="unreachable"&&["bounce","address","contact"].includes(f.failure));
      requireFact((e.code==="unreachable")===!!e.contactReview);
      if(e.contactReview){
        requireFact(!f.pending&&!currentPrice(t,now)&&row.bucket!=="quote"&&row.bucket!=="live"&&row.bucket!==null&&
          (!intakeKey(t)||e.contactReview.routes.length>0)&&verifiedContactReview(t,e.contactReview,e.observedAt)&&
          seoToday(new Date(e.contactReview.checkedAt))===today);
        history.contactReview=e.contactReview;
        history.label="已退回";
      }
      if(e.code==="lost")requireFact(verifiedPublication(t,now));
      if(e.code==="acceptance")requireFact(["contacted","replied"].includes(t.stage));
      if(e.code==="contact"||e.code==="inquiry"||e.code==="submission"||e.code==="limited"){
        requireFact(f.pending&&e.reservation===f.pending.proof);
        requireFact(e.code==="inquiry"?f.pending.kind!=="contact":f.pending.kind==="contact");
      }
      if(e.reservation)requireFact(f.pending?.proof===e.reservation);
      if(f.pending&&!permanent)requireFact(e.reservation===f.pending.proof);
      if(e.reservation)delete f.pending;
      if(e.code==="bounce"){history.label="退信";history.outcome="bounced";}
      if(e.code==="limited"){history.label="提交受限";history.outcome="limited";}
      if(permanent)history.label=e.code==="optOut"?"退订":"拒绝联系";
      f.failure=history.failure=e.code;delete t.nextDate;
      break;
    }
    case "placement": {
      requireFact((row.bucket==="waiting"||row.bucket==="live")&&row.checked&&!f.pending&&!row.failure&&
        ["contacted","replied","live"].includes(t.stage)&&!stoppedContact(t.history,t.watch)&&independentSource(t.sourceUrl));
      requireFact(t.targetUrl===e.target&&e.published<=today&&(!t.watch||e.published>=t.watch.submittedAt));
      const paid=t.channel==="sponsor"||t.expenses.some(q=>q.state==="paid"||q.state==="reserved");
      requireFact(paid===e.paid&&(!currentPrice(t,now)||paid)&&
        (!paid||(["both","sponsored"].includes(e.rel)&&e.url===t.sourceUrl)));
      if(t.publication) {
        requireFact(t.publication.url===e.url&&t.publication.date===e.published);
        history.label="复查通过";
      }
      t.stage="live";t.publication={url:e.url,date:e.published,rel:e.rel,anchor:e.anchor};
      requireFact(verifiedPublication(t,now));
      f.verifiedAt=e.observedAt;t.nextDate=reviewDate(e.published,today);
      break;
    }
  }
  f.lastSeen=e.observedAt;
  t.history.unshift(history);
  return {...book,items:book.items.map(i=>i===original?t:i)};
}
