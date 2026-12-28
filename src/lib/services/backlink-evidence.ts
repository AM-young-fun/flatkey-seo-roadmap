import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readBacklinkBook } from "../backlinks";
import { currentPrice } from "../backlink-flow";
import { assessPrePurchase } from "../backlink-prepurchase";
import { backlinkSessionDay, backlinkSessionKind, backlinkSiteKind, backlinkSiteReviews } from "../backlink-performance";
import { sourceFamily, independentSource } from "../backlink-scope";
import { trafficSummaryDaySchema, TRAFFIC_SUMMARY_KIND } from "../seo-traffic-summary";
import { seoToday } from "../seo-date-range";
import { readColdValuation } from "./cold-valuation";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value, (_, v) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)).digest("hex");
const kind = z.enum([backlinkSessionKind, backlinkSiteKind]);
export const evidenceRead = z.strictObject({ kind, date: z.iso.date() });
const base = { date: z.iso.date(), ledgerRevision: z.int().positive(), inputSha256: digest };
const reportSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal(backlinkSessionKind), controlSha256: digest, payload: backlinkSessionDay }),
  z.strictObject({ ...base, kind: z.literal(backlinkSiteKind), payload: backlinkSiteReviews.min(1).max(50) }),
]);
export const evidenceRecord = z.strictObject({
  report: reportSchema, expectedRevision: z.literal(0),
  commit: z.literal(true).optional(), expectedDigest: digest.optional(),
}).refine(x => !!x.commit === !!x.expectedDigest);

type Report = z.infer<typeof reportSchema>;
type Key = z.infer<typeof evidenceRead>;
type Db = Pick<Prisma.TransactionClient, "seoAnalyticsDay" | "seoReportVersion" | "seoWorkflowRecord">;
const journalKind = "SEO_BACKLINK_EVIDENCE_V1";
const id = (key: Key) => [journalKind, key.kind, key.date].join(":");
const index = (report: Report) => ({
  kind: report.kind, date: report.date, revision: 1, ledgerRevision: report.ledgerRevision,
  inputSha256: report.inputSha256, payloadHash: hash(report.payload),
  controlSha256: report.kind === backlinkSessionKind ? report.controlSha256 : null,
  digest: hash(report), releaseAllowed: false,
});

function reconcile(key: Key, stored: { complete: boolean; payload: unknown } | null,
  proof: { kind: string; siteDomain: string; payload: unknown } | null) {
  if (!stored && !proof) return null;
  if (!stored?.complete || !proof || proof.kind !== journalKind || proof.siteDomain !== "flatkey.ai")
    throw Error("source_conflict");
  const receipt = proof.payload as ReturnType<typeof index>;
  const report = reportSchema.parse({ ...key, ledgerRevision: receipt.ledgerRevision,
    inputSha256: receipt.inputSha256, payload: stored.payload,
    ...(key.kind === backlinkSessionKind ? { controlSha256: receipt.controlSha256 } : {}) });
  const actual = index(report);
  if (Object.keys(actual).length !== Object.keys(receipt).length ||
      Object.entries(actual).some(([k, v]) => receipt[k as keyof typeof receipt] !== v))
    throw Error("source_conflict");
  return actual;
}

async function read(db: Db, key: Key) {
  const [stored, proof] = await Promise.all([
    db.seoAnalyticsDay.findUnique({ where: { kind_date: key } }),
    db.seoReportVersion.findUnique({ where: { id: id(key) } }),
  ]);
  return reconcile(key, stored, proof);
}

export async function verifiedBacklinkRows<T extends { kind: string; date: string; complete: boolean; payload: unknown }>(rows: T[]) {
  const keys = rows.filter(row => row.kind === backlinkSessionKind || row.kind === backlinkSiteKind)
    .map(row => evidenceRead.parse({ kind: row.kind, date: row.date }));
  if (!keys.length) return rows;
  const receipts = await prisma.seoReportVersion.findMany({
    where: { id: { in: keys.map(id) }, kind: journalKind, siteDomain: "flatkey.ai" },
    select: { id: true, kind: true, siteDomain: true, payload: true },
  });
  const byKey = new Map(receipts.map(r => [r.id, r]));
  return rows.filter(row => {
    if (row.kind !== backlinkSessionKind && row.kind !== backlinkSiteKind) return true;
    const key: Key = { kind: row.kind, date: row.date };
    try { return !!reconcile(key, row, byKey.get(id(key)) ?? null); }
    catch { return false; }
  });
}

export async function readBacklinkEvidence(input: unknown) {
  return { record: await read(prisma, evidenceRead.parse(input)) };
}

async function validate(db: Db, report: Report, now: Date) {
  const row = await db.seoWorkflowRecord.findUnique({ where: { key: "backlink_book:flatkey.ai" } });
  if (!row || row.version !== report.ledgerRevision || row.siteDomain !== "flatkey.ai" ||
      row.kind !== "backlink_book") throw Error("revision_conflict");
  const book = readBacklinkBook(row.payload);
  if (report.kind === backlinkSessionKind) {
    const data = report.payload;
    if (data.date !== report.date || la.format(new Date(data.observedAt)) <= data.date ||
        Date.parse(data.observedAt) > +now || data.sourceSha256 === report.controlSha256)
      throw Error("invalid_date");
    const total = await db.seoAnalyticsDay.findUnique({ where: { kind_date: { kind: TRAFFIC_SUMMARY_KIND, date: report.date } } });
    const summary = trafficSummaryDaySchema.parse(total?.payload);
    const native = summary.site.totalSessions;
    if (!native || native.sourceSha256 === data.sourceSha256 || native.value !== data.totalSessions ||
        Date.parse(native.observedAt) > +now || la.format(new Date(native.observedAt)) <= report.date ||
        summary.date !== report.date) throw Error("source_conflict");
    // The serverless pool has one connection, already held by this transaction.
    const cold = (await readColdValuation(undefined, db))?.placements ?? [];
    for (const session of data.rows) {
      if (!session.placement && !session.target) continue;
      const matches = book.items.filter(i => i.stage === "live" && i.publication?.url === session.placement &&
        i.targetUrl === session.target && i.publication.date < data.date && independentSource(i.sourceUrl));
      const coldMatches = cold.filter(p => p.listingUrl === session.placement && p.published && p.published < data.date &&
        session.landing && p.targets.includes(session.landing) && session.target === "https://flatkey.ai" + session.landing);
      if ((!matches.length && !coldMatches.length) || matches.length > 1 || coldMatches.length > 1 ||
          (matches.length && session.landing !== new URL(matches[0].targetUrl).pathname))
        throw Error("source_conflict");
    }
    return new Date(data.observedAt);
  }
  const seen = new Set<string>();
  for (const review of report.payload) {
    const at = new Date(review.observedAt);
    if (la.format(at) !== report.date || +at > +now || +at < +now - 28 * 86400000)
      throw Error("invalid_date");
    if (!review.fitReason || !review.captureHash || review.captureHash === review.sourceSha256 ||
        seen.has(review.quoteProof) || seen.has(review.sourceSha256) || seen.has(review.captureHash)) throw Error("source_conflict");
    seen.add(review.quoteProof);
    seen.add(review.sourceSha256);
    seen.add(review.captureHash);
    const matches = book.items.filter(i => i.sourceUrl === review.sourceUrl && i.targetUrl === review.target &&
      independentSource(i.sourceUrl) && sourceFamily(i.sourceUrl) === review.publisher &&
      currentPrice(i, now)?.proof === review.quoteProof);
    if (matches.length !== 1 || sourceFamily(review.evidenceUrl) !== review.publisher ||
        (review.targetMarket !== undefined && matches[0].market !== review.targetMarket) ||
        book.items.some(i => i !== matches[0] && i.history.some(e => e.receipt?.proof === review.quoteProof)) ||
        +at < Date.parse(currentPrice(matches[0], now)!.receivedAt)) throw Error("source_conflict");
    if (review.prePurchase) {
      const item = matches[0];
      const scenario = assessPrePurchase({
        quoteProof: review.quoteProof, sourceUrl: item.sourceUrl, target: item.targetUrl, publisher: review.publisher,
        market: item.market, fit: true, blocked: false, conflict: false, observedAt: review.observedAt,
        audienceVerified: review.quality === "pass" && review.audience === "match" && review.market === "match",
        currency: review.agreement?.currency ?? null, totalCents: review.agreement?.totalCents ?? null,
        duration: review.agreement?.duration,
      }, review.prePurchase);
      if (scenario.state === "conflict") throw Error("source_conflict");
      for (const sample of [review.prePurchase.reach, review.prePurchase.clicks, review.prePurchase.signups]) {
        if (!sample) continue;
        if (seen.has(sample.sourceSha256)) throw Error("source_conflict");
        seen.add(sample.sourceSha256);
      }
    }
  }
  return new Date(Math.max(...report.payload.map(r => Date.parse(r.observedAt))));
}

export async function saveBacklinkEvidence(input: unknown, now = new Date()) {
  const { report, commit, expectedDigest } = evidenceRecord.parse(input);
  const key = { kind: report.kind, date: report.date };
  const next = index(report);
  if (commit && next.digest !== expectedDigest) throw Error("source_conflict");
  if (report.date > seoToday(now)) throw Error("invalid_date");
  return prisma.$transaction(async tx => {
    const existing = await read(tx, key);
    if (existing) {
      if (existing.digest !== next.digest) throw Error("revision_conflict");
      return { ...existing, status: "verified", write: false };
    }
    const observedAt = await validate(tx, report, now);
    if (!commit) return { ...next, status: "preview", write: false };
    await tx.seoAnalyticsDay.create({ data: { ...key, complete: true, observedAt, payload: report.payload } });
    await tx.seoReportVersion.create({ data: { id: id(key), kind: journalKind, siteDomain: "flatkey.ai",
      periodStart: new Date(key.date), periodEnd: new Date(key.date), payload: next } });
    const after = await read(tx, key);
    if (after?.digest !== next.digest) throw Error("revision_conflict");
    return { ...after, status: "verified", write: true };
  }, { isolationLevel: "Serializable" });
}
