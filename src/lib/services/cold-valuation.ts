import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { coldValuationSchema, coldValuationCard, type ColdValuation } from "../cold-valuation";
import { seoToday } from "../seo-date-range";
import { backlinkSessionKind, placementKey } from "../backlink-performance";
import { readBacklinkBook } from "../backlinks";

const scope = { siteDomain: "flatkey.ai", kind: "SEO_COLD_VALUATION_V1" };
const key = (cutoff: string) => scope.kind + ":" + cutoff;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value, (_, v) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)).digest("hex");
export const valuationRead = z.strictObject({ cutoff: z.iso.date() });
export const valuationRecord = z.strictObject({
  report: coldValuationSchema, expectedRevision: z.literal(0), commit: z.literal(true).optional(),
  expectedDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(args => !!args.commit === !!args.expectedDigest);
const receipt = (report: ColdValuation) => ({
  cutoff: report.cutoff, revision: 1, digest: digest(report), sourceSha256: report.sourceSha256, releaseAllowed: false,
});

export async function readColdValuation(cutoff?: string, db: Pick<Prisma.TransactionClient, "seoReportVersion"> = prisma) {
  const row = await db.seoReportVersion.findFirst({
    where: { ...scope, ...(cutoff ? { id: key(cutoff) } : {}) },
    orderBy: { periodEnd: "desc" }, select: { id: true, payload: true },
  });
  if (!row) return null;
  const stored = row.payload as { report: unknown; digest: string };
  const report = coldValuationSchema.parse(stored.report);
  if (row.id !== key(report.cutoff) || digest(report) !== stored.digest) throw Error("source_conflict");
  return report;
}
export async function readValuationReceipt(input: unknown) {
  const report = await readColdValuation(valuationRead.parse(input).cutoff);
  return { record: report ? receipt(report) : null };
}
export async function readColdCard(report: ColdValuation) {
  const { verifiedBacklinkRows } = await import("./backlink-evidence");
  const [raw, book] = await Promise.all([
    prisma.seoAnalyticsDay.findMany({ where: { kind: backlinkSessionKind, complete: true,
      date: { gte: shiftStart(report), lte: report.cutoff } }, select: { kind: true, date: true, complete: true, payload: true } }),
    prisma.seoWorkflowRecord.findUnique({ where: { key: "backlink_book:flatkey.ai" }, select: { payload: true } }),
  ]);
  const outreach = new Set(readBacklinkBook(book?.payload ?? null).items.flatMap(i =>
    i.publication ? [placementKey(i.publication.url, i.targetUrl)] : []));
  return coldValuationCard(report, await verifiedBacklinkRows(raw), outreach);
}
export async function saveColdValuation(input: unknown, now = new Date()) {
  const { report, commit, expectedDigest } = valuationRecord.parse(input);
  const next = receipt(report);
  if (report.day > seoToday(now) || Date.parse(report.observedAt) > +now ||
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(report.observedAt)) <= report.cutoff)
    throw Error("invalid_date");
  if (commit && next.digest !== expectedDigest) throw Error("source_conflict");
  const current = await readColdValuation(report.cutoff);
  if (current) {
    if (digest(current) !== next.digest) throw Error("revision_conflict");
    return { ...next, status: "verified", write: false };
  }
  if (!commit) return { ...next, status: "preview", write: false };
  const result = await prisma.seoReportVersion.createMany({ data: [{
    ...scope, id: key(report.cutoff), periodStart: new Date(shiftStart(report)), periodEnd: new Date(report.cutoff),
    payload: { report, digest: next.digest },
  }], skipDuplicates: true });
  const verified = await readColdValuation(report.cutoff);
  if (!verified || digest(verified) !== next.digest) throw Error("revision_conflict");
  return { ...next, status: "verified", write: result.count === 1 };
}
function shiftStart(report: ColdValuation) {
  return report.periods.map(p => p.start).sort()[0];
}
