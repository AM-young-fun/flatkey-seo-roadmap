import { z } from "zod";
import { acquisitionComparisonRanges, latestClosedLa7DayRange, seoToday, shiftDay } from "./seo-date-range";
import { growthWebsitePageUrl } from "./growth-live-page";
import { GROWTH_LANGUAGES } from "./seo-growth-markets";

export const WEEKLY_GROWTH_REVIEW_STAGE = "WEEKLY_GROWTH_REVIEW";
export const WEEKLY_GROWTH_SOURCE_TIMEZONE = "America/Los_Angeles";

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.enum(["GA4", "GSC"]);

export const weeklyGrowthReviewSchema = z.object({
  siteDomain: z.literal("flatkey.ai"),
  currentEnd: z.iso.date(),
  coverage: z.array(z.object({
    source,
    days: z.array(z.iso.date()).length(14),
    observedAt: z.iso.datetime({ offset: true }),
    artifact: z.string().trim().min(1).max(2000),
    sha256: sha,
  }).strict()).min(1).max(2),
  pages: z.array(z.object({
    url: z.url().max(2000),
    topicId: z.string().trim().min(1).max(160),
    country: z.string().regex(/^(?:ALL|[A-Z]{2})$/),
    language: z.enum(GROWTH_LANGUAGES),
    source,
    metric: z.enum(["sessions", "clicks"]),
    previous: z.number().int().nonnegative(),
    current: z.number().int().nonnegative(),
  }).strict()).max(100),
}).strict();

export type WeeklyGrowthReview = z.infer<typeof weeklyGrowthReviewSchema>;

export function weeklyGrowthReviewWindow(review: WeeklyGrowthReview) {
  return {
    start: shiftDay(review.currentEnd, -6),
    end: review.currentEnd,
    previousStart: shiftDay(review.currentEnd, -13),
    previousEnd: shiftDay(review.currentEnd, -7),
    timezone: WEEKLY_GROWTH_SOURCE_TIMEZONE,
  };
}

type Run = {
  id: string;
  stage: string;
  scheduledFor: string;
  startedAt: string;
  completedAt: string | null;
  status: string;
};

export function weeklyGrowthReviewProblem(run: Run, review: WeeklyGrowthReview) {
  const scheduled = new Date(run.scheduledFor);
  const startedAt = Date.parse(run.startedAt);
  const completedAt = run.completedAt ? Date.parse(run.completedAt) : NaN;
  if (run.stage !== WEEKLY_GROWTH_REVIEW_STAGE || !Number.isFinite(scheduled.getTime())
    || run.id !== `${WEEKLY_GROWTH_REVIEW_STAGE}:${scheduled.toISOString()}`
    || !["completed", "partial"].includes(run.status)
    || !(scheduled.getTime() <= startedAt && startedAt <= completedAt)) {
    return "增长证据必须写入原周四复盘的已完成或部分完成回执";
  }
  const scheduledDay = seoToday(scheduled);
  if (new Date(scheduledDay + "T00:00:00Z").getUTCDay() !== 4) return "增长证据必须对应北京时间周四的原运行日";
  const latest = acquisitionComparisonRanges(latestClosedLa7DayRange(scheduled).end).week.current;
  if (review.currentEnd > latest.end || new Date(review.currentEnd + "T00:00:00Z").getUTCDay() !== 3) {
    return "增长证据只能使用开工前结束的两个洛杉矶完整周";
  }

  const covered = new Set<string>();
  const { previousStart } = weeklyGrowthReviewWindow(review);
  const expectedDays = Array.from({ length: 14 }, (_, index) => shiftDay(previousStart, index));
  for (const coverage of review.coverage) {
    const observedAt = Date.parse(coverage.observedAt);
    if (covered.has(coverage.source) || coverage.days.some((day, index) => day !== expectedDays[index])
      || !(observedAt <= completedAt)
      || review.currentEnd >= new Intl.DateTimeFormat("en-CA", { timeZone: WEEKLY_GROWTH_SOURCE_TIMEZONE }).format(new Date(observedAt))) return "增长证据需要同一来源连续十四个完整统计日及实际取数回执";
    covered.add(coverage.source);
  }

  const seen = new Set<string>();
  for (const row of review.pages) {
    const url = growthWebsitePageUrl(row.url, review.siteDomain);
    if (!url || url !== row.url || new URL(url).search || !covered.has(row.source)
      || (row.source === "GA4" ? row.metric !== "sessions" : row.metric !== "clicks")) {
      return "增长证据须为本站规范页的自然会话或最终网页搜索点击";
    }
    const key = JSON.stringify([url, row.country, row.source]);
    if (seen.has(key)) return "同一来源的相同页面与市场只能保留一条增长贡献";
    seen.add(key);
  }
  return null;
}
