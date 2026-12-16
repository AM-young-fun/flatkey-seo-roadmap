import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { changeBacklinkBook, collectionInput, readBacklinkBook } from "@/lib/backlinks";
import { dueForVisit, publisher } from "@/lib/backlink-types";
import { seoToday } from "@/lib/seo-date-range";
import type { BacklinkBook, BacklinkResponse } from "@/lib/backlink-types";
import { prisma } from "@/lib/prisma";
import { workflowWeek } from "@/lib/seo-workflow";
import { WorkflowError } from "@/lib/seo-workflow-state";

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

function applyChange(previous: Snapshot, input: z.infer<typeof mutation>): Snapshot {
  if (previous.version !== input.version) conflict();
  return { version: previous.version + 1, book: changeBacklinkBook(previous.book, input.change) };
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
    const next = applyChange(await readSnapshot(directory), input);
    await writeFile(temporary, JSON.stringify(next), { flag: "wx", mode: 0o600 });
    await rename(temporary, join(directory, "book.json"));
    return next;
  } finally {
    await unlink(temporary).catch(() => undefined);
    await rmdir(lock);
  }
}

async function saveDatabase(input: z.infer<typeof mutation>) {
  const next = applyChange(await readSnapshot(null), input);
  const data = { version: next.version, weekStart: workflowWeek(), payload: next.book as Prisma.InputJsonValue };
  // Concurrent first writes must also conflict rather than overwrite each other.
  const result = input.version === 0
    ? await prisma.seoWorkflowRecord.createMany({
      data: { key, kind, recordId: siteDomain, siteDomain, status: "active", ...data },
      skipDuplicates: true,
    })
    : await prisma.seoWorkflowRecord.updateMany({ where: { key, version: input.version }, data });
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

export async function backlinkWorkspace(localPreview: boolean, input?: unknown): Promise<BacklinkResponse> {
  const directory = localPreview ? previewDirectory() : null;
  if (!directory && !process.env.DATABASE_URL) {
    throw new WorkflowError("backlinks_unavailable", "外链台账尚未接通数据库。", 503);
  }
  const change = input === undefined ? null : mutation.parse(input);
  const snapshot = !change ? await readSnapshot(directory)
    : directory ? await savePreview(directory, change) : await saveDatabase(change);
  // A failed auxiliary status lookup cannot turn a committed write into a failure.
  const tasks = directory ? {} : await readTasks(snapshot.book).catch(() => ({}));
  return { ...snapshot, tasks, storage: directory ? "local" : "database" };
}

// Never expose contacts, budgets, review notes, tasks or other private workspace fields.
export async function backlinkCollection(input?: unknown) {
  if (!process.env.DATABASE_URL || process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV === "preview")
    throw new WorkflowError("backlinks_forbidden", "仅正式环境支持采集。", 403);
  const { version, book } = input === undefined
    ? await readSnapshot(null)
    : await saveDatabase(collectionInput.parse(input));
  const today = seoToday();
  return {
    version, today, publishers: book.items.map(item => publisher(item.sourceUrl)),
    due: book.items.filter(item => dueForVisit(item, today)).map(item => ({
      id: item.id, sourceUrl: item.sourceUrl.split(/[?#]/)[0], targetUrl: item.targetUrl.split(/[?#]/)[0], submittedAt: item.watch?.submittedAt,
      attempts: item.watch?.checks.filter(check => check.result !== "unknown").length,
    })),
  };
}
