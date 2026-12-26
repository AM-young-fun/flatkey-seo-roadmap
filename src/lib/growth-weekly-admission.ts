import type { GrowthDirection, GrowthDriver, GrowthStrategy } from "./growth-strategy";
import { assertGrowthDirectionScope, growthHash } from "./growth-strategy";
import { growthWebsitePageUrl } from "./growth-live-page";
import { completeHotspotTaskResearch } from "./growth-hotspot-admission";
import { seoToday, shiftDay, weeklyReportRange, workWeekDateRange } from "./seo-date-range";
import type { SeoDigest } from "./seo-digest";
import { weeklyGrowthReviewProblem, weeklyGrowthReviewWindow } from "./weekly-growth-review";
import { hasMaintenanceIntentReview } from "./seo-published-maintenance";
import { isSeoWorkday } from "./seo-workday";
import { automaticPageRoute, automaticTaskPolicy, type WorkflowRun, type WorkflowTask } from "./seo-workflow";

export type WeeklyGrowthReport = Pick<SeoDigest, "id" | "hash" | "kind" | "date" | "generatedAt" | "growthSnapshot"> & Partial<Pick<SeoDigest, "pagePerformance">>;
export type WeeklyGrowthEvidence = WeeklyGrowthReport | { kind: "review"; run: WorkflowRun };
type DriverIdentity = Pick<GrowthDriver, "url" | "country" | "source" | "metric" | "topicId" | "previous" | "current" | "window">;
const driverKey = (driver: DriverIdentity) => JSON.stringify([
  driver.url, driver.country, driver.source, driver.metric, driver.topicId,
  driver.previous, driver.current, driver.window.start, driver.window.end, driver.window.previousStart, driver.window.previousEnd, driver.window.timezone,
]);

type ArticleAnchor = Pick<WorkflowTask, "siteDomain" | "topicId" | "pageUrl">;
export function flatkeyBlogSourceUrl(value: string) {
  const url = growthWebsitePageUrl(value, "flatkey.ai");
  if (!url || automaticPageRoute(url, "flatkey.ai") !== "blog") return null;
  const path = new URL(url).pathname;
  const match = path.match(/^\/(en|es|pt|ja)\/blog\/(.+)$/);
  return match ? "https://flatkey.ai/"+match[1]+"/blog/"+match[2] :
    "https://flatkey.ai/blog/" + path.split("/").at(-1);
}

function archivedArticleGrowth(driver: GrowthDriver, task: WorkflowTask, anchors: readonly ArticleAnchor[], report: WeeklyGrowthReport, week: ReturnType<typeof weeklyReportRange>) {
  if (task.siteDomain !== "flatkey.ai" || driver.country !== "ALL" || driver.topicId !== task.topicId) return false;
  const contributor = growthWebsitePageUrl(driver.url, task.siteDomain);
  // Flatkey's localized blog routes use the same CMS article slug as the source.
  const source = contributor && flatkeyBlogSourceUrl(contributor);
  if (!source || !anchors.some(anchor => anchor.siteDomain === task.siteDomain && anchor.topicId === task.topicId
    && anchor.pageUrl && flatkeyBlogSourceUrl(anchor.pageUrl) === source)) return false;
  const previousEnd = shiftDay(week.start, -1);
  return report.pagePerformance?.some(ranking => {
    const summary = ranking.flatkey;
    if (ranking.source !== driver.source || ranking.metric !== driver.metric || !summary || summary.periodDays !== 7
      || summary.date !== week.end || summary.previousDate !== previousEnd
      || summary.comparisonDates?.length !== 7 || !summary.comparisonDates.every((date, index) => date === shiftDay(week.start, index))) return false;
    return summary.modules.find(module => module.id === "blog")?.pages.some(row => row.site === task.siteDomain
      && growthWebsitePageUrl(row.url, task.siteDomain) === contributor && row.timezone === driver.window.timezone
      && row.previousDate === previousEnd && row.comparisonReason === null
      && row.previous === driver.previous && row.value === driver.current);
  }) ?? false;
}

export function weeklyGrowthReportProblem(direction: GrowthDirection, task: WorkflowTask, report: WeeklyGrowthReport | null, now: Date, publishedAnchors: readonly ArticleAnchor[] = []) {
  if (!direction.weeklyGrowth || !("reportId" in direction.weeklyGrowth) || !report || report.kind !== "weekly" || report.id !== direction.weeklyGrowth.reportId || report.hash !== direction.weeklyGrowth.reportHash
    || !Number.isFinite(Date.parse(report.generatedAt)) || Date.parse(report.generatedAt) > now.getTime()) {
    return "缺少该版本的真实已保存周报，请引用原周报ID和内容指纹";
  }
  const week = weeklyReportRange(report.date);
  const eligible = (driver: GrowthDriver) =>
    driver.topicId && (driver.source === "GA4" && driver.metric === "sessions" || driver.source === "GSC" && driver.metric === "clicks")
    && driver.current > driver.previous && driver.window.timezone === "America/Los_Angeles"
    && driver.window.start === week.start && driver.window.end === week.end
    && driver.window.previousStart === shiftDay(week.start, -7) && driver.window.previousEnd === shiftDay(week.start, -1);
  const positive = new Set((report.growthSnapshot?.directions ?? []).flatMap(row => row.drivers ?? []).filter(eligible).map(driverKey));
  const anchors = task.kind === "optimization" ? [task] : publishedAnchors;
  if (!direction.drivers.length || direction.drivers.some(driver => !eligible(driver)
    || !positive.has(driverKey(driver)) && !archivedArticleGrowth(driver, task, anchors, report, week))) {
    return "加推须引用同一周报内实际上涨的自然会话或点击及同口径周期";
  }
  if (!direction.drivers.some(driver => driver.topicId === task.topicId && growthWebsitePageUrl(driver.url, task.siteDomain))) {
    return "原优化页须属于周报增长贡献对应的站点和话题";
  }
  if (!direction.evidence.some(item => item.source === "demand" && Number.isFinite(Date.parse(item.observedAt)) && Date.parse(item.observedAt) <= now.getTime())) {
    return "加推方向须补齐独立需求持续性证据";
  }
  return null;
}

function reviewedGrowthProblem(direction: GrowthDirection, task: WorkflowTask, run: WorkflowRun, now: Date) {
  const ref = direction.weeklyGrowth, review = run.weeklyGrowthReview;
  if (!ref || !("reviewRunId" in ref) || !review || ref.reviewRunId !== run.id || ref.reviewVersion !== run.version
    || ref.reviewHash !== growthHash(run) || !run.completedAt || Date.parse(run.completedAt) > now.getTime()) {
    return "缺少该版本的真实已保存增长复盘，请引用原回执编号、版本和内容指纹";
  }
  const problem = weeklyGrowthReviewProblem(run, review);
  if (problem) return problem;
  const window = weeklyGrowthReviewWindow(review);
  const key = (row: DriverIdentity & { language: string }) => JSON.stringify([driverKey(row), row.language]);
  const positive = new Set(review.pages.filter(row => row.current > row.previous).map(row => key({ ...row, window })));
  if (!direction.drivers.length || direction.drivers.some(driver => !positive.has(key(driver)))) {
    return "加推须引用同一增长复盘内实际上涨的自然会话或点击及同口径周期";
  }
  if (task.siteDomain !== review.siteDomain || !direction.drivers.some(driver => driver.topicId === task.topicId)) {
    return "原任务须属于增长复盘中贡献上涨的站点和话题";
  }
  if (!direction.evidence.some(item => item.source === "demand" && Number.isFinite(Date.parse(item.observedAt)) && Date.parse(item.observedAt) <= now.getTime())) {
    return "加推方向须补齐独立需求持续性证据";
  }
  return null;
}

export function weeklyGrowthDeliveryWeek(evidence: WeeklyGrowthEvidence) {
  // The review can use an older closed comparison if the latest source was
  // late. Its delivery week still follows the original Thursday trigger.
  const friday = evidence.kind === "review" ? shiftDay(seoToday(new Date(evidence.run.scheduledFor)), 1)
    : shiftDay(weeklyReportRange(evidence.date).end, 2);
  return workWeekDateRange(friday);
}

export function weeklyGrowthTaskProblem(state: GrowthStrategy, task: WorkflowTask, evidence: WeeklyGrowthEvidence | null, now: Date, publishedAnchors: readonly ArticleAnchor[] = []) {
  const direction = state.directions.find(row => row.id === task.directionId);
  if (!direction || task.weeklyGrowthRevision !== direction.revision || !direction.taskIds.includes(task.id)) return "原内容任务须关联本次确切上涨加推方向版本";
  const kind = task.kind;
  if (kind !== "optimization" && kind !== "blog") return "上涨加推只支持原页优化和同话题新增博客";
  try { assertGrowthDirectionScope(state, task, now); }
  catch { return "当前已批准方向未覆盖该任务的站点、原话题、国家语种、交付类型或有效期"; }
  if (!evidence) return direction.weeklyGrowth && "reviewRunId" in direction.weeklyGrowth
    ? "缺少确切版本的生产增长复盘回执" : "缺少该版本的真实已保存周报，请引用原周报ID和内容指纹";
  const evidenceProblem = evidence.kind === "review" ? reviewedGrowthProblem(direction, task, evidence.run, now)
    : weeklyGrowthReportProblem(direction, task, evidence, now, publishedAnchors);
  if (evidenceProblem) return evidenceProblem;
  const due = new Date(task.dueAt), date = seoToday(due), range = weeklyGrowthDeliveryWeek(evidence);
  if (date < range.start || date > range.end || due.getTime() <= now.getTime() || !isSeoWorkday(due)
    || Date.parse(direction.expiresAt) < due.getTime()
    || !direction.decision?.scope.some(scope => scope.site === task.siteDomain && scope.topicId === task.topicId && scope.country === task.country && scope.language === task.language && scope.kinds.includes(kind) && Date.parse(scope.validUntil) >= due.getTime())) {
    return evidence.kind === "review"
      ? "沿原交付日进入周四复盘后的北京时间周五至周四工作日，并在方向有效期内完成"
      : "沿原交付日进入周报后的北京时间周五至周四工作日，并在方向有效期内完成";
  }
  if (!growthWebsitePageUrl(task.pageUrl, task.siteDomain)) return "加推须沿本站原优化页或拟新增博客执行";
  if (kind === "blog" && automaticTaskPolicy(task) !== "auto_blog") return "新增加推须使用本站的正式博客发布路由";
  if (!hasMaintenanceIntentReview(task) || !completeHotspotTaskResearch(task, now) || (task.research?.businessValue ?? 0) <= 0) return "须先完成页面意图、真实商业承接、当地SERP和去重研究";
  return null;
}
