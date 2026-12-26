import { createHash } from "node:crypto";
import { z } from "zod";
import { CLUSTER_SITES } from "./seo-cluster-sites";
import { seoToday, workWeekDateRange } from "./seo-date-range";
import { workflowRecordIdSchema } from "./seo-workflow";

const period = z.enum(["weekly", "monthly"]);
const date = z.iso.date();
const revision = z.int().min(0).max(999999999);
const text = z.string().trim().min(1).max(4000).refine(value =>
  !/[<>@\p{Cc}\p{Cf}]|\/Users\/|\/private\/|\.local\/|file:|Bearer\s/iu.test(value.replaceAll("\n", "")));
const sites = new Set(["flatkey.ai", ...CLUSTER_SITES.map(site => site.domain)]);
const publicPage = z.url().max(1000).refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
  if (url.hostname === "github.com") return !url.search && /^\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/pull\/[1-9]\d*$/.test(url.pathname);
  if (url.hostname === "www.youtube.com") return url.pathname === "/watch" && /^\?v=[a-zA-Z0-9_-]{11}$/.test(url.search);
  return sites.has(url.hostname.replace(/^www\./, "")) && !url.search;
});
const task = z.strictObject({
  title: text, id: workflowRecordIdSchema.optional(), reference: text.optional(), status: text.optional(),
});
const tasks = z.array(task).max(50).optional();
const item = z.strictObject({
  title: text, detail: text, date: date.optional(), url: publicPage.optional(), reference: text.optional(), tasks,
});
const decision = z.strictObject({ title: text, reason: text, action: text, tasks });
const section = z.strictObject({ title: text, items: z.array(item).min(1).max(500) });

export const retrospectiveSchema = z.strictObject({
  period, start: date, end: date, asOf: date, title: text, summary: text,
  decisions: z.array(decision).max(100), sections: z.array(section).max(100),
}).refine(report => {
  const { start, end, asOf } = report;
  if (asOf < start || asOf > end) return false;
  if (report.period === "weekly") {
    const week = workWeekDateRange(start);
    if (week.start !== start || week.end !== end) return false;
  } else {
    const [year, month] = start.split("-").map(Number);
    if (!start.endsWith("-01") || end !== new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)) return false;
  }
  return report.sections.every(s => s.items.every(i => !i.date || (i.date >= start && i.date <= asOf)));
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const retrospectiveRead = z.strictObject({ period, start: date, revision: revision.min(1).optional() });
export const retrospectiveWrite = z.strictObject({
  expectedRevision: revision, expectedDigest: digest.optional(), report: retrospectiveSchema,
  commit: z.boolean().optional(), confirmDigest: digest.optional(),
}).refine(input => Boolean(input.commit) === Boolean(input.confirmDigest) &&
  (input.expectedRevision === 0) === (input.expectedDigest === undefined));
export type Retrospective = z.infer<typeof retrospectiveSchema>;
export type RetrospectiveTask = z.infer<typeof task>;
export type RetrospectiveRecord = { report: Retrospective; revision: number; digest: string };

export function retrospectiveRecord(report: Retrospective, revision: number): RetrospectiveRecord {
  // Reparse to restore field order after PostgreSQL JSONB normalization.
  const parsed = retrospectiveSchema.parse(report);
  return { report: parsed, revision, digest: createHash("sha256").update(JSON.stringify(parsed)).digest("hex") };
}

export function nextRetrospective(previous: RetrospectiveRecord | null, input: unknown, now = new Date()) {
  const { report, expectedRevision, expectedDigest, confirmDigest } = retrospectiveWrite.parse(input);
  if (report.asOf > seoToday(now)) throw Error("invalid_date");
  if (previous && (previous.report.start !== report.start || previous.report.period !== report.period ||
      previous.report.asOf > report.asOf)) throw Error("source_conflict");
  const next = retrospectiveRecord(report, expectedRevision + 1);
  if (confirmDigest && confirmDigest !== next.digest) throw Error("source_conflict");
  if (previous?.digest === next.digest) return previous;
  if ((previous?.revision ?? 0) !== expectedRevision || previous?.digest !== expectedDigest ||
      !revision.safeParse(next.revision).success) throw Error("revision_conflict");
  return next;
}
