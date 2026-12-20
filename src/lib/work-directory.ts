import type { ReviewSnapshot } from "./flatkey-editorial";
import { channels, type Backlink } from "./backlink-types";
import { currentStatus, statusLabels } from "./backlink-status";
import { classify, countryCode } from "./keyword-topics";
import { editorialTaskType, workTaskTypes } from "./seo-workflow-list";
import { day, firstWeek, menuWeeks, period, safeHref, searchRows, shift } from "./weekly-board";

type Association = { business: string; country: string; keyword: string };
export type DirectoryRow = Association & {
  id: string; name: string; keywords: string[]; topic: string; intent: string;
  action: string; status: string; done: boolean; date: string; original: string;
  carried: boolean; href: string; source?: string; url?: string; locale?: string;
  queryLanguage?: string; archived?: boolean; publishedUrl?: string; associations?: Association[];
};
export type DirectoryData = {
  view: "work" | "backlinks"; rows: DirectoryRow[]; total: number; menu: string[];
  current: string; planWeek: string; warnings: string[];
};

function publicUrl(raw?: string) {
  const link = safeHref(raw);
  if (!link) return;
  const url = new URL(link);
  return url.origin + url.pathname;
}

export function validDirectoryWeek(value: string, now = new Date()) {
  return value === "all" || value === "past" ||
    (/^\d{4}-\d\d-\d\d$/.test(value) && value >= "2000-01-01" && day(value) === value &&
      new Date(value).getUTCDay() === 5 && value <= shift(friday(day(now)), 730));
}

function friday(date: string) {
  return shift(date, -((new Date(date).getUTCDay() + 2) % 7));
}

function archiveWeek(value: string) {
  return value !== "all" && value !== "past" && value < firstWeek;
}

function menu(current: string, dates: string[], selected: string) {
  const valid = dates.filter(Boolean).sort();
  const weeks = menuWeeks(current, valid.at(-1) || "", selected);
  // Only list historical Fridays that actually have records, plus a requested empty week.
  const historical = new Set(valid.filter(d => d < firstWeek).map(friday));
  if (archiveWeek(selected)) historical.add(selected);
  return [...new Set(["past", ...[...historical].sort(), ...weeks])];
}

function scope(planWeek: string, now: Date) {
  const p = period(planWeek, now);
  // Reuse weekly completion and carry rules. Pre-cutoff weeks are immutable
  // slices of the original archive. All-time contains each original only once.
  if (planWeek === "all") return { ...p, start: "past", end: "9999-12-31" };
  if (archiveWeek(planWeek)) return { ...p, start: "past", end: shift(planWeek, 6) };
  return p;
}

const taskLabels = new Map(workTaskTypes.map(t => [t.value, t.label]));
const termKey = (country: string, query: string) => JSON.stringify([country, query]);
const businessKey = (business?: string) =>
  business === "CLOUD_GPU" ? "GPU" : business === "FLATKEY_API" ? "API" : business;

export function workDirectory(snapshot: ReviewSnapshot, topics: ReadonlyMap<string, string>,
  planWeek = "all", now = new Date()): DirectoryData {
  const window = scope(planWeek, now);
  const eligible = snapshot.tasks.filter(t => t.siteDomain === "flatkey.ai" && !t.deletedAt &&
    !t.loopWork?.withdrawn && t.channel !== "product" && t.channel !== "github" && t.kind !== "promotion");
  const tasks = new Map(eligible.map(t => [t.id, t]));
  // Match the library's country + verbatim query identity. Conflicting labels
  // stay unresolved instead of depending on whichever task was read last.
  const terms = new Map<string, { topics: Map<string, string>; businesses: Set<string> }>();
  for (const t of eligible) {
    if (!t.keyword?.trim()) continue;
    const key = termKey(t.country || "?", t.keyword);
    const term = terms.get(key) ?? { topics: new Map<string, string>(), businesses: new Set<string>() };
    if (t.topicId && topics.has(t.topicId)) term.topics.set(t.topicId, topics.get(t.topicId)!);
    const business = businessKey(t.business);
    if (business) term.businesses.add(business);
    terms.set(key, term);
  }
  const effects = new Map<string, string>();
  for (const o of snapshot.optimizations) if (o.siteDomain === "flatkey.ai") {
    for (const days of [7, 14, 28]) effects.set(o.id + "-" + days, o.taskId);
  }
  const rows: DirectoryRow[] = [];
  const dates = eligible.map(t => day(t.dueAt));
  // A withdrawn or deleted original cannot produce a new follow-up task.
  const optimizations = snapshot.optimizations.filter(o => tasks.has(o.taskId));
  for (const r of searchRows({ ...snapshot, tasks: eligible, optimizations }, window).keywords) {
    if (archiveWeek(planWeek) && r.original < planWeek) continue;
    const taskId = r.kind === "effect" ? effects.get(r.id) : r.id;
    const task = taskId ? tasks.get(taskId) : undefined;
    const keyword = (r.kind === "effect" ? r.name : r.keyword) || "";
    const country = r.country && r.country !== "待核" ? countryCode(r.country) : "?";
    const term = terms.get(termKey(country, keyword));
    const savedTopic = term?.topics.size ? term.topics.size > 1 ? "多话题待核" : [...term.topics.values()][0] :
      task?.topicId && (!keyword || keyword === task.keyword) ? topics.get(task.topicId) : undefined;
    const business = term?.businesses.size ? term.businesses.size > 1 ? "分类待核" : [...term.businesses][0] :
      businessKey(task?.business);
    const labels = classify(keyword, savedTopic, business);
    const action = r.kind !== "effect" && task && (task.loopWork || task.workClass)
      ? taskLabels.get(editorialTaskType(task)) || r.action : r.action;
    if (r.kind === "effect") dates.push(r.original);
    rows.push({
      id: r.id, name: task?.title || r.name, keyword, keywords: keyword.trim() ? [keyword] : [],
      country, business: labels.category, topic: labels.topic, intent: labels.intent, action,
      status: r.status, done: r.level === "done", archived: r.level === "archived",
      date: r.date, original: r.original, carried: r.carried, queryLanguage: r.queryLanguage,
      locale: r.locale, url: publicUrl(r.url),
      href: taskId ? "/work/" + encodeURIComponent(taskId) + "?planWeek=" + planWeek : "",
    });
  }
  return { view: "work", rows, total: rows.length, menu: menu(window.current, dates, planWeek),
    current: window.current, planWeek, warnings: [] };
}

function linkAssociation(t: Backlink, keyword: string): Association {
  const business = t.category === "gpu" ? "GPU" :
    t.category === "gateway" || t.category === "token" ? "API" :
    /\/(?:compute|gpus?)(?:\/|$)/i.test(publicUrl(t.targetUrl) || "") ? "GPU" :
    classify(keyword, undefined, undefined).category;
  return { country: t.market || "?", business, keyword };
}

export function backlinkDirectory(items: Backlink[], planWeek = "all", now = new Date()): DirectoryData {
  const window = scope(planWeek, now);
  const dates: string[] = [], rows: DirectoryRow[] = [];
  const seen = new Set<string>();
  for (const t of items) {
    // An ID represents one ledger record. Do not collapse separate markets or
    // distinct placements just because they cite the same publisher.
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const events = t.history.map(e => day(e.at));
    const live = day(t.publication?.date);
    const original = [...events, day(t.watch?.submittedAt), live].filter(Boolean).sort()[0] || day(t.nextDate);
    dates.push(original);
    if (planWeek !== "all" && (!original || original > window.end || (planWeek !== "past" && original < planWeek))) continue;
    const keywords = [...new Set([t.keyword, ...(t.relatedKeywords || [])].filter(k => k?.trim()))];
    const associations = (keywords.length ? keywords : [""]).map(k => linkAssociation(t, k));
    const primary = associations[0];
    const labels = classify(primary.keyword, undefined, primary.business);
    const status = currentStatus(t).key;
    const done = status === "live";
    rows.push({
      id: t.id, name: t.name, ...primary, keywords, associations, topic: labels.topic,
      intent: labels.intent, action: channels[t.channel], status: statusLabels[status], done,
      archived: ["closed", "rejected", "bounced"].includes(status),
      date: (done && live) || original, original, carried: false, source: publicUrl(t.sourceUrl),
      url: publicUrl(t.targetUrl), publishedUrl: done ? publicUrl(t.publication?.url) : undefined,
      href: "/backlinks?view=all&taskId=" + encodeURIComponent(t.id),
    });
  }
  return { view: "backlinks", rows, total: rows.length, menu: menu(window.current, dates, planWeek),
    current: window.current, planWeek, warnings: [] };
}
