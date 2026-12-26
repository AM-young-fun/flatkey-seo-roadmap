import "server-only";
import { prisma } from "../prisma";
import { nextRetrospective, retrospectiveRead, retrospectiveRecord, retrospectiveSchema, retrospectiveWrite,
  type Retrospective, type RetrospectiveRecord } from "../seo-retrospective";

type Period = Retrospective["period"];
const kind = (period: Period) => "SEO_RETROSPECTIVE_V1_" + period.toUpperCase();
const key = (period: Period, start: string, revision: number) =>
  [kind(period), start, String(revision).padStart(10, "0")].join(":");
const scope = (period: Period) => ({ siteDomain: "flatkey.ai", kind: kind(period) });
const day = (date: Date) => date.toISOString().slice(0, 10);

export async function readRetrospective(input: unknown): Promise<RetrospectiveRecord | null> {
  const { period, start, revision } = retrospectiveRead.parse(input);
  const row = await prisma.seoReportVersion.findFirst({
    where: { ...scope(period), periodStart: new Date(start), ...(revision ? { id: key(period, start, revision) } : {}) },
    orderBy: { id: "desc" }, select: { id: true, payload: true, periodEnd: true },
  });
  if (!row) return null;
  const value = row.payload as RetrospectiveRecord;
  const report = retrospectiveSchema.parse(value.report);
  const record = retrospectiveRecord(report, value.revision);
  if (!Number.isSafeInteger(value.revision) || value.revision < 1 || value.revision > 999999999 ||
    row.id !== key(period, start, value.revision) || (revision && revision !== value.revision) ||
    report.period !== period || report.start !== start || report.end !== day(row.periodEnd) ||
    record.digest !== value.digest) throw Error("invalid_record");
  return record;
}

export async function saveRetrospective(input: unknown) {
  const args = retrospectiveWrite.parse(input);
  const { period, start, end } = args.report;
  const previous = await readRetrospective({ period, start });
  const next = nextRetrospective(previous, args);
  const response = { period, start, revision: next.revision, digest: next.digest,
    previousRevision: previous?.revision ?? 0, previousDigest: previous?.digest ?? null,
    write: false, releaseAllowed: false };
  if (!args.commit || next === previous) return response;
  // A single immutable key per period and revision prevents concurrent overwrites.
  const saved = await prisma.seoReportVersion.createMany({
    data: [{ ...scope(period), id: key(period, start, next.revision), periodStart: new Date(start),
      periodEnd: new Date(end), payload: next }], skipDuplicates: true,
  });
  const actual = await readRetrospective({ period, start });
  if (actual?.digest !== next.digest || actual.revision !== next.revision) throw Error("revision_conflict");
  return { ...response, write: saved.count === 1 };
}

export async function retrospectivePeriods(period: Period) {
  const rows = await prisma.seoReportVersion.findMany({
    where: scope(period), distinct: ["periodStart"], orderBy: { periodStart: "desc" },
    select: { periodStart: true, periodEnd: true },
  });
  return rows.map(row => ({ start: day(row.periodStart), end: day(row.periodEnd) }));
}

export async function linkedTasks(report: Retrospective) {
  const items = [...report.decisions, ...report.sections.flatMap(section => section.items)];
  const ids = [...new Set(items.flatMap(item => item.tasks?.flatMap(task => task.id ?? []) ?? []))];
  if (!ids.length) return new Set<string>();
  const rows = await prisma.seoWorkflowRecord.findMany({
    where: { kind: "task", recordId: { in: ids } }, select: { key: true, recordId: true, payload: true },
  });
  return new Set(rows.flatMap(row => {
    const payload = row.payload as { id?: string; deletedAt?: string };
    return row.key === "task:" + row.recordId && payload?.id === row.recordId && !payload.deletedAt ? [row.recordId] : [];
  }));
}
