import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { seoLoopStoredSchema, seoLoopRankingsSchema, type SeoLoopCommand, type SeoLoopEntry, type SeoLoopReport } from "@/lib/seo-loop";
import { seoToday, shiftDay } from "@/lib/seo-date-range";
import { workflowWeek } from "@/lib/seo-workflow";
import { WorkflowError, workflowHash } from "@/lib/seo-workflow-state";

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

async function saveDatabase(command: SeoLoopCommand) {
  const recordId = idOf(command), key = kind + ":" + recordId;
  const row = await prisma.seoWorkflowRecord.findUnique({
    where: { key, kind, siteDomain }, select: { recordId: true, status: true, version: true, payload: true },
  });
  const previous = row ? decode(row) : undefined;
  const next = apply(previous, command);
  if (next === previous) return { id: recordId, version: next.version, changed: false };
  if (command.action === "publish" && command.report.actions.length) {
    await verifyTaskLinks(command.report);
    const history = await prisma.seoWorkflowRecord.findMany({
      where: { kind, siteDomain, recordId: period(command.report.day), payload: { path: ["decisions"], not: {} } },
      select: { recordId: true, status: true, version: true, payload: true },
    });
    carryDecisions(next, previous, history.map(decode));
  }
  const data = { status: next.status, version: next.version, payload: next.payload as Prisma.InputJsonValue };
  const weekStart = workflowWeek(new Date(next.payload.report.day + "T12:00:00+08:00"));
  const save = async (tx: Prisma.TransactionClient) => {
    const result = previous
      ? await tx.seoWorkflowRecord.updateMany({ where: { key, kind, siteDomain, version: previous.version }, data })
      : await tx.seoWorkflowRecord.createMany({ skipDuplicates: true, data: { key, kind, recordId, siteDomain, weekStart, ...data } });
    if (result.count !== 1) conflict();
  };
  // A human update only changes the small report row. If a collector changes the
  // ranking evidence, commit both records together, or neither on any failure.
  if (command.action === "publish" && previous?.payload.rankingsHash !== next.payload.rankingsHash) {
    await prisma.$transaction(async tx => {
      await save(tx);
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
    });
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
async function recent(view: Exclude<View, "count">) {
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

export async function listSeoLoop(localPreview: boolean, view: View = "reports") {
  const preview = localPreview ? (await previewRows(previewFile())).sort(compareIssues) : null;
  const recordId = period();
  const archive = preview?.filter(row => row.recordId >= recordId.gte && row.recordId < recordId.lt);
  const issues = view === "count" ? [] : !preview ? await recent(view)
    : view === "archive" ? archive ?? [] : view === "rankings" ? preview.filter(row => row.payload.rankingsHash).slice(0, 1)
    : preview.slice(0, 30);
  const visible = archive ?? (view === "archive" ? issues : null);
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
  return { unread, reports };
}
