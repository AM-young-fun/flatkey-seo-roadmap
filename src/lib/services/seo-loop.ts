import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { seoLoopStoredSchema, seoLoopRankingsSchema, type SeoLoopCommand, type SeoLoopEntry, type SeoLoopReport } from "@/lib/seo-loop";
import { seoToday, shiftDay } from "@/lib/seo-date-range";
import { workScopes, prepareLoopWork } from "@/lib/seo-loop-work";
import { workflowWeek, type WorkflowTask } from "@/lib/seo-workflow";
import { WorkflowError, workflowHash } from "@/lib/seo-workflow-state";
import { retainTaskIntake } from "./content-work-intake";

const kind = "seo_loop";
const rankKind = "seo_loop_rankings";
const siteDomain = "flatkey.ai";
const stored = z.object({
  recordId: z.string(), version: z.number().int().positive(), status: z.enum(["read", "unread"]),
  payload: seoLoopStoredSchema,
}).refine(row => row.recordId === row.payload.report.id);
type Row = z.infer<typeof stored>;
const idOf = (command: SeoLoopCommand) => command.action === "publish" ? command.report.id : command.id;

function conflict(): never {
  throw new WorkflowError("version_conflict", "报告已更新，请刷新后重试");
}

function invalidData(): never {
  throw new WorkflowError("invalid_saved_report", "复盘记录不完整，请核对原始记录", 503);
}

function decode(value: unknown) {
  const result = stored.safeParse(value);
  return result.success ? result.data : invalidData();
}

function apply(previous: Row | undefined, command: SeoLoopCommand): Row {
  if (command.action === "publish") {
    // Check before even the identical-content fast path. A reader may have
    // recorded a decision between preview and confirmation.
    const expected = command.expectedVersion ?? command.expectedReportVersion;
    if (expected !== undefined && expected !== (previous?.version ?? 0)) conflict();
    if (command.expectedVersion !== undefined &&
        (previous?.payload.rankingsHash || previous?.payload.taskLinks)) conflict();
    // A partial daily report must never clear an existing ranking snapshot.
    if (command.expectedReportVersion !== undefined && previous?.payload.rankingsHash &&
        !command.report.rankings?.length) conflict();
    // A collector may refresh other suggestions. Moving a reviewed action to
    // another shard or changing its evidence would silently lose the decision.
    if (expected !== undefined && previous) {
      const actions = new Map(command.report.actions.map(item => [item.id, item]));
      for (const old of previous.payload.report.actions) {
        if (!Object.hasOwn(previous.payload.decisions, old.id)) continue;
        const next = actions.get(old.id);
        if (!next || workflowHash(next) !== workflowHash(old)) conflict();
      }
    }
    const { rankings, ...report } = command.report;
    const rankingsHash = rankings?.length ? workflowHash(rankings) : undefined;
    if (previous && previous.payload.rankingsHash === rankingsHash
      && workflowHash(previous.payload.report) === workflowHash(report)) return previous;
    return { recordId: report.id, status: "unread", version: (previous?.version ?? 0) + 1,
      payload: { report, decisions: {}, ...(rankingsHash && { rankingsHash }), publishedAt: new Date().toISOString() } };
  }
  if (!previous) throw new WorkflowError("report_not_found", "未找到对应复盘", 404);
  if (previous.version !== command.version) conflict();
  const version = previous.version + 1;
  if (command.action === "read") {
    const status = command.read ? "read" : "unread";
    return previous.status === status ? previous : { ...previous, version, status };
  }
  const { actionId, decision, note } = command;
  if (!previous.payload.report.actions.some(item => item.id === actionId)) {
    throw new WorkflowError("suggestion_not_found", "未找到对应建议", 404);
  }
  const { decisions } = previous.payload;
  const saved = decisions[actionId] ?? { decision: "pending", note: "" };
  if (saved.decision === decision && saved.note === note) return previous;
  return { ...previous, version, payload: { ...previous.payload, decisions: { ...decisions, [actionId]: { decision, note } } } };
}

const compareIssues = (a: Row, b: Row) => b.payload.report.day.localeCompare(a.payload.report.day)
  || b.payload.publishedAt.localeCompare(a.payload.publishedAt) || b.recordId.localeCompare(a.recordId);

function period(day = seoToday()) {
  const key = (date: string) => "seo-loop-" + date.replaceAll("-", "");
  return { gte: key(shiftDay(day, -119)), lt: key(shiftDay(day, 1)) };
}

// Resolve from newest to oldest, independently for each suggestion. An explicit
// reset blocks an older note; completion is bound to the exact original evidence.
function carryDecisions(next: Row, previous: Row | undefined, history: Row[]) {
  const pending = new Map(next.payload.report.actions.map(item => [item.id, item]));
  const { gte, lt } = period(next.payload.report.day);
  const prior = history.filter(row => row.recordId !== next.recordId && row.recordId >= gte && row.recordId < lt).sort(compareIssues);
  if (previous) prior.unshift(previous);
  for (const row of prior) {
    for (const old of row.payload.report.actions) {
      const current = pending.get(old.id);
      if (!current || old.url !== current.url || old.kind !== current.kind || old.taskId !== current.taskId) continue;
      const saved = row.payload.decisions[old.id];
      if (!saved && row !== previous) continue;
      pending.delete(old.id);
      if (!saved || (saved.decision === "pending" && row !== previous)) continue;
      if (saved.decision === "done" && workflowHash(old) !== workflowHash(current)) continue;
      next.payload.decisions[old.id] = saved;
    }
    if (pending.size === 0) break;
  }
}

async function verifyTaskLinks(report: SeoLoopReport) {
  const ids = new Set(report.actions.flatMap(item => item.taskId ? [item.taskId] : []));
  if (!ids.size) return;
  const tasks = await prisma.seoWorkflowRecord.findMany({
    where: { kind: "task", siteDomain, recordId: { in: [...ids] } }, select: { recordId: true, payload: true },
  });
  for (const { recordId, payload } of tasks) {
    if (payload && typeof payload === "object" && !Array.isArray(payload) && !payload.deletedAt && typeof payload.title === "string") {
      ids.delete(recordId);
    }
  }
  if (ids.size) throw new WorkflowError("task_not_found", "关联任务不存在或已删除，请核对 Flatkey 原任务 ID", 400);
}

// Locks and task events are shared with the ordinary workflow writer. The
// report, task list, and action links must never commit independently.
async function mirrorWork(tx: Prisma.TransactionClient, next: Row, previous?: Row, decisionId?: string) {
  const scopes = workScopes(next.payload).filter(s => !decisionId || s.actions.some(a => a.id === decisionId));
  // A correction may remove the last signal for a page. Keep the prior event
  // history but take that review out of the active queue, without claiming QA.
  if (!decisionId && previous?.payload.taskLinks) {
    const keys=new Set(scopes.map(scope=>scope.key));
    for (const scope of workScopes(previous.payload)) {
      if (!keys.has(scope.key)) scopes.push({...scope, actions:[]});
    }
  }
  if (!scopes.length) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-claims-v1'))`;
  const existing = await tx.seoWorkflowRecord.findMany({
    where: { kind: "task", siteDomain, OR: scopes.map(s => ({recordId: {startsWith:s.key}})) },
    select:{payload:true}, orderBy:[{createdAt:"desc"},{recordId:"desc"}],
  });
  const tasks = existing.map(row => row.payload as unknown as WorkflowTask);
  const links:Record<string,string> = decisionId ? {...next.payload.taskLinks} : {};
  const creates:Prisma.SeoWorkflowRecordCreateManyInput[] = [];
  const events:Prisma.SeoWorkflowEventCreateManyInput[] = [];
  const now = new Date();
  for (const scope of scopes) {
    const current=tasks.find(t=>t.id===scope.key || t.id.startsWith(scope.key+"-"));
    const { id, work }=prepareLoopWork(scope,next.payload,current,now,decisionId);
    if (!id) continue;
    for (const item of scope.actions) links[item.id]=id;
    if (!work) continue;
    const {key,kind,record,requestHash,mutation}=work;
    const data={version:record.version, status:record.status, payload:record as unknown as Prisma.InputJsonValue};
    if (record.version===1) creates.push({key,kind,recordId:id,siteDomain,weekStart:record.weekStart,...data});
    else {
      const updated=await tx.seoWorkflowRecord.updateMany({where:{key,kind,siteDomain,version:record.version-1},data});
      if (updated.count!==1) conflict();
    }
    events.push({requestId:mutation.requestId,requestHash,recordKey:key,kind,version:record.version,payload:data.payload});
    await retainTaskIntake(tx,record as WorkflowTask,now);
  }
  if (creates.length) await tx.seoWorkflowRecord.createMany({data:creates});
  if (events.length) await tx.seoWorkflowEvent.createMany({data:events});
  next.payload.taskLinks=links;
}

export async function saveDatabase(command: SeoLoopCommand, transaction?:Prisma.TransactionClient) {
  const db=transaction??prisma;
  const recordId = idOf(command), key = kind + ":" + recordId;
  const row = await db.seoWorkflowRecord.findUnique({
    where: { key, kind, siteDomain }, select: { recordId: true, status: true, version: true, payload: true },
  });
  const previous = row ? decode(row) : undefined;
  let next = apply(previous, command);
  const shouldSync = command.action === "publish"
    ? workScopes(next.payload).length > 0 || !!previous?.payload.taskLinks
    : command.action === "decision" && workScopes(next.payload).some(scope => scope.actions.some(a => a.id === command.actionId));
  // Upgrade old reports when the exact stored evidence is replayed. Preserve
  // read state, notes and the original publication time.
  if (next===previous && shouldSync && command.action==="publish" && !next.payload.taskLinks)
    next={...next,version:next.version+1,payload:{...next.payload}};
  if (next === previous) return { id: recordId, version: next.version, changed: false };
  if (command.action === "publish" && command.report.actions.length) {
    await verifyTaskLinks(command.report);
    const history = await db.seoWorkflowRecord.findMany({
      where: { kind, siteDomain, recordId: period(command.report.day), payload: { path: ["decisions"], not: {} } },
      select: { recordId: true, status: true, version: true, payload: true },
    });
    carryDecisions(next, previous, history.map(decode));
  }
  const weekStart = workflowWeek(new Date(next.payload.report.day + "T12:00:00+08:00"));
  const save = async (tx: Prisma.TransactionClient) => {
    if (shouldSync) await mirrorWork(tx, next, previous, command.action==="decision" ? command.actionId : undefined);
    const data = { status: next.status, version: next.version, payload: next.payload as Prisma.InputJsonValue };
    const result = previous
      ? await tx.seoWorkflowRecord.updateMany({ where: { key, kind, siteDomain, version: previous.version }, data })
      : await tx.seoWorkflowRecord.createMany({ skipDuplicates: true, data: { key, kind, recordId, siteDomain, weekStart, ...data } });
    if (result.count !== 1) conflict();
  };
  const changeRanks=command.action === "publish" && previous?.payload.rankingsHash !== next.payload.rankingsHash;
  if(transaction){
    if(changeRanks)throw Error("unexpected_rank_write");
    await save(transaction);
  }else if (shouldSync || changeRanks) {
    await prisma.$transaction(async tx => {
      await save(tx);
      if (!changeRanks || command.action !== "publish") return;
      const key = rankKind + ":" + recordId;
      if (!next.payload.rankingsHash) {
        await tx.seoWorkflowRecord.deleteMany({ where: { key, kind: rankKind, siteDomain } });
        return;
      }
      const ranks = { version: next.version, payload: command.report.rankings as Prisma.InputJsonValue };
      await tx.seoWorkflowRecord.upsert({
        where: { key }, update: ranks,
        create: { key, kind: rankKind, recordId, siteDomain, weekStart, status: "saved", ...ranks },
      });
    }, { maxWait:10_000, timeout:30_000 });
  } else {
    await save(prisma);
  }
  return { id: recordId, version: next.version, changed: true };
}

function previewFile() {
  if (process.env.NODE_ENV !== "development" || !process.env.SEO_PREVIEW_UPSTREAM_TOKEN) {
    throw new WorkflowError("invalid_preview", "本地预览未启用", 403);
  }
  return path.resolve(process.env.SEO_LOOP_PREVIEW_DIR || ".local/seo-loop", "reports.json");
}

async function previewRows(file: string): Promise<Row[]> {
  try {
    const data: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(data)) invalidData();
    const rows = data.map(decode);
    if (new Set(rows.map(row => row.recordId)).size !== rows.length) invalidData();
    return rows;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    if (error instanceof SyntaxError) invalidData();
    throw error;
  }
}

export async function updateSeoLoop(localPreview: boolean, command: SeoLoopCommand) {
  if (!localPreview) return saveDatabase(command);
  const file = previewFile(), lock = file + ".lock", temp = file + "." + randomUUID();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try { await mkdir(lock); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") conflict();
    throw error;
  }
  try {
    const rows = await previewRows(file);
    const previous = rows.find(row => row.recordId === idOf(command));
    const next = apply(previous, command);
    if (next !== previous) {
      if (command.action === "publish") carryDecisions(next, previous, rows);
      if (command.action === "publish" && next.payload.rankingsHash) {
        await writeFile(temp, JSON.stringify(command.report.rankings), { flag: "wx", mode: 0o600 });
        await rename(temp, path.join(path.dirname(file), next.payload.rankingsHash + ".json"));
      }
      await writeFile(temp, JSON.stringify([...rows.filter(row => row !== previous), next]), { flag: "wx", mode: 0o600 });
      await rename(temp, file);
    }
    return { id: next.recordId, version: next.version, changed: next !== previous };
  } finally {
    await unlink(temp).catch(() => undefined);
    await rmdir(lock);
  }
}

// The issue date and import time are independent of human read/decision updates.
// Only small seo_loop rows are involved here. Ranking arrays use a separate kind.
type View = "count" | "reports" | "rankings" | "archive";
async function recent(view: Exclude<View, "count">, exactId?:string) {
  if (exactId) {
    const row = await prisma.seoWorkflowRecord.findUnique({
      where: { key: kind + ":" + exactId, kind, siteDomain },
      select: { recordId:true, status:true, version:true, payload:true },
    });
    return row ? [decode(row)] : [];
  }
  if (view === "archive") {
    const rows = await prisma.seoWorkflowRecord.findMany({
      where: { kind, siteDomain, recordId: period() }, select: { recordId: true, status: true, version: true, payload: true },
    });
    return rows.map(decode).sort(compareIssues);
  }
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT "recordId", status, version, payload FROM "SeoWorkflowRecord"
    WHERE kind = ${kind} AND "siteDomain" = ${siteDomain}
      AND (NOT ${view === "rankings"} OR payload->>'rankingsHash' IS NOT NULL)
    ORDER BY LEFT("recordId", 17) DESC, payload->>'publishedAt' DESC, "recordId" DESC
    LIMIT ${view === "rankings" ? 1 : 30}
  `;
  return rows.map(decode);
}

async function readRanks(localPreview: boolean, recordId: string, expected: string) {
  const data = localPreview
    ? JSON.parse(await readFile(path.join(path.dirname(previewFile()), expected + ".json"), "utf8"))
    : (await prisma.seoWorkflowRecord.findUnique({
      where: { key: rankKind + ":" + recordId, kind: rankKind, siteDomain }, select: { payload: true },
    }))?.payload;
  const ranks = seoLoopRankingsSchema.safeParse(data);
  if (!ranks.success) invalidData();
  if (workflowHash(ranks.data) !== expected) conflict();
  return ranks.data;
}

export async function listSeoLoop(localPreview: boolean, view: View = "reports", exactId?:string) {
  const preview = localPreview ? (await previewRows(previewFile())).sort(compareIssues) : null;
  const recordId = period();
  const archive = preview?.filter(row => row.recordId >= recordId.gte && row.recordId < recordId.lt);
  const issues = view === "count" ? [] : !preview ? await recent(view, exactId)
    : exactId ? preview.filter(row=>row.recordId === exactId)
    : view === "archive" ? archive ?? [] : view === "rankings" ? preview.filter(row => row.payload.rankingsHash).slice(0, 1)
    : preview.slice(0, 30);
  const visible = archive ?? (!exactId && view === "archive" ? issues : null);
  const unread = visible ? visible.filter(row => row.status === "unread").length
    : await prisma.seoWorkflowRecord.count({ where: { kind, siteDomain, recordId, status: "unread" } });
  if (view === "count") return { unread };
  const reports: SeoLoopEntry[] = [];
  let included = false;
  for (const { version, status, payload: { report, decisions, rankingsHash } } of issues) {
    const entry: SeoLoopEntry = { ...report, version, read: status === "read", decisions };
    if (view !== "archive" && !included && rankingsHash) {
      const ranks = await readRanks(localPreview, report.id, rankingsHash);
      entry.rankings = view === "rankings" ? ranks : ranks.slice(0, 1500);
      included = true;
    }
    reports.push(entry);
  }
  const taskLinks=Object.fromEntries(issues.filter(row=>row.payload.taskLinks).map(row=>[row.recordId,row.payload.taskLinks!]));
  // Only an exact archived read verifies that report's actual ranking
  // rows. The bulk archive stays compact and never borrows a newer snapshot.
  const item = view === "archive" && exactId && issues.length === 1 && issues[0].recordId === exactId
    ? issues[0] : undefined;
  const rankingsProof = item?.payload.rankingsHash ? {
    id: item.recordId, version: item.version, sha256: item.payload.rankingsHash,
    count: (await readRanks(localPreview, item.recordId, item.payload.rankingsHash)).length,
  } : undefined;
  return { unread, reports, ...(Object.keys(taskLinks).length ? {taskLinks} : {}), ...(rankingsProof && {rankingsProof}) };
}

// This authenticated queue contains only pending internal reviews. It is
// independent of plan capacity and the rolling report archive.
export async function listLoopWork(localPreview: boolean) {
  if (localPreview) return {work:[]};
  const rows = await prisma.seoWorkflowRecord.findMany({
    where: { kind: "task", siteDomain, recordId: { startsWith: "seo-improve-" }, status: { in: ["planned", "researching"] } },
    select: {payload:true},
  });
  const work = rows.flatMap(row => {
    const t = row.payload as unknown as WorkflowTask;
    if (!t.loopWork || t.loopWork.withdrawn || t.deletedAt || t.kind !== "review" || t.source !== "automation" || t.siteDomain !== siteDomain) return [];
    return [{taskId:t.id, title:t.title, pageUrl:t.pageUrl, group:t.loopWork.group,
      status:t.status, dueAt:t.dueAt, signals:t.loopWork.signals}];
  }).sort((a,b) => Date.parse(a.dueAt)-Date.parse(b.dueAt) || a.taskId.localeCompare(b.taskId));
  return {work};
}
