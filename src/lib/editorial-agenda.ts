import {FROM as toolFrom} from "../../scripts/lib/flatkey-tool-day.cjs";
import {admissionWindow} from "../../scripts/lib/editorial-admission-window.cjs";
import {qualification as advanceQualification, futureQualified} from "../../scripts/lib/editorial-advance-qualification.cjs";
import { z } from "zod";
import {createHash} from "node:crypto";
import { hasEditorialEvidence, prewritingApproved, CUTOVER, JP_FROM, agendaSlots, type Agenda, type Order, buildWeeks, category, qualification } from "../../scripts/lib/flatkey-weekly.cjs";
import { rapidPolicy, rapidSlot, burstSlots, current, validateStory, sourceUrl, approvedJapan } from "../../scripts/lib/flatkey-signals.cjs";
import { isSeoWorkday } from "./seo-workday";
import { collectionDateRange, seoToday, shiftDay, workWeekDateRange } from "./seo-date-range";
import { WorkflowError, workflowHash } from "./seo-workflow-state";
import type {WorkflowPlan,WorkflowTask,WorkflowPublication,WorkflowOptimization,WorkflowApproval} from "./seo-workflow";
import {editorialLabels as copy} from "./editorial-labels";
import {publicationBodyVersion} from "./editorial-publication-version";
import {hasBlogYear} from "../../scripts/lib/flatkey-blog-url.cjs";
import {signalDigest, type SignalRecord} from "./seo-signals";
import {brRecoveryInput, brWriterIntake} from "./br-writer-recovery";
import type {BlogReadback} from "./blog-readback";

export const agendaKind="flatkey_editorial_v2";
const id=z.string().regex(/^[a-zA-Z0-9:_-][a-zA-Z0-9:_.-]{1,179}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const market=z.enum(["US","ES","BR","JP"]);
const locale={US:"en",ES:"es",BR:"pt",JP:"ja"};
const raw=z.string().min(1).max(240).refine(s=>s===s.trim()&&!/[\p{Cc}<>@]|https?:|(?:sk|pk)-[\w-]{12,}|(?:\d[\s.-]?){10,}|^[=+-]/iu.test(s));
const page=z.string().max(450).regex(/^https:\/\/flatkey\.ai\/[a-z0-9/-]+$/);
const time=z.iso.datetime({offset:true});
const proof=z.strictObject({
  kind:z.enum(["planned_hotspot","planned_model_series","rapid_hotspot"]),
  originCountry:z.union([market,z.literal("global")]).optional(),
  origin:z.enum(["gsc","competitor","catalog","vendor","history"]),sourceUrl:z.string().max(450).refine(sourceUrl),
  observedAt:time,expiresAt:time,eventAt:time.optional(),eventId:id.optional(),catalogHash:hash.optional(),
  marketHash:hash,researchHash:hash,localIntentVerified:z.literal(true),uniqueIntent:z.literal(true),
  factsVerified:z.literal(true),targetVerified:z.literal(true)
});
const intake = z.strictObject({
  country: market, raw, language: z.string().min(2).max(5), target: page,
  source: z.string().trim().min(1).max(450), observed: z.union([z.iso.date(), time]),
  intent: z.string().trim().min(1).max(600), sourceReceipt: hash, duplicateCheckHash: hash,
  pending: z.literal(0), redirected: z.literal(false), cmsMatches: z.union([z.literal(0),z.literal(1)]),
  inSitemap: z.boolean(), originalCmsId: z.string().trim().min(1).max(200).optional(), currentVersion: hash.optional(),
});
const schema=z.strictObject({
  intake: intake.optional(),
  story:proof.optional(),
  id:id.refine(s=>s.startsWith("ed-")),country:market,date:z.iso.date(),index:z.int().min(0).max(6),
  lane:z.enum(["regular","extra","refresh","tool"]),title:raw,keyword:raw.optional(),pageUrl:page.optional(),
  sourceHash:hash,taskId:id.optional(),queryLanguage:z.enum(["en","es","pt","ja","en-US","es-ES","pt-BR","ja-JP"]).optional(),
  type:z.enum(["comparison","alternative","best-of","tutorial","troubleshooting","review","pricing","use-case","glossary","template","tool","other"]),
  comparison:z.enum(["model","competitor","upgrade","technical"]).optional(),model:raw.optional(),
  state:z.enum(["research","assigned"])
});
const pricingReview=z.strictObject({
  taskId:id,sourceHash:hash,checkedAt:time,verdict:z.literal("pass"),independent:z.literal(true),
  score:z.int().min(90).max(100),draftHash:hash,evidenceHash:hash,formatHash:hash,reviewHash:hash,
  localIntentVerified:z.literal(true),uniqueIntent:z.literal(true),factsVerified:z.literal(true),targetVerified:z.literal(true)
});
const japanReservation=z.strictObject({
 date:z.enum(["2026-12-30","2026-12-31"]),country:z.literal("JP"),queryLanguage:z.literal("ja"),
 keyword:raw,keywordId:id,topicId:id,pageUrl:page,sourceReceipt:hash,queueHash:hash,checkedAt:time,
});
const prewritingReview=z.strictObject({
  checkedAt:time,reviewer:id,marketHash:hash,reviewHash:hash,evidenceHash:hash,duplicateCheckHash:hash,
  verdict:z.literal("pass"),independent:z.literal(true),factsVerified:z.literal(true),localIntentVerified:z.literal(true),
  targetVerified:z.literal(true),uniqueIntent:z.literal(true),
});
const glossaryApproval=prewritingReview.extend({
  originalCmsId:id,currentVersion:hash,sourceReceipt:hash,nativeHash:hash,
});
const priorRefresh=z.strictObject({
  taskId:id,taskVersion:z.int().positive(),taskHash:hash,baselineId:id,baselineHash:hash,
}).optional();
const japanApproval=prewritingReview.extend({
  originalCountry:z.enum(["ES","BR","US"]),originalSourceHash:hash,originalTitle:raw,
  originalType:schema.shape.type,originalModel:raw.optional(),title:raw,type:z.enum(["tutorial","glossary","use-case","troubleshooting"]),
  bodyCount:z.literal(5),resultCount:z.literal(10),
});
const flexApproval=japanApproval.extend({
  type:z.enum(["tutorial","troubleshooting"]),date:z.iso.date(),index:z.union([z.literal(1),z.literal(2)]),
  keyword:raw,keywordId:id,topicId:id,pageUrl:page,queryLanguage:z.enum(["en","es","pt"]),
  observedAt:time,catalogHash:hash,proposalHash:hash,independentHash:hash,intent:intake.shape.intent,
  lookupHash:hash,orderEvidenceHash:hash,earlierStopHash:hash.optional(),
});
const jpTarget=z.strictObject({
 id,sourceHash:hash,slotCountry:z.enum(["US","ES","BR"]),index:z.union([z.literal(1),z.literal(2)]),
 proposal:japanReservation,
});
const base={start:z.iso.date(),version:z.int().min(0).max(2147483646),requestId:id};
// Only unstarted proposals may leave the calendar. Unknown fields can be
// evidence of a new kind of reservation and are deliberately protected.
const unbooked = schema.omit({taskId:true,intake:true,story:true}).extend({
  state:z.literal("research"),lane:z.enum(["regular","extra","refresh"]),
  japanResearch:japanReservation.optional(),
});
const nativeCoverage=z.strictObject({
  breakdown:z.enum(["query","page"]),source:hash,observedAt:time,
  visibleRows:z.int().positive().max(1000),pagination:z.strictObject({
    first:z.literal(1),last:z.int().positive(),total:z.int().positive(),
  }),
  finality:z.literal("unknown"),status:z.literal("partial"),fullInventory:z.literal(false),
});
const refreshAdmission=z.strictObject({
  priorResearch:z.strictObject({id,sourceHash:hash}).optional(),
  originalSource:z.union([z.record(z.string(),z.unknown()),z.string().max(8192)]).optional(),
  keywordId:id.nullable(),nativePrimary:z.literal(true).optional(),languageHash:hash,
  cms:z.strictObject({id,version:hash,url:page,language:raw,checkedAt:time,
    readbackHash:hash,backupHash:hash}),
  native:z.strictObject({
    country:market,rawQuery:raw,url:page,start:z.iso.date(),end:z.iso.date(),
    queryLanguage:z.literal("unknown"),status:z.literal("research_only"),releaseAllowed:z.literal(false),
    byQuery:hash,byPage:hash,clicks:z.int().nonnegative(),impressions:z.int().positive(),
    position:z.number().positive(),coverage:z.array(nativeCoverage).length(2),
  }),
});
export const agendaInput=z.discriminatedUnion("action",[
  z.strictObject({...base,action:z.literal("admitOriginal"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,calendarHash:hash,workDay:z.iso.date(),catchUpDay:z.iso.date().optional(),
    checkedAt:time,expectedDigest:hash.optional(),
    qualificationVersion:z.literal(1).optional(),
    keywordPlan:z.strictObject({revision:z.int().positive(),digest:hash}),
    retainedOrder:z.strictObject({id,sourceHash:hash,orderHash:hash,carryReason:raw.optional(),
      pricingOriginal:z.strictObject({draftHash:hash,reviewHash:hash,
        queryVerified:z.literal(true),targetVerified:z.literal(true)}).optional()}).optional(),
    order:schema.omit({taskId:true}).extend({
      id:z.string().regex(/^ed-[a-f0-9]{24}$/),lane:z.enum(["regular","extra","refresh"]),
      state:z.literal("research"),keyword:raw,pageUrl:page,queryLanguage:z.enum(["en","es-ES","pt-BR","ja","es","pt"]),intake,
    }),
    topicBinding:z.strictObject({keywordId:id,topicId:id}).optional(),
    priorTemplate:z.strictObject({id,sourceHash:hash}).optional(),
    refresh:refreshAdmission.optional(),
    review:prewritingReview.extend({author:id,sourceHash:hash,orderId:id,proposalHash:hash,
      languageVerified:z.literal(true),distinctIntent:z.literal(true),
      secondaryReview:z.array(z.strictObject({
        query:raw,language:raw,sourceHash:hash,impressions:z.int().positive(),
        languageVerified:z.literal(true),sameIntent:z.literal(true),noCompetingAssociation:z.literal(true),
        member:z.strictObject({keywordId:id,languageConfirmation:z.strictObject({
          actor:z.literal("human"),scope:z.literal("same-order-native-secondary-only"),
          siteDomain:z.literal("flatkey.ai"),keywordId:id,query:raw,language:raw,orderId:id,
          nativeSourceHash:hash,evidenceHash:hash,proposalHash:hash,
          confirmedAt:time,reference:raw,quote:raw,
        }).optional(),confirmationHash:hash.optional()}).optional(),
      })).min(1).max(8).optional()}),
  }),
  brRecoveryInput,
  z.strictObject({...base,action:z.literal("replan"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,reviewHash:hash,withdraw:z.array(z.strictObject({id,sourceHash:hash})).min(1).max(7*16)}),
  z.strictObject({...base,action:z.literal("approveFlex"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,id,sourceHash:hash,approval:flexApproval}),
  z.strictObject({...base,action:z.literal("approveGlossary"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,id,sourceHash:hash,approval:glossaryApproval,priorRefresh}),
  z.strictObject({...base,action:z.literal("approveJapanese"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,id,sourceHash:hash,proposal:japanReservation,approval:japanApproval}),
  z.strictObject({...base,action:z.literal("reserveJapanese"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,rows:z.array(jpTarget).min(1).max(2)}),
  z.strictObject({...base,action:z.literal("recoverReviewedRefresh"),planId:id,planVersion:z.int().positive(),
    agendaHash:hash,rows:z.array(z.strictObject({
      id,sourceHash:hash,runId:id,reviewRun:id,review:pricingReview,intake,priorRefresh,
      approvalHash:hash,terminalHash:hash,writerReceiptHash:hash,scopeHash:hash,cmsReadbackHash:hash,
      checkedAt:time
    })).min(1).max(6)}),
  z.strictObject({...base,action:z.literal("bind"),catchUpDay:z.iso.date().optional(),planId:id,planVersion:z.int().positive(),
    id,sourceHash:hash,keyword:raw,pageUrl:page,queryLanguage:z.enum(["en","es","pt","ja","en-US","es-ES","pt-BR","ja-JP"]),
    topicBinding:z.strictObject({keywordId:id,topicId:id}).optional(),intake:intake.optional(),
    pricingReview:pricingReview.optional(),
    story:proof.extend({kind:z.enum(["planned_hotspot","planned_model_series"])}).optional()}),
  z.strictObject({...base,action:z.literal("rapid"),planId:id,planVersion:z.int().positive(),
    order:schema.omit({index:true,lane:true,taskId:true}).extend({state:z.literal("research"),
      story:proof.extend({kind:z.literal("rapid_hotspot"),eventId:id,eventAt:time})})}),
  z.strictObject({...base,action:z.literal("replace"),orders:z.array(schema).max(7*16+2),
    carry:z.array(z.strictObject({id,from:z.iso.date(),version:z.int().positive(),date:z.iso.date(),index:z.int().min(0).max(4),
      sourceHash:hash,carryHash:hash,checkedAt:z.iso.datetime({offset:true}),intentStillCurrent:z.literal(true),pricingReview:pricingReview.optional()})).max(7*16).optional(),planId:id,planVersion:z.int().positive()}),
  z.strictObject({...base,action:z.literal("claim"),catchUpDay:z.iso.date().optional(),intake:intake.optional(),id,runId:id,keyword:raw,queryLanguage:z.enum(["en","es","pt","ja","en-US","es-ES","pt-BR","ja-JP"]),pageUrl:page,
    evidenceHash:hash,checkedAt:z.iso.datetime({offset:true}),sourceHash:hash,localIntentVerified:z.literal(true),
    uniqueIntent:z.literal(true),factsVerified:z.literal(true),targetVerified:z.literal(true),
    advancePricing:z.strictObject({
      story:proof.extend({kind:z.enum(["planned_hotspot","planned_model_series"])}),
      review:pricingReview,
    }).optional()}),
  z.strictObject({...base,action:z.literal("review"),id,runId:id,draftHash:hash,evidenceHash:hash,reviewEvidenceHash:hash.optional()}),
  z.strictObject({...base,action:z.literal("hold"),id,runId:id,draftHash:hash,evidenceHash:hash,
    reviewHash:hash,reviewRun:id,score:z.int().min(90).max(100),independentAI:z.literal(true),checksPassed:z.literal(true)}),
  z.strictObject({...base,action:z.literal("block"),id,runId:id,reason:z.enum(["evidence","duplicate","billing","rejected","technical","stale","unknown"])}),
  z.strictObject({...base,action:z.literal("reconcile"),id,runId:id,reconciliationHash:hash,noActiveAttempt:z.literal(true),billingReconciled:z.literal(true)})
]);
type Graph={
  retainedPricing?:ReadonlyMap<string,{sourceHash:string;carryHash:string;draftHash:string;reviewHash:string}>;
  keywordPlan?:SignalRecord|null;
  refreshAdmission?:Admission;
  advanceAdmission?:{input:Admission;order:Order};
  plans:WorkflowPlan[];tasks:WorkflowTask[];publications:WorkflowPublication[];
  blogReadback?:BlogReadback;
  inactiveLegacyIds?:ReadonlySet<string>;
  optimizations?:WorkflowOptimization[];approvals?:WorkflowApproval[];activeTaskIds?:ReadonlySet<string>;
};
export function conflict():never {throw new WorkflowError("agenda_conflict",copy.conflict,409);}
function noVacancy():never {
  throw new WorkflowError("no_eligible_position",copy.invalid,422);
}
function reject():never {throw new WorkflowError("invalid_editorial_assignment",copy.invalid,422);}
function validPage(o:Order) {
  if(!o.pageUrl)return !o.taskId&&o.lane!=="refresh";
  if(o.lane==="tool")return true;
  if(o.country==="JP"&&o.queryLanguage&&o.queryLanguage!=="ja")return false;
  if(o.lane!=="refresh"&&hasBlogYear(o.pageUrl))return false;
  const prefix="https://flatkey.ai"+(o.country==="US"?"":"/"+locale[o.country])+"/blog/";
  return o.pageUrl.startsWith(prefix)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.pageUrl.slice(prefix.length));
}
const key=(country:string,query:string)=>country+":"+query.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");
function checkEligibility(order: Order, graph: Graph, now: Date, existing: Agenda[]) {
  if (!hasEditorialEvidence(order, now)) reject();
  checkConflicts(order, graph, now, existing);
}

// A historical refresh has a "drafting" baseline before a writer starts.
// Resolve it only when the exact, unstarted task has no slot of its own.
function verifyPriorRefresh(order: Order, graph: Graph, now: Date, existing: Agenda[]) {
  const pin = order.priorRefresh;
  if (!pin) return;
  const source = order.glossaryApproval ?? order.intake;
  const task = graph.tasks.find(t => t.id === pin.taskId);
  if (order.lane !== "refresh" || order.taskId || !source?.originalCmsId || !source.currentVersion ||
      !task || task.version !== pin.taskVersion || workflowHash(task) !== pin.taskHash ||
      task.status !== "ready" || task.deletedAt || task.draftStartedAt || task.contentVersion ||
      task.artifactUrl || task.approval || task.loopWork || task.dependencies.length ||
      task.source !== "automation" || task.owner !== "Codex SEO" || task.channel !== "website" ||
      task.kind !== "optimization" || task.pageType !== "blog" || task.workClass !== "content_refresh" ||
      task.capacityClass !== "routine" || task.workflowContract !== "growth-v1.5" ||
      task.siteDomain !== "flatkey.ai" || task.country !== order.country || task.pageUrl !== order.pageUrl ||
      task.language !== locale[order.country] || !task.keyword || seoToday(new Date(task.recordedAt)) >= CUTOVER ||
      !task.problemKey?.startsWith(["content-freshness",task.siteDomain,task.country,task.language,source.originalCmsId,""].join(":")) ||
      task.maintenance?.refresh?.baseContentVersion !== "sha256:" + source.currentVersion ||
      task.maintenance.refresh.baselineId !== pin.baselineId) reject();

  const rows = graph.optimizations?.filter(o => o.taskId === task.id || o.id === pin.baselineId);
  const baseline = rows?.[0];
  if (!baseline || rows?.length !== 1 || baseline.id !== pin.baselineId || baseline.taskId !== task.id ||
      baseline.version !== 1 || baseline.status !== "drafting" || workflowHash(baseline) !== pin.baselineHash ||
      baseline.siteDomain !== task.siteDomain || baseline.pageUrl !== task.pageUrl ||
      baseline.country !== task.country || baseline.language !== task.language || baseline.keyword !== task.keyword ||
      baseline.changes.length || baseline.observations.length || graph.activeTaskIds?.has(task.id) !== false ||
      !graph.approvals || graph.approvals.some(a => a.items.some(item => item.taskId === task.id)) ||
      graph.publications.some(p => p.taskId === task.id) ||
      existing.some(a => a.orders.some(o => o.taskId === task.id ||
        o.priorRefresh?.taskId === task.id && (o.id !== order.id || o.date !== order.date)))) reject();

  const weeks = buildWeeks({...graph, agendas:existing, now});
  const matches = weeks.flatMap(w => w.items.filter(i => i.taskId === task.id));
  const slot = matches[0];
  if (matches.length !== 1 || slot.week <= workWeekDateRange(order.date).start ||
      slot.original !== seoToday(new Date(task.dueAt)) || slot.started || slot.date !== null ||
      slot.reason !== "superseded" || weeks.some(w => w.slots.some(s => s.taskId === task.id))) reject();
}

function checkConflicts(order: Order, graph: Graph, now: Date, existing: Agenda[]) {
  verifyPriorRefresh(order, graph, now, existing);
  const duplicate = (row: { pageUrl?: string | null; country?: string | null; keyword?: string | null }) =>
    row.pageUrl === order.pageUrl || (row.country === order.country && row.keyword &&
      key(order.country, row.keyword) === key(order.country, order.keyword!));
  if (graph.tasks.some(t => t.siteDomain === "flatkey.ai" && t.id !== (order.taskId ?? order.id) &&
      t.id !== order.priorRefresh?.taskId && !t.deletedAt && !t.loopWork && ["planned","ready","drafting","review_pending","approved"].includes(t.status) &&
      duplicate(t))) reject();
  const live = graph.publications.filter(p => p.siteDomain === "flatkey.ai" &&
    ["published","verified"].includes(p.status) && duplicate(p));
  if (order.lane !== "refresh") {
    if (live.length) reject();
    return;
  }
  if (live.some(p => p.pageUrl !== order.pageUrl)) reject();
  const latest = live.sort((a,b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
  const original = order.intake ?? order.glossaryApproval;
  if (latest?.automaticWrite && (latest.automaticWrite.sourceId !== original?.originalCmsId ||
      publicationBodyVersion(latest) !== original?.currentVersion)) reject();
}

function checkPricingReview(review:z.infer<typeof pricingReview>,order:Order,now:Date) {
  const checked=Date.parse(review.checkedAt);
  if(review.taskId!==order.id||review.sourceHash!==order.sourceHash||checked>+now||+now-checked>86400000||
    new Set([review.sourceHash,review.draftHash,review.evidenceHash,review.formatHash,review.reviewHash]).size!==5) reject();
}

type Admission=Extract<z.infer<typeof agendaInput>,{action:"admitOriginal"}>;

// Reconstruct the actual admitted row, including its server-created marker and
// retained carry metadata, from the confirmed event. A claim cannot supply it.
export function confirmedAdvanceAdmission(events:{version:number;requestHash:string;payload:unknown}[],
  start:string,orderId:string):{input:Admission;order:Order}{
  if(events.length!==1)conflict();
  const event=events[0],payload=event.payload as {input?:unknown;saved?:Agenda}|null;
  const parsed=agendaInput.safeParse(payload?.input),saved=payload?.saved;
  if(!parsed.success||parsed.data.action!=="admitOriginal"||!saved)conflict();
  const input=parsed.data,{expectedDigest,...request}=input;
  const matches=saved.orders?.filter(o=>o.id===orderId),order=matches?.[0];
  if(input.qualificationVersion!==1||input.start!==start||input.order.id!==orderId||
    saved.start!==start||input.version+1!==event.version||saved.version!==event.version||
    event.requestHash!==workflowHash(input)||input.requestId!=="admit-"+workflowHash({...request,requestId:""})||
    expectedDigest!==workflowHash(saved)||matches?.length!==1||!order||!order.advanceQualification||
    workflowHash(order.advanceQualification)!==workflowHash(advanceQualification(order,input.review,event.version))||
    !futureQualified(order,new Date(input.review.checkedAt)))conflict();
  const {advanceQualification:_marker,...stored}=order;
  if(input.retainedOrder){
    const prior={...stored};
    delete prior.intake;
    if(input.retainedOrder.pricingOriginal){
      delete prior.keyword;delete prior.queryLanguage;delete prior.pageUrl;delete prior.story;
    }
    if(workflowHash(prior)!==input.retainedOrder.orderHash||
       workflowHash(stored)!==workflowHash({...prior,...input.order}))conflict();
  }else{
    const expected={...input.order,...(input.topicBinding?{topicBinding:{...input.topicBinding,
      planId:input.planId,planVersion:input.planVersion,version:event.version}}:{})};
    if(workflowHash(stored)!==workflowHash(expected))conflict();
  }
  return {input,order};
}

// Resolve only persisted, confirmed admissions. No claim payload can supply this proof.
export function confirmedRefreshAdmission(events: {version:number;requestHash:string;payload:unknown}[],
  start:string, orderId:string) {
  if(events.length!==1) conflict();
  const event=events[0];
  const payload=event.payload as {input?:unknown;saved?:Agenda}|null;
  const parsed=agendaInput.safeParse(payload?.input), saved=payload?.saved;
  if(!parsed.success || parsed.data.action!=="admitOriginal" || !saved) conflict();
  const input=parsed.data;
  if(input.qualificationVersion===1){
    const verified=confirmedAdvanceAdmission(events,start,orderId);
    if(!input.refresh||input.order.lane!=="refresh")conflict();
    return verified.input;
  }
  const {expectedDigest,...request}=input;
  if(!input.refresh || input.order.lane!=="refresh" || input.order.id!==orderId ||
     input.start!==start || saved.start!==start || input.version+1!==event.version ||
     saved.version!==event.version || event.requestHash!==workflowHash(input) ||
     input.requestId!=="admit-"+workflowHash({...request,requestId:""}) ||
     expectedDigest!==workflowHash(saved) || !Array.isArray(saved.orders) ||
     saved.orders.filter(o=>o.id===orderId).length!==1 ||
     !saved.orders.some(o=>o.id===orderId && workflowHash(o)===workflowHash(input.order))) conflict();
  return input;
}
function checkNativeSecondaries(op:Admission, terms:{query:string;source:string;sourceHash:string}[]) {
  const {order,refresh,review}=op;
  if(!refresh)reject();
  const {native}=refresh;
  const checks=review.secondaryReview??[];
  const countries={US:"usa",ES:"esp",BR:"bra",JP:"jpn"};
  const nativeTerms=terms.filter(term=>term.sourceHash===native.byPage ||
    term.sourceHash===native.byQuery || URL.canParse(term.source) && new URL(term.source).hostname==="search.google.com");
  if(checks.length!==nativeTerms.length)reject();
  for(const [index,term] of nativeTerms.entries()){
    const proof=checks[index];
    if(proof.query!==term.query || proof.language!==order.queryLanguage ||
      proof.sourceHash!==term.sourceHash || term.sourceHash!==native.byPage || !URL.canParse(term.source))reject();
    if(proof.member){
      const {languageConfirmation:approval,confirmationHash}=proof.member;
      if(!proof.member.keywordId || Boolean(approval)!==Boolean(confirmationHash))reject();
      if(approval && (workflowHash(approval)!==confirmationHash ||
        approval.keywordId!==proof.member.keywordId || approval.query!==proof.query ||
        approval.language!==proof.language || approval.orderId!==order.id ||
        approval.nativeSourceHash!==proof.sourceHash || approval.evidenceHash!==review.evidenceHash ||
        approval.proposalHash!==review.proposalHash || Date.parse(approval.confirmedAt)>Date.parse(op.checkedAt)))reject();
    }
    const url=new URL(term.source), q=url.searchParams;
    const expected={
      resource_id:"sc-domain:flatkey.ai",time_granularity:"DAY",breakdown:"query",
      start_date:native.start.replaceAll("-",""),end_date:native.end.replaceAll("-",""),
      country:countries[order.country],page:"!"+order.pageUrl,metrics:"CLICKS,IMPRESSIONS,CTR,POSITION",
    };
    if(url.origin!=="https://search.google.com" || url.pathname!=="/search-console/performance/search-analytics" ||
      url.username || url.password || url.hash || [...q.keys()].length!==Object.keys(expected).length ||
      Object.entries(expected).some(([name,value])=>q.get(name)!==value))reject();
  }
}

function checkRefreshAdmission(op:Admission, graph:Graph, originals:Order[]) {
  const {order:o,refresh,review}=op;
  const catchUp=op.catchUpDay!==undefined;
  const restoring=refresh?.originalSource!==undefined;
  if(!refresh || op.topicBinding || op.priorTemplate || o.story || o.model ||
    (catchUp ? op.catchUpDay!==op.workDay || o.date>op.workDay ||
      seoToday(new Date(review.checkedAt))!==op.workDay : o.date<=op.workDay || restoring)) reject();
  const {cms,native,priorResearch}=refresh;
  if(refresh.nativePrimary ? !op.retainedOrder||refresh.keywordId!==null : !refresh.keywordId)reject();
  const {intake:e}=o;
  // The native pair is research only. The intake must be a separate local market observation.
  if(/\bGSC\b|search console/i.test(e.source) || seoToday(new Date(e.observed))!==op.workDay ||
    cms.id!==e.originalCmsId || cms.version!==e.currentVersion || cms.url!==o.pageUrl ||
    cms.language!==locale[o.country] || Date.parse(cms.checkedAt)>Date.parse(review.checkedAt) ||
    seoToday(new Date(cms.checkedAt))!==op.workDay || native.country!==o.country ||
    native.rawQuery!==o.keyword || native.url!==o.pageUrl || native.start!==shiftDay(native.end,-27) ||
    native.end>collectionDateRange(28,new Date(review.checkedAt)).end ||
    native.clicks>native.impressions || native.byPage===native.byQuery ||
    new Set([cms.readbackHash,cms.backupHash,native.byQuery,native.byPage,refresh.languageHash,e.sourceReceipt]).size!==6) reject();
  const directions=new Set(native.coverage.map(c=>c.breakdown));
  if(directions.size!==2 || native.coverage.some(c=>
    c.source!==(c.breakdown==="query"?native.byPage:native.byQuery) ||
    c.visibleRows!==c.pagination.last || c.visibleRows>c.pagination.total ||
    seoToday(new Date(c.observedAt))!==op.workDay || Date.parse(c.observedAt)>Date.parse(review.checkedAt))) reject();
  if(restoring){
    const [archived]=originals;
    const originalSource=refresh.originalSource;
    // A historical source hash may include Python's decimal representation
    // (e.g. 39.0). Preserve the exact original bytes across the JSON API.
    const sourceHash=typeof originalSource==="string"
      ? createHash("sha256").update(originalSource).digest("hex") : workflowHash(originalSource);
    if(sourceHash!==o.sourceHash)reject();
    const source=typeof originalSource==="string" ? JSON.parse(originalSource) : originalSource;
    const {intake:_intake,...original}=o;
    if(!priorResearch || !source || originals.length!==1 || !unbooked.safeParse(archived).success ||
      workflowHash(archived)!==workflowHash(original) || archived.id!==priorResearch.id ||
      archived.sourceHash!==priorResearch.sourceHash ||
      source.market!==o.country || source.title!==o.title || source.query!==o.keyword ||
      source.queryLanguage!==o.queryLanguage || source.pageUrl!==o.pageUrl ||
      source.cmsId!==cms.id || source.bodySha256!==cms.version || source.language!==cms.language ||
      source.slug!==o.pageUrl.split("/").at(-1) || tasksHaveOriginal(graph,archived.id) ||
      graph.plans.some(p=>p.taskIds.includes(archived.id))) reject();
  }else if(priorResearch){
    const [archived]=originals;
    if(originals.length!==1 || archived.id!==priorResearch.id || archived.sourceHash!==priorResearch.sourceHash ||
      !unbooked.safeParse(archived).success || !archived.keyword || !archived.pageUrl ||
      catchUp && (archived.japanResearch || archived.id===o.id || archived.sourceHash===o.sourceHash) ||
      archived.pageUrl===o.pageUrl || key(o.country,archived.keyword)===key(o.country,o.keyword) ||
      tasksHaveOriginal(graph,archived.id) || graph.plans.some(p=>p.taskIds.includes(archived.id))) reject();
  }else if(originals.length) reject();
  if(graph.tasks.some(t=>t.siteDomain==="flatkey.ai" && !t.deletedAt && t.pageUrl===o.pageUrl &&
    !["published","verified"].includes(t.status)) ||
    graph.publications.some(p=>p.siteDomain==="flatkey.ai" && p.pageUrl===o.pageUrl &&
      !["published","verified"].includes(p.status))) reject();
}

function admitOriginal(op:Admission, old:Agenda, graph:Graph, existing:Agenda[], now:Date) {
  const today=seoToday(now), {order:o, review:r, priorTemplate:prior}=op;
  const catchUp=op.catchUpDay!==undefined;
  const restoring=op.refresh?.originalSource!==undefined;
  if(op.qualificationVersion && o.date<=today)reject();
  const retained=op.retainedOrder && old.orders.find(row=>row.id===op.retainedOrder!.id);
  if(op.retainedOrder){
    const pin=op.retainedOrder;
    if(op.qualificationVersion!==1 || !pin.carryReason || !retained || workflowHash(retained)!==pin.orderHash || retained.id!==o.id ||
       retained.sourceHash!==pin.sourceHash || retained.sourceHash!==o.sourceHash ||
       retained.state!=="research" || retained.runId || retained.taskId || retained.intake ||
       retained.story || retained.reviewHash || retained.evidenceHash || retained.manualRecovery ||
       retained.glossaryApproval || retained.flexApproval || retained.japanApproval || retained.topicBinding ||
       !retained.carriedFrom || !retained.carryHash || !retained.originalDate || o.date<=today ||
       catchUp || op.priorTemplate || restoring ||
       !["date","country","lane","index","title","type","model","comparison"].every(k=>
          retained[k as keyof Order]===o[k as keyof typeof o]) ||
       ["keyword","pageUrl","queryLanguage"].some(k=>retained[k as keyof Order]!=null &&
          retained[k as keyof Order]!==o[k as keyof typeof o]))reject();
    if(o.lane==="refresh"){
      if(!op.refresh || pin.pricingOriginal || !retained.keyword || !retained.pageUrl || !retained.queryLanguage)reject();
    }else if(o.lane==="extra"){
      const historical=graph.retainedPricing?.get(retained.id),pricing=pin.pricingOriginal;
      if(!historical || !pricing || op.refresh || !retained.model || retained.type!=="pricing" ||
         retained.keyword || retained.pageUrl || retained.queryLanguage ||
         historical.sourceHash!==retained.sourceHash || historical.carryHash!==retained.carryHash ||
         historical.draftHash!==pricing.draftHash || historical.reviewHash!==pricing.reviewHash ||
         !current(o,new Date(o.date+"T10:15:00+08:00")))reject();
    }else reject();
  }
  if(catchUp && o.lane!=="refresh" || !restoring && !retained && ["es","pt"].includes(o.queryLanguage))reject();
  const {expectedDigest,...request}=op;
  if(op.start<JP_FROM || !admissionWindow({...op,date:o.date},now) ||
     workflowHash(old)!==op.agendaHash || op.requestId!=="admit-"+workflowHash({...request,requestId:""})) conflict();
  const plan=graph.keywordPlan;
  if(!plan || plan.revision!==op.keywordPlan.revision || plan.digest!==op.keywordPlan.digest ||
     plan.digest!==signalDigest(plan.report) || plan.report.channel!=="keyword-plan" ||
     plan.report.day!==today || plan.report.week!==op.start || plan.report.calendarHash!==op.calendarHash ||
     Date.parse(plan.report.observedAt)>Date.parse(r.checkedAt)) conflict();
  const sameSlot=(s:{date:string;country:string;lane?:string;index?:number})=>
    s.date===o.date && s.country===o.country && s.lane===o.lane && s.index===o.index;
  const selected=plan.report.rows.filter(sameSlot);
  if(selected.length!==1 || selected[0].keyword!==o.keyword || selected[0].target!==o.pageUrl ||
     selected[0].keywordGroup && selected[0].keywordGroup.language!==o.queryLanguage) reject();
  const group=selected[0].keywordGroup;
  if(o.lane==="refresh"){
    if(!group || group.intent!==o.intake.intent || new Set([o.keyword,...group.secondary.map(s=>s.query)]
      .map(q=>key(o.country,q))).size!==group.secondary.length+1) reject();
    checkNativeSecondaries(op,group.secondary);
  }else if(op.refresh || r.secondaryReview) reject();
  const identity={date:o.date,country:o.country,lane:o.lane,index:o.index,keyword:o.keyword,
    queryLanguage:o.queryLanguage,pageUrl:o.pageUrl,topicBinding:op.topicBinding};
  // Pin the source before the duplicate check, which itself references sourceHash.
  // The subsequent review covers the whole proposal, including the resulting intake.
  const {sourceHash:_sourceHash,...proposal}=o;
  const binding={identity,plan:op.keywordPlan,agendaHash:op.agendaHash,
    calendarHash:op.calendarHash,priorTemplate:prior,refresh:op.refresh,
    ...(op.retainedOrder?{retainedOrder:op.retainedOrder}:{}),
    ...(catchUp&&!restoring?{catchUpDay:op.catchUpDay}:{})};
  const proposalHash=workflowHash({...binding,proposal});
  if(!restoring && !retained && o.id!=="ed-"+workflowHash(identity).slice(0,24) || r.proposalHash!==proposalHash ||
     r.orderId!==o.id || r.sourceHash!==o.sourceHash || r.marketHash!==o.intake.sourceReceipt ||
     r.duplicateCheckHash!==o.intake.duplicateCheckHash ||
     r.author.normalize("NFKC").toLowerCase()===r.reviewer.normalize("NFKC").toLowerCase() ||
     Date.parse(o.intake.observed)>Date.parse(r.checkedAt) || Date.parse(r.checkedAt)>Date.parse(op.checkedAt) ||
     +now-Date.parse(r.checkedAt)>86400000 ||
     new Set([r.sourceHash,r.reviewHash,r.evidenceHash,r.marketHash,r.duplicateCheckHash,r.proposalHash]).size!==6) reject();
  const source={market:o.country,title:o.title,model:o.model??null,query:o.keyword,queryLanguage:o.queryLanguage,
    pageUrl:o.pageUrl,source:"topic",review:"research-only",outputHash:workflowHash(binding),
    ...(op.refresh && {cmsId:op.refresh.cms.id,bodySha256:op.refresh.cms.version,
      slug:o.pageUrl.split("/").at(-1),language:op.refresh.cms.language})};
  if(!restoring && !retained && workflowHash(source)!==o.sourceHash || !validPage(o) || (o.type==="comparison")!==!!o.comparison ||
     o.type==="tool" || o.type==="template" || o.lane==="regular" && (!op.topicBinding || o.story || o.model) ||
     o.lane==="extra" && (op.topicBinding || o.story?.kind!=="planned_hotspot" || !validateStory(o,now))) reject();
  const baseline=buildWeeks({...graph,agendas:existing,now}).find(w=>w.start===op.start);
  const slot=baseline?.slots.find(sameSlot);
  if(!slot || slot.taskId || slot.gpuDeferred ||
     (retained ? slot.order?.id!==retained.id || old.orders.filter(sameSlot).length!==1 :
       slot.order || slot.researchOnly || old.orders.some(sameSlot)) ||
     baseline?.planIds.length!==1 || baseline.planIds[0]!==op.planId) noVacancy();
  const originals=(old.researchPool??[]).filter(sameSlot);
  if(o.lane==="refresh"){
    checkRefreshAdmission(op,graph,originals);
  }else if(prior){
    const [template]=originals;
    if(originals.length!==1 || template.id!==prior.id || template.sourceHash!==prior.sourceHash ||
       template.type!=="template" || template.lane!=="regular" || !template.model ||
       !unbooked.safeParse(template).success || template.keyword || template.pageUrl ||
       template.queryLanguage || template.japanResearch || tasksHaveOriginal(graph,template.id)) reject();
  }else if(originals.length) reject();
  if(tasksHaveOriginal(graph,o.id) || graph.plans.some(p=>p.taskIds.includes(o.id))) reject();
  const all=existing.flatMap(a=>[...a.orders,...(a.researchPool??[])].filter(row=>
    row!==retained && (!restoring||row!==originals[0]) &&
    !(retained && a.start===retained.carriedFrom && row.id===retained.id &&
      row.sourceHash===retained.sourceHash && row.date===retained.originalDate &&
      row.state==="research" && !row.taskId && !row.runId && !row.evidenceHash)));
  if(catchUp && group){
    const queries=new Set([o.keyword,...group.secondary.map(s=>s.query)].map(q=>key(o.country,q)));
    const matches=(row:{country?:string|null;keyword?:string|null})=>
      row.country===o.country && row.keyword && queries.has(key(o.country,row.keyword));
    if(all.some(row=>row.taskId===o.id || row.priorRefresh?.taskId===o.id || matches(row)) ||
       graph.tasks.some(t=>t.siteDomain==="flatkey.ai" && !t.deletedAt &&
         !["published","verified"].includes(t.status) && (t.pageUrl===o.pageUrl || matches(t))))reject();
  }
  for(const term of r.secondaryReview??[]){
    const matches=(row:{keyword?:string|null})=>row.keyword && key(o.country,row.keyword)===key(o.country,term.query);
    if(all.some(matches) || graph.tasks.some(t=>t.siteDomain==="flatkey.ai" && matches(t)) ||
      graph.publications.some(p=>p.siteDomain==="flatkey.ai" && matches(p)))reject();
  }
  const cmsId=op.refresh?.cms.id;
  if(cmsId && all.some(row=>row.pageUrl===o.pageUrl || row.intake?.originalCmsId===cmsId ||
     row.glossaryApproval?.originalCmsId===cmsId ||
     row.country===o.country && row.keyword && key(o.country,row.keyword)===key(o.country,o.keyword))) reject();
  if(all.some(row=>row.id===o.id || row.sourceHash===o.sourceHash ||
     row.country===o.country && row.intake && key(row.country,row.intake.intent)===key(o.country,o.intake.intent) ||
     row.japanResearch && (row.japanResearch.pageUrl===o.pageUrl ||
       o.country==="JP" && key("JP",row.japanResearch.keyword)===key("JP",o.keyword)))) reject();
  checkEligibility(o,graph,now,existing);
  const result:Order=structuredClone({...retained,...o});
  if(op.qualificationVersion===1)result.advanceQualification=advanceQualification(result,r,op.version+1);
  if(op.topicBinding)result.topicBinding={...op.topicBinding,planId:op.planId,
    planVersion:op.planVersion,version:op.version+1};
  const saved={...old,version:old.version+1,orders:retained?
    old.orders.map(row=>row===retained?result:row):[...old.orders,result]};
  if(restoring)saved.researchPool=old.researchPool!.filter(row=>row.id!==o.id);
  if(expectedDigest && expectedDigest!==workflowHash(saved)) conflict();
  return result;
}

function tasksHaveOriginal(graph:Graph, id:string) {
  return graph.tasks.some(t=>t.id===id) || graph.publications.some(p=>p.taskId===id);
}

export function prepareAgenda(input:unknown,existing:Agenda[],graph:Graph,now=new Date()):Agenda {
  const op=agendaInput.parse(input), today=seoToday(now), old=existing.find(a=>a.start===op.start);
  if((old?.version??0)!==op.version)conflict();
  const week=workWeekDateRange(today);
  const earliest=op.action==="replace"||op.action==="claim"?week.start:shiftDay(week.start,-28);
  if(workWeekDateRange(op.start).start!==op.start||op.start<earliest||op.start>shiftDay(week.start,7))reject();
  const previous=old?.orders||[];
  const result:Agenda={start:op.start,version:op.version+1,orders:structuredClone(previous)};
  if(old?.researchPool)result.researchPool=structuredClone(old.researchPool);
  const dates=agendaSlots(op.start,previous);
  const ownsSlot=(o:Order)=>dates.some(s=>s.date===o.date&&s.country===o.country&&s.lane===o.lane&&s.index===o.index);
  const availableJapan=(row:Order)=>ownsSlot({...row,country:"JP"}) &&
    !result.orders.some(o=>o.date===row.date&&o.country==="JP"&&o.index===row.index);
  // In the original 75-position week only the second extra (2) or second
  // refresh (4) per market could drop out of the rotation. Preserve those
  // exact research records for an unrelated save or explicit withdrawal.
  // Never reinterpret them as a different market, position or active job.
  const retiredPosition=(o:Order)=>op.start===JP_FROM && o.country!=="JP" && !ownsSlot(o) &&
    (o.lane==="extra" && o.index===2 || o.lane==="refresh" && o.index===4) &&
    dates.some(s=>s.date===o.date && s.country===o.country && s.lane===o.lane) &&
    unbooked.safeParse(o).success && previous.some(p=>p.id===o.id && workflowHash(p)===workflowHash(o));
  const tasks=new Map(graph.tasks.map(t=>[t.id,t]));
  const live=new Set(graph.publications.filter(p=>p.siteDomain==="flatkey.ai"&&["published","verified"].includes(p.status)).map(p=>p.pageUrl));
  // The execution date belongs to the request. The original slot and its
  // evidence remain on the calendar date that was reviewed.
  const catchUp=(op.action==="bind"||op.action==="claim") && op.catchUpDay!==undefined;
  if(catchUp){
    const rows=op.action==="bind" ? old?.researchPool : old?.orders;
    const row=rows?.find(o=>o.id===op.id);
    const advance=op.action==="claim"&&row?.advanceQualification&&graph.advanceAdmission&&
      graph.advanceAdmission.input.start===op.start&&graph.advanceAdmission.input.version<op.version&&
      workflowHash(graph.advanceAdmission.order)===workflowHash(row)?graph.advanceAdmission:undefined;
    const threshold=Date.parse(today+"T10:15:00+08:00");
    if(op.catchUpDay!==today||op.start!==week.start||!isSeoWorkday(now)||+now<threshold||
       !row||row.date>=today||!ownsSlot(row)||row.state!=="research"||row.sourceHash!==op.sourceHash||
       !op.intake||row.taskId||row.runId||row.evidenceHash||row.draftHash||row.reviewHash||row.reviewRun||
       row.reviewEvidenceHash||row.reviewScore!==undefined||row.reason||row.updatedAt||
       (!advance&&(row.carriedFrom||row.originalDate||row.carryHash||row.advanceQualification))||row.manualRecovery||row.priorRefresh||row.glossaryApproval||
       row.flexApproval||row.japanApproval||row.japanResearch||
       !(["regular","extra"].includes(row.lane)||op.action==="claim"&&row.lane==="refresh"))reject();
    const refresh=row.lane==="refresh";
    if(advance&&!graph.plans.some(p=>p.id===advance.input.planId&&p.version===advance.input.planVersion&&
      ["reviewed","scheduled"].includes(p.status)&&"executionRange" in p.targets&&
      p.targets.executionRange.start===op.start))reject();
    let predecessor:Order|undefined;
    if(refresh&&!advance){
      const admitted=graph.refreshAdmission;
      if(op.action!=="claim" || !admitted?.refresh || admitted.start!==op.start || admitted.version>=op.version ||
         admitted.catchUpDay!==admitted.workDay || admitted.workDay<=row.date || admitted.workDay>=today ||
         dates.some(s=>s.date>admitted.workDay && s.date<today) ||
         admitted.review.verdict!=="pass" || !admitted.review.independent ||
         admitted.review.orderId!==row.id || admitted.review.sourceHash!==row.sourceHash ||
         workflowHash(admitted.order)!==workflowHash(row) || !row.intake ||
         row.story || row.topicBinding || row.model ||
         !(row.type==="tutorial"||row.type==="comparison"&&row.comparison==="technical") ||
         row.intake.originalCmsId!==admitted.refresh.cms.id || row.intake.currentVersion!==admitted.refresh.cms.version ||
         row.intake.duplicateCheckHash===op.intake.duplicateCheckHash ||
         graph.publications.some(p=>p.siteDomain==="flatkey.ai"&&p.pageUrl===row.pageUrl&&
           !["published","verified"].includes(p.status)) ||
         existing.some(w=>[...w.orders,...(w.researchPool??[])].some(o=>o.runId===op.runId||o.reviewRun===op.runId)) ||
         !graph.plans.some(p=>p.id===admitted.planId && p.version===admitted.planVersion &&
           ["reviewed","scheduled"].includes(p.status) && "executionRange" in p.targets &&
           p.targets.executionRange.start===op.start))reject();
      // Only the exact unrelated research template displaced at admission may share the slot.
      const prior=admitted.refresh.priorResearch;
      if(prior && admitted.refresh.originalSource===undefined){
        const archived=old?.researchPool?.filter(o=>o.id===prior.id);
        predecessor=archived?.[0];
        if(!predecessor || archived?.length!==1 || !unbooked.safeParse(predecessor).success ||
           predecessor.sourceHash!==prior.sourceHash || predecessor.date!==row.date ||
           predecessor.country!==row.country || predecessor.index!==row.index || predecessor.lane!=="refresh" ||
           predecessor.id===row.id || !predecessor.keyword || !predecessor.pageUrl ||
           tasksHaveOriginal(graph,predecessor.id))reject();
      }
    }
    if(refresh&&advance){
      const admitted=advance.input;
      if(!admitted.refresh||!row.intake||row.story||row.model||row.topicBinding||
        row.intake.originalCmsId!==admitted.refresh.cms.id||row.intake.currentVersion!==admitted.refresh.cms.version||
        row.intake.duplicateCheckHash===op.intake.duplicateCheckHash)reject();
    }
    const sameSlot=(o:Order)=>o.date===row.date&&o.country===row.country&&o.index===row.index;
    if(existing.some(a=>[...a.orders,...(a.researchPool??[])].some(o=>o!==row&&
       !(advance&&a.start===row.carriedFrom&&o.id===row.id&&o.sourceHash===row.sourceHash&&
         o.date===row.originalDate&&o.state==="research"&&!o.taskId&&!o.runId&&!o.evidenceHash)&&
       (o.id===row.id||o.taskId===row.id||sameSlot(o)&&o!==predecessor||o.pageUrl===op.pageUrl||
        refresh && (o.intake?.originalCmsId===op.intake?.originalCmsId ||
          o.glossaryApproval?.originalCmsId===op.intake?.originalCmsId)||
        o.country===row.country&&o.keyword&&key(o.country,o.keyword)===key(row.country,op.keyword))))||
       tasks.has(row.id)||graph.plans.some(p=>p.taskIds.includes(row.id))||
       graph.publications.some(p=>p.taskId===row.id))reject();
    if(op.action==="claim"){
      const reviewed=refresh||advance?{...row.intake,duplicateCheckHash:op.intake.duplicateCheckHash,
        ...(advance&&op.advancePricing?{observed:op.intake.observed,sourceReceipt:op.intake.sourceReceipt}:{})}:row.intake;
      if(seoToday(new Date(op.checkedAt))!==today||Date.parse(op.checkedAt)<threshold||
         !row.intake||workflowHash(reviewed)!==workflowHash(op.intake))reject();
      if(row.lane==="regular"){
        const binding=row.topicBinding;
        if(!binding||row.story||!Number.isSafeInteger(binding.version)||binding.version<=0||
           !graph.plans.some(p=>p.id===binding.planId&&p.version===binding.planVersion&&
             ["reviewed","scheduled"].includes(p.status)&&"executionRange" in p.targets&&
             p.targets.executionRange.start===op.start)||binding.version>op.version)reject();
      }else if(!refresh&&(!row.story||row.topicBinding||
        (advance&&op.advancePricing?op.advancePricing.story.marketHash:row.story.marketHash)!==op.intake.sourceReceipt))reject();
    }
  }
  if("planId" in op){
    const plan=graph.plans.find(p=>p.id===op.planId);
    if(!plan||plan.version!==op.planVersion||!("executionRange" in plan.targets)||
      plan.targets.executionRange.start!==op.start||!["reviewed","scheduled"].includes(plan.status))conflict();
    // Only an independently vetted transition may put a withdrawn original
    // back on its own date. A claim alone cannot restore a research row.
    if(result.researchPool && (op.action==="approveFlex" || op.action==="approveJapanese" ||
       op.action==="approveGlossary" || op.action==="bind" && op.intake)){
      const index=result.researchPool.findIndex(o=>o.id===op.id && o.sourceHash===op.sourceHash);
      if(index>=0){
        const [original]=result.researchPool.splice(index,1);
        // Keep old, unrotated positions in the archive. A different market
        // or index cannot inherit the withdrawn ID and its evidence.
        if(original.date<today && !catchUp || !ownsSlot(original) || !unbooked.safeParse(original).success ||
           existing.some(a=>a.start>op.start && a.orders.some(o=>o.id===original.id))) reject();
        result.orders.push(original);
      }
    }
    if(op.action==="admitOriginal"){
      if(!old)conflict();
      const admitted=admitOriginal(op,old,graph,existing,now);
      if(op.retainedOrder)result.orders=result.orders.map(row=>row.id===op.retainedOrder!.id?admitted:row);
      else result.orders.push(admitted);
      if(op.refresh?.originalSource!==undefined)result.researchPool=result.researchPool!.filter(row=>row.id!==op.order.id);
    }else if(op.action==="replan"){
      if(!old || op.start!==week.start || !isSeoWorkday(now) || workflowHash(old)!==op.agendaHash ||
         op.requestId!=="replan-"+workflowHash({...op,requestId:""})) conflict();
      const removed=result.orders.filter(o=>unbooked.safeParse(o).success);
      if(removed.length!==op.withdraw.length || removed.some((o,i)=>
        o.id!==op.withdraw[i].id || o.sourceHash!==op.withdraw[i].sourceHash ||
        tasks.has(o.id) || graph.publications.some(p=>p.taskId===o.id) ||
        !ownsSlot(o) && !retiredPosition(o)
      )) reject();
      const ids=new Set(removed.map(o=>o.id));
      if(ids.size!==removed.length || result.orders.some(o=>ids.has(o.id)&&!removed.includes(o))) reject();
      result.orders=result.orders.filter(o=>!ids.has(o.id));
      result.researchPool=[...(result.researchPool??[]),...removed];
    }else if(op.action==="recoverBrWriter"){
      const row=result.orders.find(o=>o.id===op.id);
      if(!row||!old||op.start!==week.start||!isSeoWorkday(now)||!ownsSlot(row)||
        row.date>today||+now<Date.parse(today+"T10:15:00+08:00")||
        !validPage(row)||row.state!=="research"||row.taskId||row.intake||row.runId||
        row.reviewHash||row.draftHash||row.evidenceHash||row.reason||row.carriedFrom)reject();
      const intake=brWriterIntake(op,existing,graph,now);
      if(!intake)reject();
      checkEligibility({...row,intake},graph,now,existing);
      Object.assign(row,{state:"drafting",runId:op.runId,evidenceHash:op.evidence.sha256,
        intake,updatedAt:op.cms.checkedAt});
    }else if(op.action==="recoverReviewedRefresh"){
      if(!old||op.start!==week.start||!isSeoWorkday(now)||workflowHash(old)!==op.agendaHash||
        op.requestId!=="manual-review-"+workflowHash({...op,requestId:""})||
        new Set(op.rows.map(r=>r.id)).size!==op.rows.length)reject();
      const occupied=existing.flatMap(a=>a.orders);
      const runs=new Set(occupied.flatMap(o=>[o.runId,o.reviewRun]));
      const reviews=new Set(occupied.map(o=>o.reviewHash));
      for(const item of op.rows){
        const row=result.orders.find(o=>o.id===item.id),review=item.review;
        if(!row||row.date!==today||row.lane!=="refresh"||row.type!=="pricing"||row.model||
          row.state!=="research"||row.taskId||row.runId||row.intake||row.story||row.carriedFrom||
          row.draftHash||row.evidenceHash||row.reviewHash||row.reviewRun||row.reviewEvidenceHash||
          row.reason||row.sourceHash!==item.sourceHash||!validPage(row)||
          !dates.some(s=>s.country===row.country&&s.date===today&&s.lane==="refresh"&&s.index===row.index)||
          occupied.filter(o=>o.id===row.id).length!==1||
          runs.has(item.runId)||runs.has(item.reviewRun)||item.runId===item.reviewRun||
          reviews.has(review.reviewHash)||seoToday(new Date(item.checkedAt))!==today||
          seoToday(new Date(review.checkedAt))!==today||Date.parse(review.checkedAt)>Date.parse(item.checkedAt)||
          Date.parse(item.checkedAt)>+now||+now-Date.parse(item.checkedAt)>3600000||
          new Set([item.terminalHash,item.approvalHash,item.writerReceiptHash,item.scopeHash,item.cmsReadbackHash,
            row.sourceHash,review.draftHash,review.evidenceHash,review.reviewHash,review.formatHash]).size!==10)reject();
        checkPricingReview(review,row,now);
        if(item.priorRefresh)row.priorRefresh=item.priorRefresh;
        checkEligibility({...row,intake:item.intake},graph,now,existing);
        runs.add(item.runId);runs.add(item.reviewRun);reviews.add(review.reviewHash);
        Object.assign(row,{state:"held",runId:item.runId,reviewRun:item.reviewRun,reviewScore:review.score,
          draftHash:review.draftHash,evidenceHash:review.evidenceHash,reviewHash:review.reviewHash,
          intake:item.intake,updatedAt:item.checkedAt,manualRecovery:{
            approvalHash:item.approvalHash,terminalHash:item.terminalHash,writerReceiptHash:item.writerReceiptHash,
            scopeHash:item.scopeHash,cmsReadbackHash:item.cmsReadbackHash,formatHash:review.formatHash}});
      }
    }else if(op.action==="approveGlossary"){
      const row=result.orders.find(o=>o.id===op.id);
      const approval=op.approval;
      if(!old || op.start!==week.start || !isSeoWorkday(now) || workflowHash(old)!==op.agendaHash ||
        op.requestId!=="glossary-review-"+workflowHash({...op,requestId:""}) ||
        !row || row.sourceHash!==op.sourceHash || row.date<=today || row.glossaryApproval ||
        row.japanResearch || row.topicBinding || row.reviewHash || row.reviewRun || row.reviewEvidenceHash ||
        row.originalDate || row.carryHash || !validPage(row) || seoToday(new Date(approval.checkedAt))!==today ||
        !dates.some(s=>s.date===row.date&&s.country===row.country&&s.index===row.index&&s.lane==="refresh") ||
        existing.some(a=>a.orders.some(o=>o.glossaryApproval?.reviewHash===approval.reviewHash ||
          o.glossaryApproval?.evidenceHash===approval.evidenceHash)))reject();
      row.glossaryApproval=approval;
      if(op.priorRefresh)row.priorRefresh=op.priorRefresh;
      if(!prewritingApproved(row,now))reject();
      checkConflicts(row,graph,now,existing);
    }else if(op.action==="approveFlex"){
      const row=result.orders.find(o=>o.id===op.id), a=op.approval;
      if(!old || op.start!==week.start || !isSeoWorkday(now) || workflowHash(old)!==op.agendaHash ||
         op.requestId!=="flex-review-"+workflowHash({...op,requestId:""}) || !row ||
         row.date<today || row.sourceHash!==op.sourceHash || row.type!==a.originalType ||
         (row.date===today && (!a.earlierStopHash || +now>=Date.parse(today+"T14:15:00+08:00"))) ||
         row.title!==a.originalTitle || row.model!==a.originalModel || row.state!=="research" ||
         row.flexApproval || row.keyword || row.queryLanguage || row.pageUrl || row.reviewHash ||
         row.reviewRun || row.reviewEvidenceHash || row.priorRefresh || row.carryHash || row.originalDate ||
         !dates.some(s=>s.date===row.date && s.country===row.country && s.index===row.index && s.lane==="extra") ||
         seoToday(new Date(a.checkedAt))!==today || Date.parse(a.checkedAt)>+now) reject();
      const all=existing.flatMap(agenda=>[...agenda.orders,...(agenda.researchPool??[])]);
      if(all.filter(o=>o.id===op.id).length!==1)reject();
      for(const prior of all){
        const review=prior.flexApproval ?? prior.japanApproval ?? prior.glossaryApproval;
        if(review && (review.reviewHash===a.reviewHash || review.evidenceHash===a.evidenceHash ||
             review.marketHash===a.marketHash || prior.flexApproval?.keywordId===a.keywordId)) reject();
      }
      Object.assign(row,{keyword:a.keyword,queryLanguage:a.queryLanguage,pageUrl:a.pageUrl,
        title:a.title,type:a.type,flexApproval:a});
      delete row.model;
      if(!prewritingApproved(row,now) || !validPage(row)) reject();
      checkConflicts(row,graph,now,existing);
    }else if(op.action==="approveJapanese"){
      const row=result.orders.find(o=>o.id===op.id),a=op.approval,p=op.proposal;
      if(!old||op.start!=="2026-12-25"||!isSeoWorkday(now)||workflowHash(old)!==op.agendaHash||
        op.requestId!=="jp-review-"+workflowHash({...op,requestId:""})||!row||row.date<today||
        row.sourceHash!==op.sourceHash||row.sourceHash!==a.originalSourceHash||row.country!==a.originalCountry||
        row.title!==a.originalTitle||row.type!==a.originalType||row.model!==a.originalModel||!availableJapan(row)||
        row.state!=="research"||row.lane!=="extra"||row.taskId||row.runId||row.story||row.intake||row.topicBinding||
        row.pageUrl||row.keyword||row.queryLanguage||row.japanApproval||!row.japanResearch||
        workflowHash(row.japanResearch)!==workflowHash(p)||Date.parse(a.checkedAt)>+now||
        +now-Date.parse(a.checkedAt)>86400000||seoToday(new Date(a.checkedAt))!==today||
        !dates.some(s=>s.date===row.date&&s.country===row.country&&s.index===row.index&&s.lane==="extra"))reject();
      Object.assign(row,{country:"JP",queryLanguage:"ja",keyword:p.keyword,pageUrl:p.pageUrl,
        title:a.title,type:a.type,japanApproval:a});
      delete row.model;
      if(!approvedJapan(row)||!validPage(row)||live.has(p.pageUrl)||
        graph.tasks.some(t=>t.siteDomain==="flatkey.ai"&&!t.deletedAt&&
          (t.pageUrl===p.pageUrl||t.country==="JP"&&t.keyword&&key("JP",t.keyword)===key("JP",p.keyword))))reject();
    }else if(op.action==="reserveJapanese"){
      // A review target is attached to the original row. No new slot or
      // executable order is introduced. Only the two approved days qualify.
      if(!old||op.start!=="2026-12-25"||!isSeoWorkday(now)||
        workflowHash(old)!==op.agendaHash||op.requestId!=="jp-"+workflowHash({...op,requestId:""})||
        new Set(op.rows.map(r=>r.proposal.date)).size!==op.rows.length)reject();
      const used=existing.flatMap(a=>a.orders);
      for(const target of op.rows){
        const row=result.orders.find(o=>o.id===target.id);
        const p=target.proposal;
        const checked=Date.parse(p.checkedAt);
        if(!row||row.date!==p.date||row.date<=today||row.country!==target.slotCountry||
          row.index!==target.index||row.sourceHash!==target.sourceHash||row.lane!=="extra"||
          row.state!=="research"||row.taskId||row.story||row.topicBinding||row.runId||row.intake||
          row.keyword||row.queryLanguage||row.pageUrl||row.draftHash||row.evidenceHash||row.carriedFrom||
          row.japanResearch||!availableJapan(row)||!dates.some(s=>s.date===row.date&&s.country===row.country&&s.index===row.index&&s.lane==="extra")||
          checked>+now||+now-checked>86400000||seoToday(new Date(checked))!==today||
          p.sourceReceipt===p.queueHash||!/[\u3040-\u30ff\u3400-\u9fff]/u.test(p.keyword)||
          !/^https:\/\/flatkey\.ai\/ja\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.pageUrl)||hasBlogYear(p.pageUrl)||
          live.has(p.pageUrl))reject();
        const duplicate=(x:{pageUrl?:string|null;country?:string|null;keyword?:string|null})=>
          x.pageUrl===p.pageUrl||x.country==="JP"&&x.keyword&&key("JP",x.keyword)===key("JP",p.keyword);
        if(used.some(o=>duplicate(o)||o.japanResearch&&duplicate(o.japanResearch))||
          result.orders.some(o=>o.japanResearch&&(o.date===p.date||duplicate(o.japanResearch)))||
          graph.tasks.some(t=>t.siteDomain==="flatkey.ai"&&!t.deletedAt&&duplicate(t))||
          graph.publications.some(t=>t.siteDomain==="flatkey.ai"&&duplicate(t)))reject();
        row.japanResearch=p;
      }
    }else if(op.action==="bind"){
      const row=result.orders.find(o=>o.id===op.id);
      if(!row||row.flexApproval||row.japanResearch||row.glossaryApproval||row.date<today&&!catchUp||row.sourceHash!==op.sourceHash||row.state!=="research"||row.taskId||row.story||
        row.topicBinding||row.runId||row.evidenceHash||row.intake||
        !dates.some(s=>s.date===row.date&&s.country===row.country&&s.index===row.index&&s.lane===row.lane)||
        !isSeoWorkday(now)||now.getTime()<Date.parse(today+"T10:15:00+08:00")||
        row.keyword&&row.keyword!==op.keyword||row.pageUrl&&row.pageUrl!==op.pageUrl||row.queryLanguage&&row.queryLanguage!==op.queryLanguage||
        live.has(op.pageUrl)||graph.tasks.some(t=>t.siteDomain==="flatkey.ai"&&!t.deletedAt&&!t.loopWork&&
           ["planned","ready","drafting","review_pending","approved"].includes(t.status)&&
           (t.pageUrl===op.pageUrl||t.country===row.country&&t.keyword&&key(t.country,t.keyword)===key(row.country,op.keyword))))reject();
      Object.assign(row,{keyword:op.keyword,pageUrl:op.pageUrl,queryLanguage:op.queryLanguage});
      if(!validPage(row)||op.keyword===row.title)reject();
      if(row.lane==="extra"&&row.carriedFrom){
        if(!op.pricingReview||!op.story||row.date!==today||seoToday(new Date(op.story.observedAt))!==today||
          seoToday(new Date(op.pricingReview.checkedAt))!==today||Date.parse(op.pricingReview.checkedAt)<Date.parse(op.story.observedAt))reject();
        checkPricingReview(op.pricingReview,row,now);
      }else if(op.pricingReview)reject();
      if(row.lane==="regular"){
        if(!op.topicBinding||op.story||!op.intake||tasks.has(row.id)||plan.taskIds.includes(row.id))reject();
        row.intake=op.intake;
        row.topicBinding={...op.topicBinding,planId:plan.id,planVersion:plan.version,version:result.version};
      }else{
        if(row.lane!=="extra"||!op.story||op.topicBinding)reject();
        row.story=op.story;
        if(catchUp)row.intake=op.intake;
        if(!validateStory(row,now))reject();
      }
      if(op.intake)checkEligibility({...row,intake:op.intake},graph,now,existing);
    }else if(op.action==="rapid"){
      if(op.start!==week.start||!old||op.order.date!==today)reject();
      const additive=op.start>=JP_FROM;
      const o:Order={...op.order,lane:"extra",index:1};
      const baseline=buildWeeks({...graph,agendas:[old],now}).find(w=>w.start===op.start);
      if(!baseline||baseline.planIds.length!==1)reject();
      const chosen=rapidSlot(o,previous,existing.filter(a=>a.start!==op.start),now,baseline.slots.filter(s=>s.taskId));
      if("reason" in chosen||(additive?chosen.lane!=="rapid"||chosen.index<rapidPolicy.burstIndex:chosen.lane!=="extra")||
        additive && previous.some(p=>p.story?.kind==="rapid_hotspot" &&
          p.story.eventId===op.order.story.eventId && p.story.originCountry!==op.order.story.originCountry)||
        o.type==="tool"||!validPage(o)||live.has(o.pageUrl!)||
        (o.type==="comparison")!==Boolean(o.comparison)||
        graph.tasks.some(t=>t.siteDomain==="flatkey.ai"&&!t.deletedAt&&!t.loopWork&&
           ["planned","ready","drafting","review_pending","approved"].includes(t.status)&&
           (t.pageUrl===o.pageUrl||t.country===o.country&&t.keyword&&key(t.country,t.keyword)===key(o.country,o.keyword!))))reject();
      result.orders.push({...o,...chosen});
    }else{
    // Replacements may only change the unclaimed tail. Save a full immutable snapshot at each version.
    const locked=previous.filter(o=>retiredPosition(o)||o.flexApproval||o.japanResearch||o.glossaryApproval||o.story||o.topicBinding||
      o.lane==="refresh"&&o.intake||o.date<today||o.carriedFrom||o.state!=="research"&&o.state!=="assigned"||
      o.taskId&&tasks.get(o.taskId)?.status!=="ready");
    // A carry-only request adds to the existing week. A replacement must cover
    // every mutable original and cannot use a new date to bypass carry checks.
    const carryOnly=!!op.carry?.length&&op.orders.length===0;
    const replacement=new Map(op.orders.map(o=>[o.id,o]));
    if(!carryOnly&&previous.some(o=>{
      if(locked.includes(o))return false;
      const next=replacement.get(o.id);
      return !next||next.sourceHash!==o.sourceHash||next.taskId!==o.taskId||
        next.country!==o.country||next.lane!==o.lane||next.type!==o.type||
        (o.lane==="extra"&&(next.date!==o.date||next.index!==o.index));
    }))reject();
    const carried:Order[]=[];
    const carryIds=new Set<string>();
    const carrySlots=new Set<string>();
    const destination=op.carry?.some(c=>c.pricingReview)
      ?buildWeeks({...graph,agendas:existing,now}).find(w=>w.start===op.start):undefined;
    for(const c of op.carry||[]){
      const source=existing.find(a=>a.start===c.from&&a.version===c.version);
      const from=source?.orders.find(o=>o.id===c.id)??source?.researchPool?.find(o=>o.id===c.id);
      // Only unclaimed research can consume a new slot. Never copy attempts, original tasks,
      // stale trends, rejected material, or approvals into a fresh queue.
      if(c.from!==shiftDay(op.start,-7)||!from||from.date>=today||from.state!=="research"||from.taskId||from.story||from.topicBinding||from.glossaryApproval||from.flexApproval||from.japanResearch||
        from.sourceHash!==c.sourceHash||c.date<today||Date.parse(c.checkedAt)>now.getTime()||
        now.getTime()-Date.parse(c.checkedAt)>86400000||
        !dates.some(s=>s.date===c.date&&s.index===c.index&&s.country===from.country&&s.lane===from.lane))reject();
      if(from.lane==="extra"){
        const review=c.pricingReview;
        if(!carryOnly||!review||from.type!=="pricing"||!from.model||from.runId||from.evidenceHash||from.draftHash||
          from.reviewHash||from.reviewRun||from.reviewEvidenceHash||from.reviewScore!==undefined||from.reason||from.intake||from.carriedFrom||from.carryHash||from.originalDate||
          from.keyword||from.pageUrl||from.queryLanguage||c.date<=today||seoToday(new Date(c.checkedAt))!==today||
          Date.parse(review.checkedAt)>Date.parse(c.checkedAt)||seoToday(new Date(review.checkedAt))<from.date||
          graph.tasks.some(t=>t.id===from.id)||graph.publications.some(p=>p.taskId===from.id))reject();
        checkPricingReview(review,from,now);
        const {carryHash,...transfer}=c;
        if(carryHash!==workflowHash({transfer,start:op.start,version:op.version,planId:op.planId,planVersion:op.planVersion}))reject();
        const slot=destination?.slots.find(s=>s.date===c.date&&s.country===from.country&&s.lane===from.lane&&s.index===c.index);
        if(!slot||slot.taskId||slot.order||slot.gpuDeferred||slot.researchOnly||
          previous.some(o=>o.date===c.date&&o.country===from.country&&o.index===c.index))noVacancy();
      }else if(c.pricingReview||!["regular","refresh"].includes(from.lane))reject();
      const position=[c.date,from.country,c.index].join(":");
      if(carryIds.has(c.id))reject();
      if(carrySlots.has(position))noVacancy();
      carryIds.add(c.id);
      carrySlots.add(position);
      if(!validPage(from))reject();
      carried.push({...from,date:c.date,index:c.index,originalDate:from.originalDate||from.date,
        carriedFrom:c.from,carryHash:c.carryHash});
    }
    result.orders=carryOnly?[...result.orders,...carried]:[...locked,...carried,...op.orders];
    for (const o of op.orders) {
      if(old?.researchPool && o.state==="research" && !o.story) reject();
      if(o.story&&(o.story.kind==="rapid_hotspot"||!validateStory(o,now)||!o.taskId&&live.has(o.pageUrl!)))reject();
      if(o.date<today||o.date<CUTOVER||!dates.some(d=>d.date===o.date))reject();
      if(o.lane==="tool"){
        if(o.index<5||o.type!=="tool"||!o.taskId)reject();
      }else if(o.type==="tool"||!dates.some(d=>d.date===o.date&&d.country===o.country&&d.lane===o.lane&&d.index===o.index))reject();
      if((o.type==="comparison")!==Boolean(o.comparison)||o.lane==="extra"&&!o.model&&!o.story||
        Boolean(o.taskId)!==(o.state==="assigned")||!validPage(o)||o.lane==="refresh"&&!o.keyword||
        (o.queryLanguage&&(!o.keyword||o.queryLanguage.split("-")[0]!==locale[o.country])))reject();
      if (o.taskId && o.lane !== "tool") checkEligibility(o, graph, now, existing);
      if(o.taskId) {
        const t=tasks.get(o.taskId);
        const kind=o.lane==="regular"||o.lane==="extra"?"new":o.lane;
        if(!t||t.deletedAt||t.draftStartedAt||t.status!=="ready"||!plan.taskIds.includes(t.id)||category(t)!==kind||
          t.keyword!==o.keyword||t.country!==o.country||t.pageUrl!==o.pageUrl||qualification(t,live)||
          seoToday(new Date(t.dueAt))>o.date||o.lane==="extra"&&(!o.story||!t.capacityClass?.startsWith("authorized_"))||
          o.lane==="regular"&&t.capacityClass?.startsWith("authorized_"))reject();
      }
    }
    const tools=result.orders.filter(o=>o.lane==="tool");
    if(tools.length>2 || op.orders.some(o=>o.lane==="tool" && o.date>=toolFrom &&
      tools.some(other=>other!==o && other.date===o.date)))reject();
    }
  }else{
    const o=result.orders.find(row=>row.id===op.id);
    if(!o||o.taskId||o.date>today||op.action==="claim"&&o.date!==today&&!catchUp||
      existing.some(a=>a.start>op.start&&a.orders.some(other=>other.id===o.id))||!isSeoWorkday(now)||now.getTime()<Date.parse(today+"T10:15:00+08:00"))reject();
    // Only the server's admitted addition is claimable. Keep historical
    // overflow and expired events readable without granting a new lease.
    if(op.action!=="block"&&(o.story&&!current(o,now)||o.lane==="rapid"&&
      (op.start<JP_FROM||!validateStory(o,now)||!burstSlots([o],dates.map(s=>s.date)).some(s=>
        s.date===o.date&&s.country===o.country&&s.index===o.index&&s.lane===o.lane))))reject();
    if(["review","hold"].includes(op.action)&&!validPage(o))reject();
    if(op.action==="claim"){
      if(o.lane!=="rapid"&&!ownsSlot(o))reject();
      if(op.advancePricing){
        const accepted=graph.advanceAdmission,prior=accepted?.input.retainedOrder?.pricingOriginal;
        const fresh=op.advancePricing,{story,review}=fresh,original=o.story;
        if(!accepted||workflowHash(accepted.order)!==workflowHash(o)||!prior||
          !o.advanceQualification||!o.carriedFrom||o.lane!=="extra"||o.type!=="pricing"||
          !op.intake||!original||!current(o,now)||
          !["kind","origin","originCountry","sourceUrl","eventId","eventAt","catalogHash"].every(k=>
            original[k as keyof typeof original]===story[k as keyof typeof story])||
          story.expiresAt!==original.expiresAt||story.marketHash===original.marketHash||
          story.researchHash===original.researchHash||story.marketHash!==op.intake.sourceReceipt||
          story.observedAt!==op.intake.observed||seoToday(new Date(story.observedAt))!==today||
          Date.parse(story.observedAt)<Date.parse(original.observedAt)||
          Date.parse(story.observedAt)>Date.parse(review.checkedAt)||
          seoToday(new Date(review.checkedAt))!==today||Date.parse(review.checkedAt)>Date.parse(op.checkedAt)||
          review.draftHash!==prior.draftHash||review.evidenceHash!==op.evidenceHash||
          review.reviewHash===prior.reviewHash||review.reviewHash===o.advanceQualification.reviewHash)reject();
        checkPricingReview(review,o,now);
        if(!validateStory({...o,story},now))reject();
        o.story=story;
      }
      // Advance approval is planning evidence. The actual writer claim must
      // bind today's preflight and a newly reconciled duplicate scope.
      if(o.advanceQualification && (seoToday(new Date(op.checkedAt))!==today ||
        Date.parse(op.checkedAt)<Date.parse(today+"T10:15:00+08:00") ||
        op.evidenceHash===o.advanceQualification.evidenceHash || !op.intake ||
        op.intake.duplicateCheckHash===o.intake?.duplicateCheckHash))reject();
      if(o.lane==="refresh" && o.intake && (op.intake?.originalCmsId!==o.intake.originalCmsId ||
        op.intake?.currentVersion!==o.intake.currentVersion || op.intake?.intent!==o.intake.intent)) reject();
      if(o.glossaryApproval){
        const a=o.glossaryApproval;
        if(!prewritingApproved(o,now) || !op.intake || op.intake.originalCmsId!==a.originalCmsId ||
          op.intake.currentVersion!==a.currentVersion || op.intake.sourceReceipt!==a.sourceReceipt ||
          seoToday(new Date(op.checkedAt))!==today || op.runId===a.reviewer || op.evidenceHash===a.evidenceHash)reject();
      }else if(o.flexApproval){
        const a=o.flexApproval;
        if(!prewritingApproved(o,now) || !op.intake || op.intake.sourceReceipt!==a.marketHash ||
           op.intake.observed!==a.observedAt || op.intake.intent!==a.intent || seoToday(new Date(op.checkedAt))!==today ||
           Date.parse(op.checkedAt)<Date.parse(a.checkedAt) ||
           (a.earlierStopHash && Date.parse(op.checkedAt)<Date.parse(today+"T14:15:00+08:00")) ||
           op.runId===a.reviewer || op.evidenceHash===a.evidenceHash)reject();
      }else if(approvedJapan(o)){
        if(!op.intake||op.intake.sourceReceipt!==o.japanApproval!.marketHash||
          seoToday(new Date(op.checkedAt))!==today||Date.parse(op.intake.observed)>Date.parse(o.japanApproval!.checkedAt)||
          Date.parse(op.intake.observed)<+now-28*86400000||
          Date.parse(op.checkedAt)<Date.parse(o.japanApproval!.checkedAt))reject();
      }else if((o.lane==="extra"||o.lane==="rapid")&&(!validateStory(o,now)||Date.parse(op.checkedAt)<Date.parse(o.story!.observedAt)))reject();
      if(existing.some(a=>a.orders.some(other=>other.reviewRun===op.runId)))reject();
      if(o.carriedFrom&&o.lane==="extra"&&(!op.intake||seoToday(new Date(op.intake.observed))!==today||
        seoToday(new Date(op.checkedAt))!==today))reject();
      if (o.state !== "research" || o.sourceHash !== op.sourceHash || o.queryLanguage !== op.queryLanguage ||
          o.keyword !== op.keyword || o.pageUrl !== op.pageUrl || !op.intake || op.evidenceHash === o.sourceHash ||
          Date.parse(op.intake.observed) > Date.parse(op.checkedAt) ||
          Date.parse(op.checkedAt) > +now || +now - Date.parse(op.checkedAt) > 86400000) reject();
      checkEligibility({ ...o, intake: op.intake }, graph, now, existing);
      Object.assign(o, { state:"drafting", runId:op.runId, evidenceHash:op.evidenceHash, intake:op.intake });
      if(!validPage(o))reject();
    }else if(op.action==="review"){
      if(o.state!=="drafting"||o.runId!==op.runId||o.evidenceHash!==op.evidenceHash)reject();
      // Keep claim evidence immutable. Final illustrations and reader checks may be
      // added later, so bind the independent review to the complete version as well.
      Object.assign(o,{state:"review",draftHash:op.draftHash,reviewEvidenceHash:op.reviewEvidenceHash||op.evidenceHash});
    }else if(op.action==="hold"){
      if(existing.some(a=>a.orders.some(other=>other.reviewHash===op.reviewHash||
          other.runId===op.reviewRun||other.reviewRun===op.reviewRun||other.reviewRun===op.runId)))reject();
      if(o.state!=="review"||o.runId!==op.runId||o.draftHash!==op.draftHash||(o.reviewEvidenceHash||o.evidenceHash)!==op.evidenceHash||
        op.reviewRun===op.runId||op.reviewHash===op.draftHash||op.reviewHash===op.evidenceHash)reject();
      Object.assign(o,{state:"held",reviewHash:op.reviewHash,reviewRun:op.reviewRun,reviewScore:op.score});
    }else if(op.action==="block"){
      if(!["research","drafting","review"].includes(o.state)||o.runId&&o.runId!==op.runId)reject();
      Object.assign(o,{state:"blocked",reason:op.reason,runId:op.runId});
    }else{
      if(o.state!=="blocked"||o.runId!==op.runId||o.reason==="rejected"||o.reason==="duplicate"||o.draftHash)reject();
      delete o.runId;delete o.reason;delete o.evidenceHash;delete o.intake;
      o.state="research";
    }
    o.updatedAt=now.toISOString();
  }
  const unique=new Set<string>(), seen=new Set<string>();
  const reservedTasks=new Set(existing.flatMap(a=>a.orders.flatMap(o=>o.priorRefresh?[o.priorRefresh.taskId]:[])));
  if(result.orders.some(o=>o.taskId&&reservedTasks.has(o.taskId)))reject();
  const active=[...existing.filter(a=>a.start!==op.start&&a.start>=shiftDay(week.start,-28)),result];
  const history=new Set(active.flatMap(a=>a.orders.flatMap(o=>o.carriedFrom?[o.carriedFrom+":"+o.id]:[])));
  // Unscheduled research remains visible to duplicate and carry checks.
  // It owns its original identity but consumes no executable slot.
  for(const o of active.flatMap(a=>[...a.orders,...(a.researchPool??[])].filter(o=>!history.has(a.start+":"+o.id)))) {
    for(const k of ["id:"+o.id,"title:"+key(o.country,o.title),o.pageUrl&&"url:"+o.pageUrl,
      o.taskId&&"task:"+o.taskId,o.keyword&&"query:"+key(o.country,o.keyword),o.runId&&"run:"+o.runId].filter(Boolean) as string[]) {
      if(unique.has(k))reject();
      unique.add(k);
    }
    if(o.japanResearch&&!o.japanApproval){
      for(const k of ["url:"+o.japanResearch.pageUrl,"query:"+key("JP",o.japanResearch.keyword)]){
        if(unique.has(k))reject();
        unique.add(k);
      }
    }
  }
  for(const o of active.flatMap(a=>a.orders.filter(o=>!history.has(a.start+":"+o.id)))) {
    const slot=[o.date,o.country,o.index].join(":");
    if(seen.has(slot))reject();
    seen.add(slot);
  }
  const projected=buildWeeks({...graph,agendas:[result],now}).find(w=>w.start===result.start);
  if(!projected||projected.planIds.length!==1)reject();
  for(const o of result.orders){
    if(o.taskId){
      const task=tasks.get(o.taskId);
      const withdrawn=o.lane==="tool"&&o.type==="tool"&&o.state==="assigned"&&!o.runId&&
        !o.draftHash&&!o.evidenceHash&&previous.some(p=>p.id===o.id&&workflowHash(p)===workflowHash(o))&&
        task?.siteDomain==="flatkey.ai"&&task.kind==="landing"&&task.status==="blocked"&&task.version>1&&
        task.title==="【用户已取消】"+o.title&&task.pageUrl===o.pageUrl&&task.keyword===o.keyword&&
        task.country===o.country&&task.language===o.queryLanguage&&seoToday(new Date(task.dueAt))===o.date&&
        !task.contentVersion&&!task.draftStartedAt&&projected.items.some(i=>i.taskId===o.taskId&&
          i.kind==="tool"&&i.original===o.date&&i.country===o.country&&!i.started&&i.date===null&&i.reason==="not_ready");
      if(withdrawn)continue;
      // An expired binding can survive an unrelated update unchanged. It no
      // longer has an execution date, and can never be newly assigned here.
      const retained=previous.some(p=>p.id===o.id&&workflowHash(p)===workflowHash(o))&&
        projected.slots.some(s=>s.taskId===o.taskId&&s.order?.id===o.id&&s.date===o.date);
      if(retained && projected.slots.some(s=>s.order?.id===o.id&&s.researchOnly))continue;
      if(!projected.items.some(i=>i.taskId===o.taskId&&(i.date===o.date||i.reason==="complete"||
          i.reason==="expired"&&retained)))reject();
    }else if(!projected.slots.some(s=>s.order?.id===o.id) && !retiredPosition(o))reject();
  }
  return result;
}
export const agendaReceipt=(a:Agenda)=>({start:a.start,version:a.version,hash:workflowHash(a),count:a.orders.length,releaseAllowed:false});
