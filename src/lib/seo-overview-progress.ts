import { seoToday, shiftDay, workWeekDateRange } from "./seo-date-range";
import { automaticPageRoute, isContentWorkBoardTask, isExecutableWorkflowPlan, type WorkflowSnapshot } from "./seo-workflow";
import { workTaskStatus } from "./seo-workflow-list";
import type { RecentPublishedPage } from "./seo-digest-recent-pages";

export function overviewTaskProgress(workflow: Pick<WorkflowSnapshot, "tasks" | "approvals" | "publications">, plans: WorkflowSnapshot["plan"][], now: Date) {
  const end = seoToday(now), start = shiftDay(end, -6);
  const scheduled = new Set(plans.flatMap(plan => plan && isExecutableWorkflowPlan(plan.status) ? plan.taskIds : []));
  const rows = Array.from({ length: 7 }, (_, index) => ({
    date: shiftDay(start, index), due: 0, complete: 0, inProgress: 0, scheduled: 0, blocked: 0,
  }));
  const byDay = new Map(rows.map(row => [row.date, row]));
  for (const task of workflow.tasks) {
    const dueAt = new Date(task.dueAt);
    if (!scheduled.has(task.id) || task.deletedAt || !isContentWorkBoardTask(task) || !(dueAt.getTime() <= now.getTime())) continue;
    const day = byDay.get(seoToday(dueAt));
    if (!day) continue;
    day.due++;
    switch (workTaskStatus(task, workflow)) {
      case "completed": day.complete++; break;
      case "failed":
      case "rejected": day.blocked++; break;
      case "scheduled": day.scheduled++; break;
      default: day.inProgress++;
    }
  }
  return {
    start, end, rows,
    due: rows.reduce((total, row) => total + row.due, 0),
    complete: rows.reduce((total, row) => total + row.complete, 0),
    inProgress: rows.reduce((total, row) => total + row.inProgress, 0),
    scheduled: rows.reduce((total, row) => total + row.scheduled, 0),
    blocked: rows.reduce((total, row) => total + row.blocked, 0),
  };
}

export function overviewRecentEffects(pages: RecentPublishedPage[], start: string, end: string) {
  const hasSearchPair = (page: RecentPublishedPage) => Boolean(page.before && page.latest);
  const hasSessionPair = (page: RecentPublishedPage) => Boolean(page.beforeVisits && page.latestVisits);
  const pairCount = (page: RecentPublishedPage) => Number(hasSearchPair(page)) + Number(hasSessionPair(page));
  const sorted = [...pages].sort((a, b) => pairCount(b) - pairCount(a) || b.day.localeCompare(a.day) || a.url.localeCompare(b.url));
  const shown = sorted.slice(0, 8);
  for (const hasPair of [hasSearchPair, hasSessionPair]) {
    if (shown.some(hasPair)) continue;
    const replacement = sorted.find(hasPair);
    if (replacement) shown[shown.length - 1] = replacement;
  }
  return { start, end, total: pages.length, comparable: pages.filter(hasSearchPair).length,
    comparableVisits: pages.filter(hasSessionPair).length, pages: shown };
}

export type OverviewProgress = {
  work: ReturnType<typeof overviewTaskProgress> | null;
  effects: ReturnType<typeof overviewRecentEffects> | null;
};

export function weeklyDelivery(workflow: Pick<WorkflowSnapshot, "tasks" | "publications">, now: Date) {
  const thisWeek = workWeekDateRange(seoToday(now));
  const weeks = new Map(Array.from({ length: 9 }, (_, index) => {
    const range = workWeekDateRange(shiftDay(thisWeek.start, -7 * index));
    return [range.start, { ...range, inProgress: index === 0, blog: new Set<string>(), landing: new Set<string>() }] as const;
  }));
  const tasks = new Map(workflow.tasks.map(task => [task.id, task]));
  for (const page of workflow.publications) {
    if (page.status !== "verified" || !page.liveCheck || !page.verifiedAt || Date.parse(page.verifiedAt) > now.getTime()) continue;
    const week = weeks.get(workWeekDateRange(seoToday(new Date(page.publishedAt))).start);
    if (!week) continue;
    const task = tasks.get(page.taskId);
    if (["source_blog", "translation", "backfill_translation"].includes(page.kind)
      || page.kind === "optimization" && automaticPageRoute(page.pageUrl, page.siteDomain) === "blog") {
      week.blog.add(page.pageUrl);
    } else if (page.kind === "landing" || ["cluster", "optimization"].includes(page.kind) && task?.pageType === "landing") {
      week.landing.add(page.pageUrl);
    }
  }
  return [...weeks.values()].map(week => ({ ...week, blog: week.blog.size, landing: week.landing.size }));
}

export type WeeklyDelivery = ReturnType<typeof weeklyDelivery>;
