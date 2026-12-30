import { z } from "zod";
import { currentReply, visibleReply } from "./backlink-receipts";
import { sourceFamily } from "./backlink-scope";
import { currentStatus } from "./backlink-status";
import { isArticleQuote, legacyOutcome, publisher, relLabels, stages, type Backlink } from "./backlink-types";
import type { LandingCheck } from "./backlink-scope";
import { seoToday } from "./seo-date-range";

export const flowTabs = {
  all:"全部", contact:"待联系", waiting:"待回复", quote:"待审核金额", returned:"已退回", live:"已上线",
} as const;
export type FlowTab = keyof typeof flowTabs;
export const flowFailures = {
  source: ["渠道筛选","发布方不符合合作条件","保留核查结果，停止建联"],
  invalidTarget: ["目标页核验","目标页失效","修复后重新核验原网址"],
  address: ["联系入口","联系地址无效","暂停原地址，核实新的公开入口"],
  bounce: ["邮件投递","邮件未送达","停用原地址，核实退信原因"],
  contact: ["首次联系","发送失败","核对发送记录，避免重复联系"],
  rejected: ["对方回复","对方明确拒绝","已停止联系"],
  optOut: ["对方回复","对方要求退订或拒收","已停止联系，不再发送"],
  inquiry: ["询价回复","询价或回复失败","核对原会话及发送结果"],
  price: ["金额审核","报价已驳回","按我方决定停止跟进报价"],
  unreachable: ["联系入口","已核查无可用公开联系方式","暂停联系"],
  submission: ["投稿提交","提交失败","核对渠道规则和提交记录"],
  limited: ["投稿提交","提交达到上限","再次提交前核对原提交记录"],
  acceptance: ["上线验收","发布内容未通过验收","复核来源、落点和链接属性"],
  lost: ["上线复查","已上线链接失效或被移除","复核原发布页和目标链接"],
} as const;
export type FlowFailure=keyof typeof flowFailures;
const digest=z.string().regex(/^[a-f0-9]{64}$/);
export const contactReview=z.strictObject({
  publisherUrl:z.url().refine(url=>/^https?:\/\//.test(url)&&!/[?#@]/.test(url)),
  checkedAt:z.iso.datetime({offset:true}),sourceSha256:digest,
  allPublicRoutesChecked:z.literal(true),reachable:z.literal(0),
  routes:z.array(z.strictObject({method:z.enum(["email","form","other"]),result:z.literal("unreachable"),
    evidenceSha256:digest})).max(100),
});
export function verifiedContactReview(item:Backlink,review:unknown,at:string){
  const parsed=contactReview.safeParse(review);
  return parsed.success&&Date.parse(parsed.data.checkedAt)<=Date.parse(at)&&
    sourceFamily(parsed.data.publisherUrl)===sourceFamily(item.sourceUrl);
}
export type PriceChoice="approve"|"decline"|"clarify";
export type OutreachKind="contact"|"inquiry"|"reply";
export type LedgerFlow = {
  failure?:FlowFailure;
  review?:{proof:string;choice:PriceChoice};
  pending?:{proof:string;kind:OutreachKind;at:string;replyProof?:string;authorization:string;material:string};
  answered?:string;
  intake?:string;
  conversation?:string;
  latestMessage?:string;
  lastContact?:string;
  reasons?:("top10"|"category"|"core")[];
  lastSeen?:string;
  verifiedAt?:string;
};
export type FlowDisplay = {
  bucket:Exclude<FlowTab,"all">|null;
  step:string; reason:string; next:string;
  failure?:FlowFailure; price?:string; ambiguous?:boolean;
};
export const decisionLabels={approve:"金额审核通过",clarify:"要求补充报价",decline:"金额审核驳回"} as const;
const failures=new Map<string,FlowFailure>([
  ["退信","bounce"],["拒绝联系","rejected"],["拒收","optOut"],["退订","optOut"],["地址无效","address"],
  ["投递失败","bounce"],["发送失败","contact"],["联系失败","contact"],["询价失败","inquiry"],["回复失败","inquiry"],
  ["提交失败","submission"],["投稿失败","submission"],["验收失败","acceptance"],["上线失败","acceptance"],
  ["链接失效","lost"],["链接已删除","lost"],["已拒绝","rejected"],["对方拒绝","rejected"],["回访 · 对方拒绝","rejected"],
  ["金额审核驳回","price"],["报价已驳回","price"],["已退回","source"],["渠道审核失败","source"],["目标页失效","invalidTarget"],
]);
const newCycle=new Set<string>([stages.candidate,stages.pending,stages.approved,stages.contacted,"免费候选待审核","已发出","已投稿","已提交","发送成功"]);
const restarts=new Set([...newCycle,"已上线","人工验收上线","恢复原进度","核验恢复","已核验上线"]);
function failureDisplay(code:FlowFailure,reason?:string):FlowDisplay {
  const [step,why,next]=flowFailures[code];
  return {bucket:"waiting",step,reason:reason||why,next,failure:code};
}
function documentedReturn(item:Backlink,now:Date):FlowDisplay|undefined {
  const last=item.watch?.checks.at(-1);
  if(last?.result==="rejected"&&last.note?.trim()&&z.iso.date().safeParse(last.date).success&&last.date<=seoToday(now))
    return {...failureDisplay("rejected"),bucket:"returned"};
  for(const e of item.history){
    if(!(Date.parse(e.at)<=+now))continue;
    const sealed=digest.safeParse(e.flowProof).success&&digest.safeParse(e.flowDigest).success&&
      Date.parse(e.observedAt??"")<=Date.parse(e.at);
    const code=e.failure??failures.get(e.label);
    if(code==="rejected"&&sealed&&e.label===stages.replied&&e.receipt?.kind==="human"&&e.receipt.proof===e.flowProof)
      return {...failureDisplay(code),bucket:"returned"};
    if((code==="optOut"||code==="rejected")&&failures.get(e.label)===code&&(sealed||e.note?.trim()))
      return {...failureDisplay(code),bucket:"returned"};
    if(code==="unreachable"&&sealed&&e.label==="已退回"&&verifiedContactReview(item,e.contactReview,e.observedAt!))
      return {...failureDisplay(code),bucket:"returned"};
  }
}
function historyFailure(item:Backlink) {
  // A new contact cycle clears operational issues, never an explicit opt-out.
  if(item.history.some(e=>e.label==="退订"||e.label==="拒收"||e.failure==="optOut"))return failureDisplay("optOut");
  for (const e of item.history) {
    if (restarts.has(e.label)) break;
    const outcome=e.label==="跟进"?e.outcome??legacyOutcome(e.note||""):undefined;
    if (outcome==="cleared") break;
    if (outcome==="bounced")return failureDisplay("bounce",currentStatus(item).reason);
    if (outcome==="limited"||e.label==="提交受限")return failureDisplay("limited");
    const failure=e.failure??failures.get(e.label);
    if(failure&&Object.hasOwn(flowFailures,failure))return failureDisplay(failure);
    if (e.label==="取消报价" && item.expenses?.some(c=>isArticleQuote(item,c)&&c.state==="cancelled"))
      return failureDisplay("price");
    if (["已回复","报价待审","已核准并占用预算"].includes(e.label)) break;
  }
}
export function failedTarget(check?:LandingCheck,now=new Date()){
  if(!check||!(Date.parse(check.checkedAt)<=now.getTime()))return;
  if([301,302,303,307,308,404,410].includes(check.status))return "原网址返回 HTTP "+check.status;
  if(check.status!==200)return;
  if(check.canonical===false)return "规范网址不匹配";
  if(check.indexable===false)return "页面禁止抓取或索引";
  if(check.language===false)return "目标页语言不匹配";
  if(check.inSitemap===false)return "同语种站点地图缺少目标页";
}
export function verifiedPublication(item:Backlink,now:Date) {
  const p=item.publication;
  if(!p||item.stage!=="live"||!p.anchor?.trim()||!Object.hasOwn(relLabels,p.rel)||
    !/^\d{4}-\d\d-\d\d$/.test(p.date)||p.date>seoToday(now)||!Number.isFinite(Date.parse(p.date))||
    new Date(p.date).toISOString().slice(0,10)!==p.date||!URL.canParse(p.url)||!URL.canParse(item.sourceUrl)||
    !/^https?:\/\//i.test(p.url)||/[?#@]/.test(p.url)||publisher(item.sourceUrl)!==publisher(p.url))return false;
  if((item.channel==="sponsor" || item.expenses?.some(c=>["paid","reserved"].includes(c.state)))&&
     !["sponsored","both"].includes(p.rel))return false;
  return true;
}
// A missing structured amount must never turn a publisher's price into a
// routine automatic follow-up. Retain the source snippet for clarification.
export function priceSignal(text:string,quote?:string) {
  const clean=text.replace(/https?:\/\/\S+/gi,"");
  const prices=clean.match(/(?:\b(?:USD|EUR|GBP|BRL|CNY|RMB|CAD|AUD|INR|MXN|JPY|CHF|AED|HKD|NZD|SGD)|R\$|US\$|\p{Sc})\s*\d[\d.,]*|\d[\d.,]*\s*(?:(?:USD|EUR|GBP|BRL|CNY|RMB|CAD|AUD|INR|MXN|JPY|CHF|AED|HKD|NZD|SGD|dollars?|euros?|pounds?|reais|yuan)\b|\p{Sc}|元)/giu)??[];
  const context=clean.match(/(?:\b(?:costs?|prices?|fees?|charges?|rates?|tarifas?|precios?|preços?|custos?|valores?|taxas?)\b|报价|费用|价格)\s*(?:(?:is|of|es|de|é)\s*)?[:=：]?\s*([0-9][0-9.,]*)/iu);
  const marks=[...new Set(prices.map(raw=>raw.replace(/[.,]+$/,"").replace(/\s/g,"").toUpperCase()))];
  const found=marks[0]??context?.[1]?.replace(/[.,]+$/,"");
  if(!found&&!quote)return;
  const normalized=(s:string)=>s.replace(/\s/g,"").toUpperCase().replace(/^(\d+[.,]?\d*)(\D+)$/,"$2$1")
    .replace(/^€/,"EUR").replace(/^£/,"GBP").replace(/^R\$/,"BRL").replace(/^US\$/,"USD").replace(",",".");
  const exact=!!quote&&marks.length===1&&normalized(marks[0])===normalized(quote)&&
    (!context||context[1].replace(/[.,]+$/,"").replace(",",".")===quote.replace(/^[^\d]+/,"").replace(",","."));
  const choices=marks.map(value=>value.replace(/^([A-Z]{3})(\d)/,"$1 $2")).join(" / ");
  return {quote:quote??(choices||String(found)).slice(0,32),ambiguous:!exact||/^[$¥]/.test(quote||"")};
}
export function currentPrice(item:Backlink,now:Date) {
  // Retain the last real offer within this contact cycle even after an autoresponder.
  // A malformed replacement offer cannot make the older amount approvable again.
  for (const event of item.history) {
    if(newCycle.has(event.label))break;
    if(event.label!==stages.replied||!event.receipt)continue;
    const signal=priceSignal([event.receipt.excerpt,event.receipt.terms].join(" "),event.receipt.quote);
    if(!signal)continue;
    const display=visibleReply({...item,history:[event]});
    if(!display||display.kind!=="human"||
       !(Date.parse(event.at)<=now.getTime()&&Date.parse(display.receivedAt)<=now.getTime()))return;
    const proof=event.receipt.proof;
    return {proof,display:{...display,quote:signal.quote},quote:signal.quote,receivedAt:display.receivedAt,
      ambiguous:!!display.currencyUnspecified||signal.ambiguous,
      choice:item.flow?.review?.proof===proof?item.flow.review.choice:undefined};
  }
}
// Return only allowlisted text to the directory. Free-form notes never determine a transition.
export function backlinkFlow(item:Backlink,target?:LandingCheck,now=new Date()):FlowDisplay {
  const returned=documentedReturn(item,now);
  if(returned)return returned;
  const {key}=currentStatus(item);
  if(key==="closed")return {bucket:null,step:"历史记录",reason:"已关闭",next:"停止跟进"};
  const failure=item.flow?.failure;
  const problem=failedTarget(target,now);
  const stopped=failure&&Object.hasOwn(flowFailures,failure)?failureDisplay(failure):historyFailure(item);
  let hold=stopped??(key==="rejected"?failureDisplay("rejected"):problem?failureDisplay("invalidTarget",problem):undefined);
  if(hold?.failure&&["rejected","optOut","unreachable"].includes(hold.failure))
    hold={...hold,reason:"历史停止联系标记无依据待核实",next:"核对原始记录后再联系"};
  const price=currentPrice(item,now);
  if(price?.choice==="decline")return failureDisplay("price");
  if(price && !price.choice)return {bucket:"quote",step:"金额审核",reason:hold?.reason??(price.ambiguous?"待核金额或币种":"对方已报价"),
    failure:hold?.failure,price:price.quote,ambiguous:price.ambiguous,next:hold?"复核报价与跟进受阻原因":"审核后再回复"};
  const reply=currentReply(item);
  if(!price&&reply?.kind==="human"&&/^mail-\d+\/reply-\d+\s*·\s*编辑报价$/.test(reply.event.note?.trim()??""))
    return {bucket:"quote",step:"金额审核",reason:"人工编辑报价已记录详情待核实",failure:hold?.failure,next:"核对原报价和费用凭证"};
  if(!price&&item.expenses?.some(q=>q.state==="pending"&&isArticleQuote(item,q)))
    return {bucket:"quote",step:"金额审核",reason:hold?.reason??"编辑报价待审",failure:hold?.failure,next:"核对原报价和费用凭证"};
  if(hold)return {...hold,bucket:["candidate","pending","approved"].includes(item.stage)&&hold.failure!=="limited"?"contact":"waiting"};
  if(verifiedPublication(item,now))return {bucket:"live",step:"上线复查",reason:"链接已验收",next:"按期复查原链接"};
  const waiting=(step:string,reason:string,next:string):FlowDisplay=>({bucket:"waiting",step,reason,next});
  if(item.flow?.pending||key==="uncertain"||key==="unconfirmed"||item.history.some((e,i)=>i===0&&["投递结果未知","发送结果未知"].includes(e.label)))
    return waiting("结果核对",key==="unconfirmed"?"提交待核":"送达待核","先核对原记录，不重复发送");
  if(key==="live"||key==="found")return waiting("上线验收","待核实公开链接","检查原页、目标地址和链接属性");
  if(price?.choice&&item.flow?.answered!==price.proof)return waiting("询价回复",decisionLabels[price.choice],"在原会话跟进");
  if(key==="auto")return waiting("回复检查","收到自动回复","等待对方答复");
  if(key==="submitted")return waiting("投稿回访","已提交","复查发布结果");
  if(key==="replied"||key==="contacted"||reply){
    const handled=item.flow?.answered&&item.flow.answered===reply?.event.receipt?.proof;
    if(handled)return waiting("回复检查","已跟进","等待对方答复");
    return waiting("回复检查",key==="replied"?"对方已回复":"已联系",key==="replied"?"核对条件并跟进":"检查原会话");
  }
  return {bucket:"contact",step:"联系准备",reason:key==="materials"?"仅备材料":key==="approved"?"联系前核验":"核实发布方和目标页",
    next:key==="materials"?"保留 GPU 资料":"核实后按发布方去重联系"};
}
