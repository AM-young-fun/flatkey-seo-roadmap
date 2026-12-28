import { prisma } from "../prisma";
import { modelPages, periods } from "../model-details";
import { gscDate } from "../seo-page-effects";
import { shiftDay } from "../seo-date-range";
import type { WorkflowPublication, WorkflowTask } from "../seo-workflow";
import {
  regressionHash, regressionKey, regressionRead, regressionRecord, regressionSchema,
  type ModelRegression, type RegressionRelease, type RegressionWindow,
} from "../model-regression";

const kind = "SEO_MODEL_REGRESSION_V1";
const siteDomain = "flatkey.ai";
const id = (key: string) => kind + ":" + key;

export async function regressionReports(key?: string) {
  const rows = await prisma.seoReportVersion.findMany({
    where: { siteDomain, kind, ...(key ? { id: id(key) } : {}) }, select: { id: true, payload: true },
  });
  const releases: RegressionRelease[] = [], windows: RegressionWindow[] = [];
  for (const row of rows) {
    const report = regressionSchema.parse(row.payload);
    if (row.id !== id(regressionKey(report))) throw Error("invalid_report");
    if (report.kind === "release") releases.push(report);
    else windows.push(report);
  }
  return { releases, windows };
}

export function regressionPlan(publications: WorkflowPublication[], releases: RegressionRelease[],
  windows: RegressionWindow[], now: Date) {
  const pages = modelPages(null, [], { tasks: [], approvals: [], optimizations: [], publications }, now, [], releases);
  const seen = new Set(windows.map(w => [w.model, w.launch, w.days].join("/")));
  const pending = new Map<string, { model: string; launch: string; days: number; end: string; paths: string[] }>();
  for (const page of pages) {
    const changes = page.prior.map(v => v.change);
    if (page.verified && page.change) changes.push(page.change);
    const model = page.path.split("/").at(-1)!;
    for (const { day: launch } of changes) {
      for (const days of periods) {
        // A single model export covers all and only its exact language URLs.
        const key = [model, launch, days].join("/");
        if (seen.has(key)) continue;
        const row = pending.get(key) ?? { model, launch, days, end: shiftDay(launch, days), paths: [] as string[] };
        if (!row.paths.includes(page.path)) row.paths.push(page.path);
        pending.set(key, row);
      }
    }
  }
  return [...pending.values()].sort((a, b) => a.end.localeCompare(b.end) || a.model.localeCompare(b.model));
}

async function plan(now: Date) {
  const [records, { releases, windows }] = await Promise.all([
    prisma.seoWorkflowRecord.findMany({ where: { siteDomain, kind: "publication" }, select: { payload: true } }),
    regressionReports(),
  ]);
  return regressionPlan(records.map(r => r.payload as unknown as WorkflowPublication), releases, windows, now);
}

async function lookup(key: string) {
  const { releases, windows } = await regressionReports(key);
  const report = releases[0] ?? windows[0];
  return report ? { revision: 1, digest: regressionHash(report), report } : null;
}

export async function readRegression(input: unknown, now = new Date()) {
  const { key } = regressionRead.parse(input);
  if (key) return { record: await lookup(key) };
  const today = gscDate(now);
  const pending = await plan(now);
  return { cutoff: shiftDay(today, -1), due: pending.filter(p => p.end < today),
    waiting: pending.filter(p => p.end >= today) };
}

async function checkSource(report: ModelRegression, now: Date) {
  if (report.kind === "release") {
    if (Date.parse(report.checkedAt) > now.getTime()) throw Error("invalid_date");
    const row = await prisma.seoWorkflowRecord.findFirst({
      where: { siteDomain, kind: "task", recordId: report.taskId }, select: { payload: true },
    });
    const task = row?.payload as unknown as WorkflowTask | undefined;
    if (task?.id !== report.taskId || task.deletedAt || task.loopWork?.withdrawn || task.loopWork?.group !== "models" ||
      task.pageUrl !== "https://flatkey.ai/models/" + report.model ||
      !task.loopWork.signals.some(s => s.id === report.actionId && s.reportId === report.reportId)) throw Error("source_conflict");
  } else {
    if (Date.parse(report.observedAt) > now.getTime()) throw Error("invalid_date");
    const pending = await plan(now);
    if (!pending.some(p => p.model === report.model && p.launch === report.launch && p.days === report.days &&
      p.end < gscDate(now))) throw Error("source_conflict");
  }
}

export async function saveRegression(input: unknown, now = new Date()) {
  const { report, expectedDigest } = regressionRecord.parse(input);
  const key = regressionKey(report), digest = regressionHash(report);
  const previous = await lookup(key);
  if ((expectedDigest && expectedDigest !== digest) || (previous && previous.digest !== digest)) throw Error("source_conflict");
  if (!previous) {
    await checkSource(report, now);
    if (!expectedDigest) return { status: "preview", revision: 0, key, digest, write: false };
    const date = report.kind === "release" ? gscDate(new Date(report.publishedAt)) : report.launch;
    await prisma.seoReportVersion.createMany({ data: [{ id: id(key), siteDomain, kind,
      periodStart: new Date(date), periodEnd: new Date(report.kind === "window" ? report.after.end : date), payload: report }],
      skipDuplicates: true });
    if ((await lookup(key))?.digest !== digest) throw Error("source_conflict");
  }
  return { status: "verified", revision: 1, key, digest, write: !previous };
}
