import { z } from "zod";
import type { Agenda, Order } from "../../scripts/lib/flatkey-weekly.cjs";
import { CUTOVER } from "../../scripts/lib/flatkey-weekly.cjs";
import type { WorkflowPublication, WorkflowTask } from "./seo-workflow";
import { workflowHash } from "./seo-workflow-state";
import { seoToday } from "./seo-date-range";
import type { BlogReadback } from "./blog-readback";

// One immutable, rejected operation. The original version fence and the
// original JP writer remain owned by their historical operations.
const incident = {
  id: "ed-a97bcbf130ef1b6ea78cf6ca",
  day: "2026-12-30",
  start: "2026-12-25",
  version: 12,
  weekHash: "c85597823782b5decbccc63876bf9e2eb27e6b99d66f2a7d09c3490d96ee5112",
  orderHash: "10caef7d6b9bbdfa480036695d0cd934602fc1bd7ebfd3387b6b901407000c54",
  sourceHash: "3a85f19d76bc3f55e069307c2f0d18d616d49822e0a800819487e11aef148263",
  jpId: "ed-9c2f86a1986c65c67463aae2",
  jpHash: "f02b83930556ad1f0f2918ee150c6ed1b66d43b7189dc2894518b11fdc18db65",
  originalRunId: "01a2c594-d830-78e3-993f-223f6930b256",
  runId: "01a2c594-d830-78e3-993f-223f6930b256-br-8cf6ca",
  operation: "90bdcac3fcf44de2b39937d017aa3b54eda6effdbe1f1db0ef7f20b03edbf18e",
  rejection: "de65b7fdab2311dad456487d8f47dd1b8ab00887ee21709acf203936013123ea",
  terminal: "1f33134dc74ecdf08bc169ff53021c53f28ebb849a5462e8d64598ecb4de9b91",
  reservation: "e1c7553d416f1d29f34946da6fd04f4ab99095b97accfd6fb015aea2833e7bfa",
  binding: "e3465b999f09916ca201f33da0dddc431788cfb8a4f68f198dee811cae9d09d5",
  preflight: "956ca214f575a27d437266dc69feb8c3d7c0fad1cbf358a2e8cf37f9f479aac0",
  previousReviewer: "codex-br-1415-9015c0fc-a622-4fad-bfbf-a61b937301b0",
  page: "https://flatkey.ai/pt/blog/porta-ollama-localhost",
  keyword: "porta ollama",
  evidence: "46a795cea0794fbd2cc2dc2fc2f6a320f045883de803b6823ed213a3145b51de",
  review: "f07d5288ef4ec7139cc440407f741307c2f9ffe989428751ecd47f3437547052",
  reviewer: "01a2c684-38ea-7411-8f16-507e58213951",
};
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stamp = z.iso.datetime({offset:true});
const turn = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const checks = {
  localIntentVerified:z.literal(true), uniqueIntent:z.literal(true),
  factsVerified:z.literal(true), targetVerified:z.literal(true),
};
const original = z.strictObject({
  operation:z.literal(incident.operation), rejection:z.literal(incident.rejection),
  terminal:z.literal(incident.terminal), reservation:z.literal(incident.reservation),
  binding:z.literal(incident.binding), preflight:z.literal(incident.preflight),
  originalRunId:z.literal(incident.originalRunId), outcome:z.literal("rejected-no-transition"),
  retryAllowed:z.literal(false), slotReopenAllowed:z.literal(false),
});
const evidence = z.strictObject({
  sha256:z.literal(incident.evidence), checkedAt:z.literal("2026-12-30T10:27:50.589Z"),
  agendaSha256:z.literal("2a44eac3eea8b57c80bbc2b1760dd25f7c46a8e89ae48dff50682af23cfd5436"),
  calendarSha256:z.literal("1a1aca0cb6e4e26355909ea503e7817e9210b32b28fda1d637af16a4f1903400"),
  ledgerSha256:z.literal("663c1d2abb306515a0d7e0fa54a17a3d5aa6aa2edfb7bf697938992909a7a7f3"),
  duplicateCheckHash:z.literal("ca1a235eeb869f2aae6fed428b166a0bb0723dfbb68252db16fbc2fc04c89ef8"), ...checks,
});
const review = z.strictObject({
  sha256:z.literal(incident.review), evidenceHash:z.literal(incident.evidence),
  checkedAt:z.literal("2026-12-30T10:36:40.704Z"), runId:z.literal(incident.reviewer),
  writerRunId:z.literal(incident.runId), independent:z.literal(true),
  verdict:z.literal("pass"), blockers:z.tuple([]), ...checks,
});
const cms = z.strictObject({
  sha256:digest, checkedAt:stamp, page:z.literal(incident.page), slug:z.literal("porta-ollama-localhost"),
  status:z.literal(200), total:z.literal(0), returned:z.literal(0), exact:z.tuple([]),
});
const scopeDelta = z.strictObject({
  previousVersion:z.literal(10), previousWeekHash:z.literal("c000af92dffb1f17a0a3dce5ffab649a6d1da3a34e9f95192c7cf9b4dcfe812a"),
  reviewOperation:z.literal("d0d7184a9cf3d7bf4f0e85ee74bca465379a0bda0e9dd8128d36243cab59a489"),
  reviewedWeekHash:z.literal("5cb5882cd4ec4cd9fc804cb5a85cee61ec27a7330afe54d2909e0dd0705a6f28"),
  holdOperation:z.literal("733df787fce03e9aa36e74a0398a431c9fb8e24a564194c669fe888361689dcd"),
  ledgerSha256:z.literal("d4a7751d0a7222d3034ec16bc9753d567a25002958e5ed40beaf3c607f33eacf"),
  agendaSha256:z.literal("4b235479a380ea52aaff530355e010c5cfdf72ce0261cd5cd005af2675a609f0"),
  calendarSha256:z.literal("ee5c5b05609e34a1a9f4cd9ea32db78496e4aceeba70027518f57776ca840fbe"),
  duplicateCheckHash:z.literal("055edfc74ec29a62914778e01b3010e4379125a2cc4387b26510b66ca0f534f3"),
  checkedAt:z.literal("2026-12-30T11:13:33.463Z"),
  statusSha256:z.literal("bf6bfb1582d3e6e028a597deec58955154874d709fbc8d2f21332fe6481410af"),
  sourceSha256:z.literal("74de543873f6fb3ce5cbd39d022134d0ea108b653caff4d20a5fcc59b93f0162"),
});
const scope = z.strictObject({
  action:z.literal("recoverBrWriter"), requestId:z.literal("manual-br-"+incident.operation),
  start:z.literal(incident.start), version:z.literal(incident.version), agendaHash:z.literal(incident.weekHash),
  planId:z.literal("next-week-plan-20261228"), planVersion:z.literal(43),
  id:z.literal(incident.id), sourceHash:z.literal(incident.sourceHash), runId:z.literal(incident.runId),
  original, evidence, review, cms, delta:scopeDelta, releaseAllowed:z.literal(false),
});
export const brRecoveryInput = scope.extend({
  authorization:z.strictObject({sha256:digest, scopeHash:digest, checkedAt:stamp,
    owner:z.literal("01a2b019-935a-76c1-aa93-b8ebb7166dce"), userThread:turn, userTurn:turn,
    approved:z.literal(true), releaseAllowed:z.literal(false), retryAllowed:z.literal(false),
    slotReopenAllowed:z.literal(false)}).optional(),
  expectedDigest:digest.optional(),
});
export type BrRecovery = z.infer<typeof brRecoveryInput>;

export function brRecoveryDigest(op:BrRecovery) {
  const {authorization:_authorization, expectedDigest:_expectedDigest, ...confirmed} = op;
  return workflowHash(confirmed);
}

// The collector authenticates through the existing MCP. The local adapter
// checks the separate user authorization against the exact preview scope.
export function authorizedBrRecovery(op:BrRecovery, preview:boolean) {
  const {authorization, expectedDigest} = op;
  if (preview) return authorization === undefined && expectedDigest === undefined;
  if (!authorization || expectedDigest !== brRecoveryDigest(op) ||
      authorization.scopeHash !== expectedDigest) return false;
  const {sha256, ...approved} = authorization;
  return sha256 === workflowHash({schema:"br-manual-authorization-v1",action:op.action,
    id:op.id,writerRunId:op.runId,...approved});
}

// Bind both successful JP writes to their original persisted events. The
// rejected BR operation is never a predecessor that may be resubmitted.
export function verifiedBrHistory(op:BrRecovery, events:{version:number;requestHash:string;payload:unknown}[]) {
  const steps = [
    {version:11, action:"review", operation:op.delta.reviewOperation, week:op.delta.reviewedWeekHash},
    {version:12, action:"hold", operation:op.delta.holdOperation, week:op.agendaHash},
  ];
  return events.length === steps.length && steps.every(step => {
    const event = events.find(e => e.version === step.version);
    const payload = event?.payload as {input?:{action?:string;id?:string;runId?:string};saved?:Agenda}|undefined;
    return !!payload?.input && payload.input.action === step.action && payload.input.id === incident.jpId &&
      payload.input.runId === incident.originalRunId && event?.requestHash === step.operation &&
      workflowHash(payload.input) === step.operation && workflowHash(payload.saved) === step.week;
  });
}

// The two old drafting rows have independently verified production
// readbacks. These exact historical identities alone may use those proofs.
const delivered = new Set([
  "3e177b322329261b311cee1fa1033d3f85a297b4db59c150cb540b55070688f0",
  "49d20a8837883c9801fbeb1275ee1a268d454e5d831f832f2afde05a514787b0",
]);
type Work = {tasks:WorkflowTask[]; publications:WorkflowPublication[]; blogReadback?:BlogReadback;
  inactiveLegacyIds?:ReadonlySet<string>};
export function legacyWriterTask(task:WorkflowTask) {
  return task.siteDomain==="flatkey.ai" && !task.deletedAt &&
    (task.kind==="blog" || task.kind==="optimization" && task.pageType==="blog") &&
    ["drafting","review_pending","approved"].includes(task.status) &&
    !task.draftStartedAt && Number.isFinite(Date.parse(task.dueAt)) && seoToday(new Date(task.dueAt))<CUTOVER;
}
function complete(order:Order, work:Work) {
  if (delivered.has(workflowHash(order))) return true;
  const rows = work.blogReadback?.rows.filter(r => r.orderId === order.id);
  const exact = rows?.length === 1 ? rows[0] : undefined;
  if (exact && exact.published && exact.url === order.pageUrl && exact.sourceHash === order.sourceHash &&
    exact.kind === (order.lane === "refresh" ? "refresh" : "new") &&
    exact.locale.split("-")[1] === order.country &&
    exact.locale.split("-")[0] === order.queryLanguage?.split("-")[0] &&
    exact.query === order.keyword && exact.planned === order.date &&
    order.draftHash && exact.contentHash === order.draftHash) return true;
  return Boolean(order.draftHash && work.publications.some(r =>
    r.siteDomain === "flatkey.ai" && r.taskId === (order.taskId ?? order.id) &&
    r.pageUrl === order.pageUrl && ["published","verified"].includes(r.status) &&
    [order.draftHash,"sha256:"+order.draftHash].includes(r.contentVersion)));
}

function capacity(orders:Order[], work:Work) {
  const active = new Set(orders.filter(o => o.lane !== "tool" &&
    ["drafting","review","held"].includes(o.state) && !complete(o,work)).map(o => o.id));
  const linked = new Map(orders.filter(o => o.taskId).map(o => [o.taskId,o.id]));
  for (const task of work.tasks) {
    if (task.siteDomain === "flatkey.ai" && !task.deletedAt &&
      (task.kind === "blog" || task.kind === "optimization" && task.pageType === "blog") &&
      ["drafting","review_pending","approved"].includes(task.status)) {
      // A status from before the editorial calendar is not a live worker.
      // Keep the row for duplicate checks and require a transactional lease check.
      if (legacyWriterTask(task) && work.inactiveLegacyIds?.has(task.id) &&
          !linked.has(task.id) && !orders.some(o=>o.id===task.id || o.priorRefresh?.taskId===task.id)) continue;
      active.add(linked.get(task.id) ?? task.id);
    }
  }
  return active.size < 5;
}

export function brWriterIntake(op:BrRecovery, existing:Agenda[], work:Work, now:Date) {
  const orders = existing.flatMap(week => [...week.orders,...(week.researchPool ?? [])]);
  const week = existing.find(a => a.start === incident.start);
  const row = week?.orders.find(o => o.id === incident.id);
  const jp = week?.orders.find(o => o.id === incident.jpId);
  if (!row?.flexApproval || !jp || workflowHash(week) !== incident.weekHash ||
    workflowHash(row) !== incident.orderHash || workflowHash(jp) !== incident.jpHash ||
    orders.filter(o => o.id === incident.id).length !== 1 ||
    orders.filter(o => o.runId === incident.originalRunId).length !== 1 ||
    work.publications.some(p => p.taskId === row.id || p.pageUrl === row.pageUrl) ||
    work.blogReadback?.rows.some(r => r.orderId === row.id || r.url === row.pageUrl) ||
    work.tasks.some(t => t.id === row.id || t.pageUrl === row.pageUrl) ||
    !capacity(orders,work)) return null;
  const {authorization,evidence,review,cms} = op;
  if (review.evidenceHash !== evidence.sha256 ||
    new Set([op.sourceHash, evidence.sha256, review.sha256, cms.sha256,
      row.flexApproval.reviewHash, row.flexApproval.evidenceHash, op.original.rejection,
      ...(authorization ? [authorization.sha256] : [])]).size !== (authorization ? 8 : 7)) return null;
  const times = [evidence.checkedAt, review.checkedAt, op.delta.checkedAt, cms.checkedAt,
    ...(authorization ? [authorization.checkedAt] : [])];
  if (seoToday(now) !== incident.day || times.some(t => seoToday(new Date(t)) !== seoToday(now) || Date.parse(t) > +now ||
      Date.parse(t) < Date.parse("2026-12-30T06:31:51.271Z")) ||
      Date.parse(review.checkedAt) < Date.parse(evidence.checkedAt) ||
      Date.parse(op.delta.checkedAt) < Date.parse(review.checkedAt) ||
      Date.parse(cms.checkedAt) < Date.parse(op.delta.checkedAt) ||
      (authorization && Date.parse(authorization.checkedAt) < Math.max(Date.parse(review.checkedAt),Date.parse(cms.checkedAt)))) return null;
  const normalized = (s:string) => s.normalize("NFKC").toLowerCase();
  const reserved = new Set([incident.previousReviewer, authorization?.owner,
    ...orders.flatMap(o => [o.runId,o.reviewRun,o.flexApproval?.reviewer,o.japanApproval?.reviewer,
      o.glossaryApproval?.reviewer])].filter((s):s is string => Boolean(s)).map(normalized));
  if (reserved.has(normalized(op.runId)) || reserved.has(normalized(review.runId)) ||
    normalized(review.runId) === normalized(op.runId) ||
    orders.some(o => o.evidenceHash === evidence.sha256 || o.reviewHash === review.sha256)) return null;
  return {country:row.country, raw:incident.keyword, language:"pt", target:incident.page,
    source:"Google", observed:row.flexApproval.observedAt, intent:row.flexApproval.intent,
    sourceReceipt:row.flexApproval.marketHash, duplicateCheckHash:op.delta.duplicateCheckHash,
    pending:0, redirected:false, cmsMatches:0, inSitemap:false} as const;
}
