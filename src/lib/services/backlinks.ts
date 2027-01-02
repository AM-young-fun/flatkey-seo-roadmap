import "server-only";
import { auditBacklinks } from "../backlink-audit";
import { outreachStats } from "../outreach-stats";
import { backlinkPerformance, backlinkRanges, backlinkSessionKind, backlinkSiteKind } from "../backlink-performance";
import { verifiedBacklinkRows } from "./backlink-evidence";
import { parseSiteReview, siteReviewKind } from "./cold-site-receipts";
import { lockColdLibrary, readColdLibrary } from "./cold-library";
import { coldCheck } from "./backlink-cold";
import { readColdValuation } from "./cold-valuation";
import { coldInventoryKind, type Evidence } from "../backlink-performance";
import { TRAFFIC_SUMMARY_KIND, trafficSummaryPeriodKind } from "../seo-traffic-summary";
import {flowInput,flowSnapshot,recordFlow} from "../backlink-events";
import {backlinkFlow,currentPrice} from "../backlink-flow";
import { checkDestination } from "../../../scripts/lib/backlink-destination.cjs";
import { randomUUID } from "node:crypto";
import { currentReply, countOpportunities, opportunityWeek } from "../backlink-receipts";
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { BacklinkError, changeBacklinkBook, collectionInput, readBacklinkBook, retain, supplement, supplementBook } from "@/lib/backlinks";
import { exactAdmissionTarget, bindComparisons, bindGoogleSnapshots, classifyBacklink, competitorIssue, inFocus, inCoverage, paidPriority, sourcePriority, landingIssue, targetCategory, retainRanks, captureRanks, backlinkPage, type BacklinkScopeData } from "@/lib/backlink-scope";
import { loadBacklinkTargets } from "./backlink-targets";
import { dueForVisit, publisher } from "@/lib/backlink-types";
import { seoToday } from "@/lib/seo-date-range";
import type { BacklinkBook, BacklinkResponse } from "@/lib/backlink-types";
import { prisma } from "@/lib/prisma";
import { workflowWeek } from "@/lib/seo-workflow";
import { WorkflowError } from "@/lib/seo-workflow-state";
import {evaluateIntake} from "../backlink-intake";

// One version protects the whole budget, including changes to different publishers.
// This private kind stays outside WORKFLOW_SCHEMAS and the task/approval queues.
const kind = "backlink_book";
const siteDomain = "flatkey.ai";
const key = `${kind}:${siteDomain}`;
const mutation = z.strictObject({ version: z.int().min(0).max(2_147_483_646), change: z.unknown() });
type Snapshot = Pick<BacklinkResponse, "version" | "book">;
type Tasks = BacklinkResponse["tasks"];

function conflict(): never {
  throw new WorkflowError("backlinks_conflict", "外链台账已更新，请刷新后再保存。", 409);
}

function previewDirectory() {
  const path = process.env.SEO_BACKLINKS_PREVIEW_DIR ?? join(process.cwd(), ".local", "seo-backlinks");
  if (process.env.NODE_ENV !== "development" || !process.env.SEO_PREVIEW_UPSTREAM_TOKEN || !isAbsolute(path)) {
    throw new WorkflowError("invalid_preview", "仅允许本机开发预览使用独立目录。", 503);
  }
  return path;
}

async function readSnapshot(directory: string | null): Promise<Snapshot> {
  try {
    if (directory) {
      const raw = await readFile(join(directory, "book.json"), "utf8").catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (raw === null) return { version: 0, book: readBacklinkBook(null) };
      const row = JSON.parse(raw);
      if (!row.book) throw new Error("Missing preview book");
      return { version: z.int().positive().parse(row.version), book: readBacklinkBook(row.book) };
    }
    const row = await prisma.seoWorkflowRecord.findUnique({
      where: { key }, select: { version: true, payload: true },
    });
    if (!row) return { version: 0, book: readBacklinkBook(null) };
    if (!row.payload) throw new Error("Missing saved book");
    return { version: row.version, book: readBacklinkBook(row.payload) };
  } catch {
    throw new WorkflowError("backlinks_unavailable", "外链台账读取失败，请稍后重试。", 503);
  }
}

/** Only manually confirmed Spanish bindings can appear in the keyword targets view. */
export async function readSpanishKeywordBindings(localPreview: boolean) {
  const { book } = await readSnapshot(localPreview ? previewDirectory() : null);
  return (book.spanishCore ?? []).filter(row => row.core && row.market === "ES" && row.language === "es")
    .map(({ keyword, url }) => ({ keyword, url }));
}

function attachBook(scope:BacklinkScopeData,book:BacklinkBook,compact=false) {
  const combined=retainRanks(scope,book.trackedRanks);
  for (const t of combined.targets) {
    const check=book.landingChecks?.[t.url];
    if (check) t.landing=check;
  }
  bindGoogleSnapshots(combined, book.googleSnapshots);
  // The current UI joins the single copy of each comparison from book on read.
  return compact ? combined : bindComparisons(combined,book.comparisons);
}

async function applyChange(previous: Snapshot, input: z.infer<typeof mutation>,
  source: "workspace" | "preview" | "collection"): Promise<Snapshot> {
  if (previous.version !== input.version) conflict();
  const localPreview = source === "preview";
  if (source === "collection") {
    const free = supplement.safeParse(input.change);
    if (free.success) {
      const now = new Date();
      const scope = await loadBacklinkTargets(false, now, previous.book.spanishCore);
      const book = supplementBook(previous.book, scope, free.data, now);
      return book === previous.book ? previous : { version: previous.version + 1, book };
    }
  }
  const book=changeBacklinkBook(previous.book,input.change);
  const sync=retain.safeParse(input.change);
  if(sync.success) {
    const scope=await loadBacklinkTargets(localPreview,new Date(),book.spanishCore);
    if(!scope.period || scope.period!==sync.data.period) throw new BacklinkError("请先刷新排名期次。");
    const {landingOnly,checks=[]}=sync.data;
    const invalidCheck=()=>new BacklinkError("验收记录须对应当前目标市场的落点和真实检查时间。");
    if(landingOnly&&(source!=="collection"||!checks.length||new Set(checks.map(c=>c.url)).size!==checks.length||
       checks.some(c=>c.inSitemap===undefined||![200,301,302,303,307,308,404,410].includes(c.status)||
          Date.now()-Date.parse(c.checkedAt)>86400000))) throw invalidCheck();
    const trackedRanks=landingOnly ? book.trackedRanks??[] : captureRanks(scope,book.trackedRanks);
    const allowed=new Set(retainRanks(scope,trackedRanks).targets.filter(inCoverage).map(t=>t.url));
    const landingChecks={...book.landingChecks};
    for (const {url,...check} of checks) {
      if (!allowed.has(url) || Date.parse(check.checkedAt)>Date.now()) throw invalidCheck();
      const prior=landingChecks[url];
      // Older collectors cannot clear a sitemap failure without fresh sitemap evidence.
      if(prior?.inSitemap===false&&check.inSitemap===undefined)continue;
      const delta=prior?Date.parse(check.checkedAt)-Date.parse(prior.checkedAt):1;
      if(landingOnly&&(!Number.isFinite(delta)||delta<0||delta===0&&
        (["status","canonical","indexable","language","inSitemap"] as const).some(key=>prior[key]!==check[key])))throw invalidCheck();
      if(delta>0)landingChecks[url]=check;
    }
    if (JSON.stringify(trackedRanks)===JSON.stringify(book.trackedRanks??[]) &&
        JSON.stringify(landingChecks)===JSON.stringify(book.landingChecks??{})) return previous;
    return {version:previous.version+1,book:{...book,...(landingOnly?{}:{trackedRanks}),landingChecks}};
  }
  if (book===previous.book) return previous; // Idempotent comparison replay.
  // Only new decisions use today's scope. Historic records remain readable and
  // real submission receipts or observations must still be recordable after a rank change.
  const old=new Map(previous.book.items.map(i=>[i.id,i]));
  const review=book.items.filter(i=>i.channel==="free" && old.get(i.id)?.stage!==i.stage
    && (i.stage==="pending" || i.stage==="approved"));
  const bindings=book.items.filter(i=>i.stage==="candidate" && old.get(i.id)!==i && (i.competitor || i.relatedKeywords?.length)
    && (!old.has(i.id) || i.history[0]?.label==="更新资料"));
  const vet=book.items.filter(i=>{
    const prior=old.get(i.id);
    return (i.channel!=="free" && prior?.stage!==i.stage && (i.stage==="pending" || i.stage==="approved")) ||
      i.expenses.some(c=>c.state==="reserved" && prior?.expenses.find(v=>v.id===c.id)?.state!=="reserved");
  });
  const offers=book.items.filter(i=>i.expenses.length>(old.get(i.id)?.expenses.length??0));
  if (review.length || vet.length || offers.length || bindings.length || previous.book.comparisons!==book.comparisons) {
    const scope=attachBook(await loadBacklinkTargets(localPreview,new Date(),book.spanishCore),book);
    // Require both the current robots audit and a live check of the exact
    // destination. Recording a past submission, reply or visit is independent.
    const checked=new Set<string>();
    for(const item of [...review,...vet]) {
      const target=exactAdmissionTarget(item,scope);
      if(!target)
        throw new BacklinkError("请核对国家、原词和目标页网址。");
      if(checked.has(target.url))continue;
      if(localPreview || !(await checkDestination(target.url,target.market)).ok)
        throw new BacklinkError("目标页未通过在线核验，暂停送审和新增外联。");
      checked.add(target.url);
    }
    for (const item of [...offers,...vet]) {
      const reason=competitorIssue(item,classifyBacklink(item,scope).target);
      if(reason) throw new BacklinkError(reason);
      if(!offers.includes(item) && !sourcePriority(item,scope))
        throw new BacklinkError("请先核实原词、市场和正式落点。GPU、历史待核排名及异常页面仅可备料。");
    }
    if (previous.book.comparisons!==book.comparisons) {
      const permitted=new Set(scope.targets.filter(inCoverage).flatMap(t=>t.serp?.pages.map(p=>p.comparison)??[]));
      for (const [key,data] of Object.entries(book.comparisons??{}))
        if (data!==previous.book.comparisons?.[key] && !permitted.has(data))
          throw new BacklinkError("来源抽样须对应英西语原词同一期次的完整自然前十。");
    }
    for(const item of bindings){
      const match=classifyBacklink(item,scope);
      if(!match.target || item.market!==match.target.market || !inFocus(match.target)
        || match.targets.length!==1+(item.relatedKeywords?.length??0) || competitorIssue(item,match.target))
        throw new BacklinkError("请核对同页关联词、市场和已验证的竞品来源。");
    }
    for (const item of review) {
      const match=classifyBacklink(item,scope);
      if (!match.eligible || !match.target) throw new BacklinkError(item.name+" · "+match.reason);
      const t=match.target;
      const rank=t.position?" · "+t.period+" 第 "+t.position+" 位 · "+t.evidenceId:"";
      item.history[0].note+=" · "+t.market+" "+match.targets.map(v=>v.keyword).join(" / ")+" · "+t.url+rank;
    }
  }
  return {version:previous.version+1,book};
}

async function savePreview(directory: string, input: z.infer<typeof mutation>) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lock = join(directory, ".lock");
  const temporary = join(directory, randomUUID());
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") conflict();
    throw error;
  }
  try {
    const next = await applyChange(await readSnapshot(directory), input, "preview");
    await writeFile(temporary, JSON.stringify(next), { flag: "wx", mode: 0o600 });
    await rename(temporary, join(directory, "book.json"));
    return next;
  } finally {
    await unlink(temporary).catch(() => undefined);
    await rmdir(lock);
  }
}

async function saveDatabase(input: z.infer<typeof mutation>, source: "workspace" | "collection" = "workspace") {
  const previous = await readSnapshot(null);
  const next = await applyChange(previous, input, source);
  if (next.version===input.version) return next;
  const prior = new Map(previous.book.items.map(item => [item.id, item]));
  const protectedChanges = next.book.items.filter(item => {
    const old = prior.get(item.id);
    if (old === item) return false;
    return old?.stage !== item.stage && ["pending", "approved"].includes(item.stage) ||
      item.flow?.review?.choice === "approve" && old?.flow?.review?.proof !== item.flow.review.proof ||
      item.expenses.some(cost => (cost.state === "reserved" || cost.state === "paid") &&
        old?.expenses.find(q => q.id === cost.id)?.state !== cost.state);
  });
  if (!protectedChanges.length) return persist(next, input.version);
  // Keep network preflight outside the lock. Recheck the actual shared records
  // at commit, with the existing ledger CAS protecting the approved version.
  return prisma.$transaction(async tx => {
    await lockColdLibrary(tx);
    const check = await coldCheck(tx);
    for (const item of protectedChanges) {
      const hold = check(item);
      if (hold === "unavailable") throw new BacklinkError("来源、目标或回复凭证未通过核验，请修正后重试。", 503);
      if (hold === "uncertain") throw new BacklinkError("先核对原记录，不重复发送", 409);
      if (hold === "fee") throw new BacklinkError("存在报价或费用 · 核对原报价和费用凭证", 409);
      if (hold && ["pending", "approved"].includes(item.stage))
        throw new BacklinkError("同一投稿表单或编辑邮箱已有在途或已提交记录，请核对原单。", 409);
    }
    return persist(next, input.version, tx);
  });
}
async function persist(next:Snapshot,previousVersion:number,db:Prisma.TransactionClient=prisma) {
  const data = { version: next.version, weekStart: workflowWeek(), payload: next.book as Prisma.InputJsonValue };
  // Concurrent first writes must also conflict rather than overwrite each other.
  const result = previousVersion === 0
    ? await db.seoWorkflowRecord.createMany({
      data: { key, kind, recordId: siteDomain, siteDomain, status: "active", ...data },
      skipDuplicates: true,
    })
    : await db.seoWorkflowRecord.updateMany({ where: { key, version: previousVersion }, data });
  if (result.count !== 1) conflict();
  return next;
}

async function readTasks(book: BacklinkBook): Promise<Tasks> {
  const ids = [...new Set(book.items.flatMap(item => item.taskId ? [item.taskId] : []))];
  if (!ids.length) return {};
  const rows = await prisma.seoWorkflowRecord.findMany({
    where: { kind: "task", siteDomain, recordId: { in: ids } },
    select: { recordId: true, status: true, payload: true },
  });
  const tasks: Tasks = {};
  for (const { recordId, status, payload } of rows) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.deletedAt || typeof payload.title !== "string") continue;
    tasks[recordId] = { title: payload.title, status };
  }
  return tasks;
}

// Compute from this exact full ledger revision, before any week or queue
// filters. An unreadable historic entry must not turn a saved edit into a
// failed write or produce an apparently empty cohort.
function outreachSummary(book: BacklinkBook, now: Date) {
  try { return outreachStats(book, now); }
  catch { return null; }
}

async function performanceEvidence(now: Date, preview: boolean): Promise<Evidence[]> {
  const ranges = backlinkRanges(now);
  const kinds = ranges.map(r => trafficSummaryPeriodKind(r.current));
  if (preview) return [];
  const [rows, inventory, valuation, review] = await Promise.all([prisma.seoAnalyticsDay.findMany({
    where: { OR: [
      { kind: { in: [TRAFFIC_SUMMARY_KIND, backlinkSessionKind, ...kinds] },
        date: { gte: ranges[2].prior.start, lte: ranges[0].current.end } },
      { kind: backlinkSiteKind, complete: true },
    ] },
    select: { kind: true, date: true, complete: true, payload: true },
  }), readColdLibrary(), readColdValuation(), prisma.seoReportVersion.findFirst({
    where: { siteDomain, kind: siteReviewKind }, orderBy: { periodEnd: "desc" }, select: { id: true, payload: true },
  })]);
  const evidence: Evidence[] = await verifiedBacklinkRows(rows);
  const known = new Set(valuation?.placements.map(p => p.listingUrl));
  const listings = inventory?.report.sites.find(s => s.site === "flatkey.ai")?.rows.filter(r =>
    !r.listingUrl || !known.has(r.listingUrl)) ?? [];
  const placements = review ? parseSiteReview(siteDomain, review, now).rows.flatMap(row => {
    if (row.status !== "live" || !row.listing || !row.placementProof) return [];
    const targets = row.target && row.targetProof ? [new URL(row.target).pathname] : [];
    return [{ listingUrl: row.listing, targets }];
  }) : [];
  if (listings.length || valuation || placements.length) evidence.push({ kind: coldInventoryKind, complete: true,
    date: valuation?.cutoff ?? ranges[0].current.end, payload: { rows: [...listings, ...valuation?.placements ?? [], ...placements] } });
  return evidence;
}

export async function backlinkWorkspace(localPreview: boolean, input?: unknown, compact=false):
  Promise<BacklinkResponse & { outreach?: ReturnType<typeof outreachSummary> }> {
  const directory = localPreview ? previewDirectory() : null;
  if (!directory && !process.env.DATABASE_URL) {
    throw new WorkflowError("backlinks_unavailable", "外链台账尚未接通数据库。", 503);
  }
  const change = input === undefined ? null : mutation.parse(input);
  const snapshot = !change ? await readSnapshot(directory)
    : directory ? await savePreview(directory, change) : await saveDatabase(change);
  // A failed auxiliary status lookup cannot turn a committed write into a failure.
  const now = new Date();
  const [tasks,scope,evidence] = await Promise.all([
    directory ? {} : readTasks(snapshot.book).catch(() => ({})),
    loadBacklinkTargets(localPreview,new Date(),snapshot.book.spanishCore).catch(()=>({targets:[],warning:"选词依据暂不可用。"})),
    compact ? performanceEvidence(now, !!directory).catch(() => null) : undefined,
  ]);
  const bound = attachBook(scope, snapshot.book, compact);
  let performanceReview = null;
  if (evidence) {
    try { performanceReview = backlinkPerformance(snapshot.book, now, evidence, bound); }
    catch { performanceReview = null; }
  }
  return { ...snapshot, scope:bound, tasks, storage: directory ? "local" : "database",
    ...(compact ? { outreach: outreachSummary(snapshot.book, now), performance: performanceReview } : {}) };
}

// Never expose contacts, budgets, review notes, tasks or other private workspace fields.
export async function backlinkCollection(input?: unknown, view:string|null=null) {
  if (!process.env.DATABASE_URL || process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV === "preview")
    throw new WorkflowError("backlinks_forbidden", "仅正式环境支持采集。", 403);
  if (view === "audit") {
    if (input !== undefined) throw new WorkflowError("invalid_view", "执行记录字段无效", 405);
    const { version, book } = await readSnapshot(null);
    return auditBacklinks(book, version, new Date());
  }
  if(view==="intake"){
    const {book,version}=await readSnapshot(null),now=new Date();
    const scope=attachBook(await loadBacklinkTargets(false,now,book.spanishCore),book);
    const {result,book:next}=evaluateIntake(book,scope,version,input??{day:seoToday(now),version,sources:[]},now);
    if(next!==book)await persist({book:next,version:version+1},version);
    return result;
  }
  if(view==="flow"){
    const {version,book}=await readSnapshot(null);
    if(input===undefined)return flowSnapshot(book,version,new Date(),await coldCheck());
    const op=flowInput.parse(input);
    if(op.version!==version)conflict();
    const scope=op.event.action==="reserve"?attachBook(await loadBacklinkTargets(false,new Date(),book.spanishCore),book):undefined;
    const save = async (db: Prisma.TransactionClient) => {
      const check = await coldCheck(db);
      const next = recordFlow(book, version, op, new Date(), scope, check);
      await persist({ book: next, version: version + 1 }, version, db);
    };
    if (op.event.action === "reserve") await prisma.$transaction(async tx => {
      await lockColdLibrary(tx);
      await save(tx);
    });
    else await save(prisma);
    return {version:version+1,proof:op.event.proof};
  }
  if(view==="replies" && input===undefined) {
    const {version,book}=await readSnapshot(null),now=new Date();
    // Only expose matching keys for already logged replies. No message text or private notes.
    return {version,week:opportunityWeek(now),used:countOpportunities(book,now),limit:2,
      replies:book.items.flatMap(t=>{
        const reply=currentReply(t);
        if(!reply||/[?#@]/.test(t.sourceUrl+t.targetUrl))return [];
        return [{id:t.id,sourceUrl:t.sourceUrl,targetUrl:t.targetUrl,keyword:t.keyword,market:t.market,
          loggedAt:reply.event.at,kind:reply.kind,proof:reply.event.receipt?.proof??null}];
      })};
  }
  if (view==="impact" && input===undefined) {
    const today=seoToday();
    const {book}=await readSnapshot(null);
    // Keep historical placements due for reinspection, including incomplete old proofs.
    // The verified live filter is deliberately stricter than this recovery queue.
    return {today,live:book.items.flatMap(item=>item.stage==="live" && item.publication &&
      ((item.market==="US" && backlinkPage(item.targetUrl)?.lang==="en") ||
        (item.market==="ES" && backlinkPage(item.targetUrl)?.lang==="es") ||
        (item.market==="BR" && backlinkPage(item.targetUrl)?.lang==="pt-BR") ||
        (item.market==="JP" && backlinkPage(item.targetUrl)?.lang==="ja"))
      && item.nextDate && item.nextDate<=today ? [{
        id:item.id,market:item.market,sourceUrl:item.publication.url.split(/[?#]/)[0],
        targetUrl:item.targetUrl.split(/[?#]/)[0],published:item.publication.date,due:item.nextDate,
      }]:[])};
  }
  if (view==="scope" && input===undefined) {
    const {book,version}=await readSnapshot(null);
    const current=attachBook(await loadBacklinkTargets(false,new Date(),book.spanishCore),book);
    const {targets,period,warning}=current;
    const linked=new Set<typeof targets[number]>(), pending=new Set<typeof targets[number]>();
    for (const item of book.items) {
      if (item.stage==="closed") continue;
      const match=classifyBacklink(item,current);
      if(item.market!==match.target?.market) continue;
      for (const t of match.targets) {
        if (backlinkFlow(item,book.landingChecks?.[item.targetUrl]).bucket==="live" && item.publication) linked.add(t);
        else if(match.eligible) pending.add(t);
      }
    }
    // Keep private drafts, GSC metrics, evidence IDs and internal notes in the human workspace.
    return {period,warning,version,landingSchema:1,targets:targets.filter(inCoverage).map(t=>{
      const {keyword,market,language,url,core,token,position,checkedAt,serp,previousRank,landing}=t;
      return {keyword,market,language,url,core,token,position,checkedAt,paidPriority:paidPriority(t),
        categoryKeyword:t.categoryKeyword===true||["gateway","token"].includes(targetCategory(t)),
        brandKeyword:t.brandKeyword===true, preparationOnly:targetCategory(t)==="gpu", live:linked.has(t), freeCandidate:pending.has(t),
        retained:previousRank && {period:previousRank.period,position:previousRank.position,checkedAt:previousRank.checkedAt},
        landingIssue:landingIssue(t),auditAt:landing?.checkedAt,
        landing:landing&&{checkedAt:landing.checkedAt,status:landing.status,canonical:landing.canonical,
          indexable:landing.indexable,language:landing.language,inSitemap:landing.inSitemap},serp:serp && {
        period:serp.period,checkedAt:serp.checkedAt,source:serp.source,queryUrl:serp.queryUrl,pages:serp.pages.map(p=>({
          position:p.position,url:p.url,comparedAt:p.comparison?.checkedAt,
          storedSources:p.comparison?.sources.length,exactSources:p.comparison?.exact,
        })),
      }};
    })};
  }
  const { version, book } = input === undefined
    ? await readSnapshot(null)
    : await saveDatabase(collectionInput.parse(input), "collection");
  const today = seoToday();
  return {
    version, today, publishers: book.items.map(item => publisher(item.sourceUrl)),
    due: book.items.filter(item => dueForVisit(item, today)&&!backlinkFlow(item,book.landingChecks?.[item.targetUrl]).failure).map(item => ({
      id: item.id, sourceUrl: item.sourceUrl.split(/[?#]/)[0], targetUrl: item.targetUrl.split(/[?#]/)[0], submittedAt: item.watch?.submittedAt,
      attempts: item.watch?.checks.filter(check => check.result !== "unknown").length,
    })),
  };
}

// Keep the extra reads off the keyword library and ordinary weekly summaries.
export async function directoryQuotes(book:BacklinkBook, now:Date, preview:boolean) {
  if (!book.items.some(item=>currentPrice(item,now))) return [];
  try {
    const [scope,evidence]=await Promise.all([
      loadBacklinkTargets(preview,now,book.spanishCore),
      performanceEvidence(now,preview),
    ]);
    return backlinkPerformance(book,now,evidence,attachBook(scope,book,true)).quotes;
  } catch {
    // Keep contact and reply history usable if valuation inputs are unavailable.
    return [];
  }
}

// Authenticated read-only weekly projection. Never expose contact details or outreach drafts.
let libraryLedger: Snapshot | undefined;

// A warm library read only needs the ledger version unless a write changed it.
// Compare and fetch in one statement so a concurrent write cannot mix versions.
export async function keywordLibraryBacklinks(localPreview: boolean) {
  if (localPreview) return weeklyBacklinks(true);
  const cached = libraryLedger;
  if (!cached) {
    const snapshot = await readSnapshot(null);
    libraryLedger = snapshot;
    return snapshot.book;
  }
  const [row] = await prisma.$queryRaw<{ version: number; payload: unknown }[]>`
    SELECT version, CASE WHEN version <> ${cached.version} THEN payload END AS payload
    FROM "SeoWorkflowRecord" WHERE key = ${key}
  `;
  if (!row) {
    libraryLedger = undefined;
    return readBacklinkBook(null);
  }
  if (row.version === cached.version) return cached.book;
  if (!row.payload) throw new WorkflowError("backlinks_unavailable", "外链台账读取失败，请稍后重试。", 503);
  const book = readBacklinkBook(row.payload);
  libraryLedger = { version: row.version, book };
  return book;
}

export async function weeklyBacklinks(localPreview:boolean, outreachAt?:Date) {
  const {version,book}=await readSnapshot(localPreview ? previewDirectory() : null);
  return {...book,ledgerVersion:version, ...(outreachAt ? {outreach:outreachSummary(book,outreachAt)} : {})};
}
