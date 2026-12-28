import { createHash } from "node:crypto";
import { z } from "zod";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const slug = z.string().max(200).regex(/^[A-Za-z0-9_-][A-Za-z0-9_.~-]*$/)
  .refine(s => s !== "prompts" && !s.includes(".."));
const locale = z.enum(["en","es","pt","de","fr","id","ja","ru","vi","zh"]);
const day = z.iso.date();
const days = z.union([z.literal(7), z.literal(14), z.literal(28)]);
const instant = z.iso.datetime({ offset: true });
const la = (time: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(time));
const offset = (date: string, n: number) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const regressionHash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export function localizedPath(model: string, language: string) {
  return (language === "en" ? "" : "/" + language) + "/models/" + model;
}

const release = z.strictObject({
  kind: z.literal("release"), model: slug, taskId: z.string().regex(/^seo-improve-models-[a-f0-9]{28}(-[a-f0-9]{16})?$/),
  actionId: z.string().min(1).max(120), reportId: z.string().min(1).max(180),
  publishedAt: instant, checkedAt: instant, version: z.string().min(1).max(120),
  proof: hash, readback: hash, locales: z.array(locale).min(1).max(10),
}).refine(r => new Set(r.locales).size === r.locales.length &&
  Date.parse(r.checkedAt) >= Date.parse(r.publishedAt) && r.proof !== r.readback);

const count = z.int().nonnegative();
const period = z.strictObject({
  start: day, end: day, source: hash, clicks: count, impressions: count,
  rows: z.array(z.strictObject({
    path: z.string().max(225), clicks: count, impressions: count.positive(), position: z.number().positive(),
  })).max(10),
}).refine(p => new Set(p.rows.map(row => row.path)).size === p.rows.length &&
  p.rows.every(row => row.clicks <= row.impressions) &&
  p.rows.reduce((n, row) => n + row.clicks, 0) === p.clicks &&
  p.rows.reduce((n, row) => n + row.impressions, 0) === p.impressions);

const window = z.strictObject({
  kind: z.literal("window"), model: slug, launch: day, days, observedAt: instant,
  property: z.literal("sc-domain:flatkey.ai"), search: z.literal("web"), market: z.literal("all"),
  finalThrough: day, finalityProof: hash, before: period, after: period,
}).refine(w => w.before.start === offset(w.launch, -w.days) && w.before.end === offset(w.launch, -1) &&
  w.after.start === offset(w.launch, 1) && w.after.end === offset(w.launch, w.days) &&
  w.after.end <= w.finalThrough && w.finalThrough < la(w.observedAt) && w.before.source !== w.after.source &&
  [w.before,w.after].every(p => p.rows.every(row => locale.options.some(lang => row.path === localizedPath(w.model, lang)))));

export const regressionSchema = z.discriminatedUnion("kind", [release, window]);
export type ModelRegression = z.infer<typeof regressionSchema>;
export type RegressionRelease = z.infer<typeof release>;
export type RegressionWindow = z.infer<typeof window>;
export const regressionRead = z.strictObject({ key: hash.optional() });
export const regressionRecord = z.strictObject({ report: regressionSchema, expectedDigest: hash.optional(), expectedRevision: z.literal(0).optional() })
  .refine(arg => (arg.expectedDigest === undefined) === (arg.expectedRevision === undefined));

export function regressionKey(r: ModelRegression) {
  return regressionHash(r.kind === "release" ? [r.kind, r.model, r.version, r.publishedAt] :
    [r.kind, r.model, r.launch, r.days]);
}
