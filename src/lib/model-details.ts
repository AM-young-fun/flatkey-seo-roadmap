import { rangeDays, type AnalyticsObservation } from "./seo-analytics";
import { shiftDay, type DateRange } from "./seo-date-range";
import { completeGscReports, gscDate, gscPeriodEnd, gscPoint } from "./seo-page-effects";
import { matchesModelSearch, type ModelEvidence, type ModelSearch, type ModelQuality } from "./seo-signals";
import type { PlatformPanel } from "./platform-snapshot";
import { publicPath } from "./retirement-view";
import type { WorkflowPublication, WorkflowSnapshot, WorkflowTask } from "./seo-workflow";

import { localizedPath, type RegressionRelease, type RegressionWindow } from "./model-regression";

const site = "https://flatkey.ai";
const route = /^\/(?:(zh|es|pt|fr|ja|id|ru|de|vi)\/)?models\/[a-zA-Z0-9_-][a-zA-Z0-9_.~-]*$/;
const languages: Record<string, string> = { en: "en-US", zh: "zh-CN", es: "es-ES", pt: "pt-BR", de: "de-DE", ja: "ja-JP", fr: "fr-FR", id: "id-ID", ru: "ru-RU", vi: "vi-VN" };
export const periods = [7, 14, 28] as const;
type Workflow = Pick<WorkflowSnapshot, "tasks" | "publications" | "optimizations" | "approvals">;
type Progress = "review" | "unknown" | "pending" | "active" | "blocked" | "published" | "verified";
type Change = { id: string; version: string; publishedAt: string; day: string; summary: string | null };
type ModelPage = {
  quality?: {
    listed: boolean;
    originalTaskId?: string;
    check?: {checkedAt?: string; issues: string[]};
    revision?: ModelQuality["revisions"][number];
  };
  path: string;
  historical?: boolean;
  language: string;
  progress: Progress;
  taskId: string | null;
  change: Change | null;
  prior: { change: Change; workbench?: ModelEvidence["releases"][number] }[];
  verified: boolean;
  workbench?: ModelEvidence["releases"][number];
  review?: ModelEvidence["reviews"][number];
  otherDays: string[];
  traffic: "monitor" | "visibility" | "verify_coverage" | null;
  views: number | null;
  clicks: number | null;
  impressions: number | null;
};

function matches(language: string, locale: string | null) {
  return locale === language || locale === languages[language];
}

function verifiedRelease(p: WorkflowPublication, now: Date) {
  const check = p.liveCheck;
  return p.status === "verified" && !!p.verifiedAt && !!p.verificationRecordedAt && !!check && check.httpStatus === 200 &&
    check.canonicalUrl === p.pageUrl && check.language === p.language && check.contentVersion === p.contentVersion &&
    check.contentMatched && check.linksChecked && !!check.sourceReceipt?.trim() && !!check.evidence?.length &&
    !!p.evidence?.length && [check.checkedAt, p.verifiedAt, p.verificationRecordedAt].every(t =>
      Date.parse(t) >= Date.parse(p.publishedAt) && Date.parse(t) <= now.getTime());
}

function changeSummary(p: WorkflowPublication, workflow: Workflow) {
  const descriptions = workflow.optimizations
    .filter(o => o.siteDomain === p.siteDomain && o.pageUrl === p.pageUrl && o.language === p.language && o.taskId === p.taskId)
    .flatMap(o => o.changes.filter(c => c.publicationId === p.id && c.contentVersion === p.contentVersion && c.evidence.length)
      .map(c => c.description));
  if (descriptions.length === 1) return descriptions[0];
  const item = workflow.approvals.find(a => a.id === p.approvalId && a.siteDomain === p.siteDomain)?.items
    .find(i => i.id === p.approvalItemId && i.taskId === p.taskId && i.pageUrl === p.pageUrl &&
      i.language === p.language && i.contentVersion === p.contentVersion && i.operation === "update");
  return item?.changeSummary ?? null;
}

function progress(task: WorkflowTask | undefined): Progress {
  if (!task) return "unknown";
  if (task.status === "planned" || task.status === "ready") return "pending";
  if (task.status === "blocked" || task.status === "failed") return "blocked";
  if (["published", "verified", "observing"].includes(task.status)) return "unknown";
  return "active";
}

function count(x: unknown) {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
}

export function modelPages(panel: PlatformPanel | null, inventory: string[], workflow: Workflow | null, now: Date, evidence: ModelEvidence[] = [], registrations: RegressionRelease[] = [], quality?: ModelQuality) {
  const pages = new Map<string, ModelPage>();
  function add(input: unknown, row?: Record<string, unknown>) {
    const path = publicPath(input);
    const match = route.exec(path);
    if (!match || path.endsWith("/models/prompts") || path.includes("..") || pages.has(path)) return;
    const language = match[1] || "en";
    if (row && row.language !== language) return;
    const phase = row?.phase;
    const traffic = phase === "monitor" || phase === "visibility" || phase === "verify_coverage" ? phase : null;
    const url = site + path;
    const tasks = workflow?.tasks.filter(t => t.siteDomain === "flatkey.ai" && t.pageUrl === url &&
      (t.kind === "optimization" || t.loopWork?.group === "models") && !t.loopWork?.withdrawn &&
      (!t.language || matches(language, t.language))) ?? [];
    const task = tasks.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    const releases = workflow?.publications.filter(p => p.siteDomain === "flatkey.ai" && p.pageUrl === url &&
      matches(language, p.language) && ["published", "verified"].includes(p.status) &&
      !!p.contentVersion?.trim() && Date.parse(p.publishedAt) <= now.getTime())
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)) ?? [];
    const latest = releases.find(p => p.kind === "optimization");
    const conflict = latest && releases.some(p => p.id !== latest.id && Date.parse(p.publishedAt) === Date.parse(latest.publishedAt));
    const verified = !!latest && !conflict && verifiedRelease(latest, now);
    const describe = (p: WorkflowPublication) => ({
      id: p.id, version: p.contentVersion, publishedAt: p.publishedAt,
      day: gscDate(new Date(p.publishedAt)), summary: workflow ? changeSummary(p, workflow) : null,
    });
    const change = latest && !conflict ? describe(latest) : null;
    const prior = releases.filter(p => p !== latest && p.kind === "optimization" && verifiedRelease(p, now) &&
      !releases.some(other => other.id !== p.id && Date.parse(other.publishedAt) === Date.parse(p.publishedAt)))
      .map(p => ({ change: describe(p) }));
    const newerTask = task && latest && task.id !== latest.taskId && Date.parse(task.updatedAt) > Date.parse(latest.publishedAt);
    const state = progress(task);
    const current = change && !(newerTask && state !== "unknown") ? verified ? "verified" : "published" : state;
    pages.set(path, {
      path, language, progress: current, taskId: task?.id ?? latest?.taskId ?? null, change, verified, prior,
      otherDays: releases.filter(p => p !== latest).map(p => gscDate(new Date(p.publishedAt))),
      traffic, views: count(row?.views), clicks: count(row?.clicks), impressions: count(row?.impressions),
    });
  }
  for (const item of Array.isArray(panel?.rows) ? panel.rows : []) {
    const row = item as Record<string, unknown>;
    if (row.kind === "model") add(row.path, row);
  }
  for (const url of inventory) add(url);
  if (quality && Date.parse(quality.observedAt) <= +now) {
    const listed = new Set(quality.inventory.flatMap(([slug, locales]) => locales.map(l => localizedPath(slug, l))));
    const checks = new Map<string, NonNullable<NonNullable<ModelPage["quality"]>["check"]>>(
      quality.checks.map(c => [localizedPath(c.model, c.locale), c]));
    const findings = new Map(quality.findings?.map(c => [localizedPath(c.model, c.locale), c.issues]));
    for (const [slug, ls] of quality.reviewed ?? []) {
      for (const locale of ls) {
        const path = localizedPath(slug, locale);
        checks.set(path, { issues: findings.get(path) ?? [] });
      }
    }
    const revisions = new Map(quality.revisions.map(v => [v.model, v]));
    const tasks = new Map(workflow?.tasks.map(t => [t.id, t]));
    const linked = new Map((quality.actions ?? []).flatMap(action => {
      const task = tasks.get(action.taskId);
      if (task?.siteDomain !== "flatkey.ai" || task.pageUrl !== site + localizedPath(action.model, "en") ||
          task.deletedAt || task.loopWork?.group !== "models" ||
          !task.loopWork.signals.some(s => s.id === action.actionId && s.reportId === action.reportId)) return [];
      return [[action.model, action.taskId] as const];
    }));
    for (const path of [...listed, ...checks.keys()]) add(path);
    for (const page of pages.values()) {
      const slug = page.path.split("/").at(-1)!;
      page.quality = { listed: listed.has(page.path), check: checks.get(page.path), revision: revisions.get(slug),
        originalTaskId: linked.get(slug) };
    }
  }
  for (const release of workflow?.publications ?? []) {
    if (release.siteDomain !== "flatkey.ai" || release.kind !== "optimization" || !verifiedRelease(release, now)) continue;
    const path = publicPath(release.pageUrl);
    if (pages.has(path) || !matches(route.exec(path)?.[1] || "en", release.language)) continue;
    add(path);
    const extra = pages.get(path);
    if (extra) extra.historical = true;
  }
  function register(page: ModelPage, change: Change, taskId: string, workbench?: ModelPage["workbench"]) {
    const current = page.change;
    if (current && Date.parse(current.publishedAt) >= Date.parse(change.publishedAt)) {
      if (current.version === change.version && current.publishedAt === change.publishedAt) return;
      page.prior.push({ change, workbench });
      page.otherDays.push(change.day);
      return;
    }
    if (current) {
      page.otherDays.push(current.day);
      if (page.verified) page.prior.push({ change: current, workbench: page.workbench });
    }
    page.workbench = workbench;
    if (page.review && Date.parse(page.review.checkedAt) <= Date.parse(change.publishedAt)) delete page.review;
    page.taskId = taskId;
    page.change = change;
    page.verified = true;
    page.progress = page.review ? "review" : "verified";
  }
  // Evidence is joined only to explicitly checked language URLs. Retain the
  // original media observation anchor when a later workbench check overlaps.
  for (const report of evidence) {
    for (const item of [...report.releases, ...report.reviews]) {
      for (const locale of item.locales) {
        if (Date.parse(item.checkedAt) > now.getTime()) continue;
        const path = (locale === "en" ? "" : "/" + locale) + item.path;
        // Do not lose exact archived checks when a URL is missing from the current lists.
        if (!pages.has(path)) {
          add(path);
          const archived = pages.get(path);
          if (archived) archived.historical = true;
        }
        const page = pages.get(path);
        if (!page || page.language !== locale) continue;
        if ("gaps" in item) {
          if (page.review && page.review.checkedAt >= item.checkedAt) continue;
          if (page.change && page.change.publishedAt >= item.checkedAt) continue;
          page.review = item;
          page.taskId = item.taskId;
          page.progress = "review";
          continue;
        }
        const { release } = item;
        register(page, { id: String(release.run), version: release.version, publishedAt: release.publishedAt,
          day: gscDate(new Date(release.publishedAt)), summary: null }, item.taskId, item);
      }
    }
  }
  for (const r of registrations) {
    if (Date.parse(r.checkedAt) > now.getTime()) continue;
    for (const locale of r.locales) {
      const path = localizedPath(r.model, locale);
      add(path);
      const page = pages.get(path);
      if (page) register(page, { id: r.actionId, version: r.version, publishedAt: r.publishedAt,
        day: gscDate(new Date(r.publishedAt)), summary: null }, r.taskId);
    }
  }
  for (const page of pages.values()) {
    page.prior.sort((a, b) => Date.parse(b.change.publishedAt) - Date.parse(a.change.publishedAt));
  }
  return [...pages.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function modelSearchDates(pages: ModelPage[], now: Date, includeHistory = false) {
  const dates = new Set<string>();
  const end = gscPeriodEnd(now);
  for (const page of pages) {
    const versions = includeHistory ? [...page.prior] : [];
    if (page.verified && page.change) versions.push({ change: page.change, workbench: page.workbench });
    for (const { change, workbench } of versions) {
      const day = workbench ? gscDate(new Date(workbench.baseline.publishedAt)) : change.day;
      for (const date of rangeDays({ start: shiftDay(day, -28), end: shiftDay(day, 28) })) {
        if (date !== day && date <= end) dates.add(date);
      }
    }
  }
  return [...dates].sort();
}

type NativeWindow = ModelSearch["windows"][number] | RegressionWindow;

export function modelEffects(pages: ModelPage[], observations: AnalyticsObservation[], now: Date,
  nativeReports: ModelSearch[] = [], evidence: ModelEvidence[] = [], recurring: RegressionWindow[] = []) {
  const byLaunch = new Map(recurring.filter(w => Date.parse(w.observedAt) <= now.getTime())
    .map(w => [[w.model, w.launch, w.days].join("/"), w]));
  const sources = nativeReports.flatMap(report => {
    const anchor = evidence.find(item => item.day === report.evidenceDay);
    if (!anchor || Date.parse(report.observedAt) > now.getTime() || !matchesModelSearch(report, anchor)) return [];
    return [{ releases: new Set(anchor.releases.map(item => item.proof + item.taskId)), windows: report.windows }];
  });
  const end = gscPeriodEnd(now);
  const reports = completeGscReports(observations, "flatkey.ai", "all", { start: "2000-01-01", end }, now)
    .filter(r => r.property === "sc-domain:flatkey.ai");
  const byDay = new Map(reports.map(r => [r.date, { ...r, rows: r.rows.filter(p => p.url.startsWith(site + "/") && route.test(p.url.slice(site.length))) }]));
  return pages.map(page => {
    const slug = page.path.split("/").at(-1);
    const allDays = [...page.otherDays, ...(page.change ? [page.change.day] : [])];
    function compare(range: DateRange, native?: NativeWindow["before"]) {
      const gaps = { missing: [] as string[], incomplete: [] as string[], pending: [] as string[] };
      let clicks = 0, impressions = 0, weightedPosition = 0, ranked = 0;
      for (const date of rangeDays(range)) {
        if (date > end) { gaps.pending.push(date); continue; }
        const report = byDay.get(date);
        if (!report) { gaps.missing.push(date); continue; }
        const point = gscPoint(report, site + page.path);
        if (!point) { gaps.incomplete.push(date); continue; }
        if (point.position != null) {
          weightedPosition += point.position * point.impressions;
          ranked += point.impressions;
        }
        clicks += point.clicks;
        impressions += point.impressions;
      }
      const complete = Object.values(gaps).every(list => !list.length);
      const row = native?.rows.find(item => item.path === page.path);
      const conflict = !!row && (row.clicks < clicks || row.impressions < impressions ||
        row.impressions - row.clicks < impressions - clicks ||
        (complete && (row.clicks !== clicks || row.impressions !== impressions)));
      const daily = complete ? { clicks, impressions } : null;
      const totals = conflict ? null : row ? { clicks: row.clicks, impressions: row.impressions } : daily;
      const position = row ? ("position" in row ? Number(row.position) : null) :
        complete && ranked && ranked === impressions ? weightedPosition / ranked : null;
      return { ...range, totals, position: totals ? position : null, gaps, conflict, native: !!row, absent: !!native && !row };
    }
    function measure(launch: string, days: number, others: string[], window?: NativeWindow) {
      const before = compare({ start: shiftDay(launch, -days), end: shiftDay(launch, -1) }, window?.before);
      const after = compare({ start: shiftDay(launch, 1), end: shiftDay(launch, days) }, window?.after);
      const overlap = others.filter(d => d >= before.start && d <= after.end);
      return { days, before, after, overlap };
    }
    function version(change: Change, workbench?: ModelPage["workbench"]) {
      const windows = workbench ? sources.flatMap(source =>
        source.releases.has(workbench.proof + workbench.taskId) ? source.windows : []) : [];
      const day = workbench ? gscDate(new Date(workbench.baseline.publishedAt)) : change.day;
      const others = [...allDays];
      others.splice(others.indexOf(change.day), 1);
      const effects = periods.map(days => measure(day, days, day === change.day ? others : [...others, change.day],
        workbench ? windows.find(w => w.days === days && w.launch === day && w.cohort === workbench.cohort) :
          byLaunch.get([slug, day, days].join("/"))));
      const latestEffects = day === change.day ? [] : periods.flatMap(days => {
        const window = windows.find(w => w.days === days && w.launch === change.day && w.cohort === "all");
        return window ? [measure(change.day, days, [day, ...others], window)] : [];
      });
      return { effects, latestEffects };
    }
    const history = page.prior.map(v => ({ ...v, ...version(v.change, v.workbench) }));
    const current = page.verified && page.change ? version(page.change, page.workbench) : { effects: [], latestEffects: [] };
    return { ...page, history, ...current };
  });
}

export type ModelDetail = ReturnType<typeof modelEffects>[number];
export type ModelDetails = {
  qualityAt?: string;
  inventoryAt?: string;
  pages: ModelDetail[];
  snapshot: string | null;
  window: DateRange | null;
  unavailable: ("gap" | "noInventory" | "noWorkflow" | "noSearch")[];
};
