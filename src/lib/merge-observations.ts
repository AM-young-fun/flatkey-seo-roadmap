import { z } from "zod";
import { seoToday, shiftDay } from "./seo-date-range";
import type { WorkflowTask } from "./seo-workflow";

const path = z.string().max(350).regex(/^\/(?:(?:es|pt|zh|fr|de|ja|ru|vi|id)\/)?blog\/[a-z0-9-]+$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.int().nonnegative();
const cell = z.tuple([count, count.positive(), z.number().positive()]).refine(([clicks, impressions]) => clicks <= impressions).nullable();
const metric = z.strictObject({
  query: z.string().min(1).max(240).regex(/^[^<>@\p{Cf}\p{Cc}]+$/u)
    .refine(q => !!q.trim() && !/(https?:\/\/|(?:\d[\s.-]*){9}|(?:sk|api|pk)-[a-z0-9_-]{12})/i.test(q)).nullable(),
  country: z.enum(["US", "JP", "ES", "ID"]).nullable(),
  oldBefore: cell, oldAfter: cell, targetBefore: cell, targetAfter: cell,
});
const link = z.strictObject({
  id: z.string().regex(/^(?:seo-|approval-)[a-z0-9-]{1,140}$/),
  version: z.int().positive(), side: z.enum(["source", "target"]),
  signalId: z.string().regex(/^[a-f0-9]{22}$/).nullable(),
  reportId: z.string().regex(/^seo-loop-\d{8}(?:-[a-z0-9]+)*$/).max(160).nullable(),
}).refine(r => r.id.startsWith("seo-improve-growth-") === !!r.signalId && !!r.reportId === !!r.signalId);
const state = z.enum(["review", "canonical-review", "indexed"]);
const flag = z.enum(["page_not_disclosed", "clicks_declined", "target_index_review", "old_url_indexed", "term_not_disclosed"]);
// Keep date arithmetic inside four-digit ISO years. In particular, years
// 0000–0099 do not round-trip through the locale calendar in every runtime.
const date = z.iso.date().refine(d => d >= "2000-01-01" && d < "9999-01-01");
const instant = z.iso.datetime().refine(t => t.slice(0,4) >= "2000" && t.slice(0,4) < "9999" && Number.isFinite(Date.parse(t)));
const entry = z.strictObject({
  old: path, target: path, language: z.string().regex(/^[a-z]{2}$/), version: z.string().regex(/^[a-f0-9]{64}@[a-f0-9]{40}$/),
  days: z.union([z.literal(7), z.literal(14), z.literal(28)]), start: date, end: date, beforeStart: date, beforeEnd: date,
  observedAt: instant, sourceInspectedAt: instant, targetInspectedAt: instant, oldIndex: state, targetIndex: state,
  receipt: digest, clickDelta: z.int().nullable(), flags: z.array(flag).max(5),
  routeIssue: z.enum(["version_changed", "redirect_changed"]).nullable(),
  links: z.array(link).max(12), metrics: z.array(metric).min(1).max(32),
});
export type MergeWindow = z.infer<typeof entry>;
type MergeMetric = MergeWindow["metrics"][number];
const cells = (v: MergeMetric) => [v.oldBefore, v.oldAfter, v.targetBefore, v.targetAfter];
const language = (v: string) => v.startsWith("/blog/") ? "en" : v.slice(1,3);
const unique = (v: string[]) => new Set(v).size === v.length;
const timestamp = (t: string) => Date.parse(t);
function validEntry(v: MergeWindow, asOf: number) {
  const [page,...terms] = v.metrics;
  const day = seoToday(new Date(v.observedAt));
  if (v.old === v.target || language(v.old) !== v.language || language(v.target) !== v.language ||
      timestamp(v.observedAt) > asOf || timestamp(v.observedAt) < timestamp(day+"T11:00:00+08:00") ||
      [v.sourceInspectedAt, v.targetInspectedAt].some(d =>
        seoToday(new Date(d)) !== day || timestamp(d) > timestamp(v.observedAt)) ||
      shiftDay(v.start, v.days-1) !== v.end || shiftDay(v.beforeStart, v.days-1) !== v.beforeEnd ||
      shiftDay(v.beforeEnd, 2) !== v.start || v.end > shiftDay(day,-2) ||
      page.query !== null || page.country !== null || terms.some(r => !r.query || !r.country) ||
      !unique(terms.map(r => JSON.stringify([r.country,r.query]))) || !unique(v.links.map(l => l.id)) ||
      !unique(v.links.flatMap(l => l.signalId ? [l.signalId] : [])) ||
      (v.links.length !== 0 && !terms.length)) return false;
  const [a,b,c,d] = cells(page);
  const delta = a && b && c && d ? b[0]+d[0]-a[0]-c[0] : null;
  const flags = [
    delta === null ? "page_not_disclosed" : delta < 0 ? "clicks_declined" : null,
    v.targetIndex !== "indexed" ? "target_index_review" : null,
    v.oldIndex === "indexed" ? "old_url_indexed" : null,
    terms.some(t => cells(t).includes(null)) ? "term_not_disclosed" : null,
  ].filter(Boolean);
  return v.clickDelta === delta && JSON.stringify(v.flags) === JSON.stringify(flags);
}

const review = z.strictObject({
  status: z.enum(["partial","read","not_due"]), releaseAllowed: z.literal(false), rollbackAllowed: z.literal(false),
  checkedAt: instant, indexHash: digest, expected: count.positive(),
  counts: z.strictObject({ read: count, pending: count, checkTraffic: count, notDue: count }),
  details: z.array(entry).min(1).max(150),
});
export function validMergeDetails(input: unknown, rows: unknown, asOf: number) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  if (!("details" in input)) return true;
  const parsed = review.safeParse(input);
  if (!parsed.success || !Array.isArray(rows) || !Number.isFinite(asOf)) return false;
  const { counts, details, checkedAt, expected, status } = parsed.data;
  const routes = rows.filter(row => row?.status === "redirect");
  if (expected !== routes.length * 3 || timestamp(checkedAt)>asOf ||
      !unique(routes.flatMap(r => [r.path,r.target])) ||
      counts.read+counts.pending+counts.notDue !== expected || counts.read !== details.length ||
      counts.checkTraffic !== details.filter(v => v.flags.length || v.routeIssue).length ||
      status === "not_due" || (status === "read" && (counts.pending || counts.checkTraffic)) ||
      !unique(routes.map(r => r.path)) || !unique(details.map(v => v.receipt)) ||
      !unique(details.map(v => v.old+"|"+v.days))) return false;
  const bindings = new Map<string,string>(), sources = new Map<string,string>();
  const signals = new Map<string,string>();
  for (const item of details) {
    if (!validEntry(item,timestamp(checkedAt)) || !routes.some(r => r.kind === "blog" &&
        r.path === item.old && r.target === item.target && r.language === item.language)) return false;
    const identity = JSON.stringify([item.version, item.start, item.links, item.routeIssue, item.metrics.map(m => [m.country,m.query])]);
    if (sources.has(item.old) && sources.get(item.old) !== identity) return false;
    sources.set(item.old, identity);
    for (const l of item.links) {
      if (bindings.has(l.id) && bindings.get(l.id) !== item.old) return false;
      bindings.set(l.id, item.old);
      if (l.signalId) {
        if (signals.has(l.signalId) && signals.get(l.signalId) !== l.id) return false;
        signals.set(l.signalId,l.id);
      }
    }
  }
  return true;
}

// Only expose projections that passed the strict platform parser.
export function mergeWindows(panel: { mergeObservations?: unknown } | null): MergeWindow[] {
  const summary = panel?.mergeObservations as {details?: MergeWindow[]} | undefined;
  return summary?.details ?? [];
}
export function sameOrigin(task: WorkflowTask, v: MergeWindow) {
  const link = v.links.find(l => l.id === task.id);
  if (!link || task.deletedAt || task.version < link.version || task.siteDomain !== "flatkey.ai" ||
      task.pageUrl !== "https://flatkey.ai" + (link.side === "target" ? v.target : v.old) ||
      task.language?.split("-")[0] !== v.language) return false;
  if (link.signalId) return task.loopWork?.group === "growth" && !task.loopWork.withdrawn &&
    task.loopWork.signals.some(s => s.id === link.signalId && s.reportId === link.reportId);
  return !task.loopWork && v.metrics.some(m => m.country && m.country === task.country && m.query === task.keyword);
}

export type TaskMerge = { window: MergeWindow; version: number; historical: boolean; signalId: string | null };
export async function taskMergeRows(task: WorkflowTask, data: MergeWindow[], history: () => Promise<WorkflowTask[]>) {
  const result: TaskMerge[] = [];
  let prior: WorkflowTask[] | undefined;
  for (const v of data) {
    const link = v.links.find(l => l.id === task.id);
    if (!link || task.deletedAt || task.version < link.version || task.loopWork?.withdrawn) continue;
    const current = sameOrigin(task,v);
    if (task.version !== link.version) {
      prior ??= await history();
      const archived = prior.filter(p => p.id === link.id && p.version === link.version);
      if (archived.length !== 1 || !sameOrigin(archived[0],v) ||
          task.pageUrl !== archived[0].pageUrl || task.siteDomain !== archived[0].siteDomain ||
          task.country !== archived[0].country || task.language !== archived[0].language ||
          task.keyword !== archived[0].keyword || task.loopWork?.group !== archived[0].loopWork?.group) continue;
    } else if (!current) continue;
    result.push({ window:v, version:link.version, historical: !current, signalId:link.signalId });
  }
  return result;
}
