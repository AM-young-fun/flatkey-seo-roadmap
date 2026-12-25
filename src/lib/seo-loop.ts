import { z } from "zod";
import { workflowRecordIdSchema } from "./seo-workflow";

const text = z.string().trim().min(1).max(500);
const version = z.number().int().positive();
const reportId = z.string().max(160).regex(/^seo-loop-\d{8}(?:-[a-z0-9]+)*$/);
const actionId = text.refine(id => !(id in Object.prototype), "建议 ID 无效");
const page = text.refine(value => {
  if (!value.startsWith("https://flatkey.ai/") || /[\s\\]/u.test(value) || [...value].some(char => char.charCodeAt(0) < 32)) return false;
  try { return new URL(value).origin === "https://flatkey.ai"; }
  catch { return false; }
}, "仅接受 Flatkey 官网 HTTPS 地址");
const decision = z.enum(["pending", "follow", "observe", "done"]);
const note = z.string().trim().max(500);
const count = z.number().int().nonnegative().nullable();

const ranking = z.strictObject({
  keyword: text, market: text, url: page, rank: z.number().int().positive().nullable(),
  impressions: count, clicks: count, position: z.number().positive().nullable(),
  source: text, checkedAt: text.nullable(), prior: z.number().int().positive().nullable(),
});
export const seoLoopRankingsSchema = z.array(ranking).max(20000);
const action = z.strictObject({
  id: actionId, title: text, reason: text, next: text, url: page.nullable(),
  kind: text, taskId: workflowRecordIdSchema.nullable(),
});
export const seoLoopReportSchema = z.strictObject({
  id: reportId, day: z.iso.date(), title: text, summary: text, window: text,
  sections: z.array(z.strictObject({ title: text, body: z.string().trim().min(1).max(1000) })).max(20),
  actions: z.array(action).max(60),
  rankings: seoLoopRankingsSchema.optional(),
}).refine(report => report.id.slice(9, 17) === report.day.replaceAll("-", ""), "报告 ID 和日期不符")
  .refine(report => new Set(report.actions.map(item => item.id)).size === report.actions.length, "建议 ID 重复");

const decisionFields = { decision, note };
function hasNote(value: { decision: string; note: string }) {
  return value.decision === "pending" || Boolean(value.note);
}
const missingNote = "请填写跟进或观察说明，完成时请记录可核验的证据";
// Each collector can bind a reviewed change to its original version. Keep
// Thursday planning and normal reports disjoint. Zero means create only.
const routineId = /^seo-loop-\d{8}(?:-(?:movements(?:-(?:[2-9]|[1-9]\d{1,3}))?|(?:growth|monthly-review|delivery-check|backlink-check|hotspot-(?:10|12|16|20|astra)|keyword-research|research)(?:-part-(?:[2-9]|[1-9]\d{1,3}))?|(?:models|locales)(?:-(?:part-)?(?:[2-9]|[1-9]\d{1,3}))?))?$/;
const publishCommand = z.strictObject({
  action: z.literal("publish"), report: seoLoopReportSchema, expectedVersion: z.int().nonnegative().optional(),
  expectedReportVersion: z.int().nonnegative().optional(),
}).refine(({report, expectedVersion, expectedReportVersion}) => {
  if (expectedReportVersion !== undefined) {
    return expectedVersion === undefined && routineId.test(report.id) &&
      (report.rankings === undefined || report.id.length === 17);
  }
  if (expectedVersion === undefined) return true;
  const day = new Date(report.day + "T00:00:00Z");
  if (day.getUTCDay() !== 4 || report.rankings !== undefined ||
    !/^seo-loop-\d{8}-weekly(?:-review)?(?:-part-(?:[2-9]|[1-9]\d{1,3}))?$/.test(report.id)) return false;
  const dates = report.window.match(/\d{4}-\d\d-\d\d/g);
  const shifted = (days: number) => new Date(day.getTime() + days * 86400000).toISOString().slice(0,10);
  return dates?.at(-2) === shifted(1) && dates.at(-1) === shifted(7);
});
export const seoLoopCommandSchema = z.discriminatedUnion("action", [
  publishCommand,
  z.strictObject({ action: z.literal("read"), id: reportId, version, read: z.boolean() }),
  z.strictObject({ action: z.literal("decision"), id: reportId, version, actionId, ...decisionFields })
    .refine(hasNote, missingNote),
]);
export const seoLoopStoredSchema = z.strictObject({
  report: seoLoopReportSchema,
  taskLinks: z.record(actionId, workflowRecordIdSchema).optional(),
  decisions: z.record(actionId, z.strictObject(decisionFields).refine(hasNote, missingNote)),
  publishedAt: z.iso.datetime(),
  rankingsHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(data => Object.keys(data.decisions).every(id => data.report.actions.some(item => item.id === id)));

export type SeoLoopReport = z.infer<typeof seoLoopReportSchema>;
export type SeoLoopAction = z.infer<typeof action>;
export type SeoLoopRanking = z.infer<typeof ranking>;
export type SeoLoopDecision = z.infer<typeof decision>;
export type SeoLoopCommand = z.infer<typeof seoLoopCommandSchema>;
export type SeoLoopStored = z.infer<typeof seoLoopStoredSchema>;
export type SeoLoopEntry = SeoLoopReport & { version: number; read: boolean; decisions: SeoLoopStored["decisions"] };
export type SeoLoopResponse = { taskLinks?: Record<string, Record<string,string>>; unread: number; reports: SeoLoopEntry[] };
