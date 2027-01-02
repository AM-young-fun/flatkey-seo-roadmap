import { seoToday, workWeekDateRange } from "./seo-date-range";
import { editorialSlots, JP_FROM } from "../../scripts/lib/flatkey-task-scope.cjs";
import { isSeoWorkday } from "./seo-workday";
import type { WorkflowTask } from "./seo-workflow";

export const HOTSPOT_EXTRA = "authorized_hotspot_extra";
export const WEEKLY_GROWTH_EXTRA = "authorized_weekly_growth_extra";
export const UNCENSORED_EXTRA = "authorized_uncensored_extra";
export const UNCENSORED_TOPIC_ID = "cmx8ojqqu0001l208e272no5g";
export const UNCENSORED_DAILY_LIMIT = 2;
export const WEEKLY_GROWTH_DELIVERY_LIMIT = 3;
export const WEEKLY_GROWTH_NEW_PAGE_LIMIT = 2;

export function isSeoExtraCapacity(value: unknown) {
  return value === HOTSPOT_EXTRA || value === WEEKLY_GROWTH_EXTRA || value === UNCENSORED_EXTRA;
}

export function seoExtraCapacityProblem(tasks: WorkflowTask[], scheduledIds: ReadonlySet<string>, newIds: ReadonlySet<string>) {
  for(const t of tasks){
    if(t.siteDomain!=="flatkey.ai"||t.kind!=="blog"||t.deletedAt||!isSeoExtraCapacity(t.capacityClass)||!newIds.has(t.id)||!scheduledIds.has(t.id))continue;
    const date=new Date(t.dueAt);
    if(seoToday(date)<"2026-12-21")continue;
    const active=tasks.filter(row=>row.siteDomain==="flatkey.ai"&&row.kind==="blog"&&!row.deletedAt&&scheduledIds.has(row.id)&&
      isSeoExtraCapacity(row.capacityClass)&&seoToday(new Date(row.dueAt))===seoToday(date));
    // These are plan-backed extra tasks only. Rapid orders have a separate
    // ledger lane and do not reserve one of the six planned opportunities.
    const day=seoToday(date);
    const marketLimit=day<JP_FROM ? 2 : editorialSlots(workWeekDateRange(day).start)
      .filter(s=>s.date===day&&s.country===t.country&&s.lane==="extra").length;
    if(!isSeoWorkday(date)||active.length>6||active.filter(row=>row.country===t.country).length>marketLimit)return "当天该语言的名额、原词或目标页已占用。";
  }
  const uncensored = tasks.filter(task => scheduledIds.has(task.id) && !task.deletedAt && task.capacityClass === UNCENSORED_EXTRA);
  const uncensoredByDay = new Map<string, number>();
  for (const task of uncensored) {
    const day = seoToday(new Date(task.dueAt));
    uncensoredByDay.set(day, (uncensoredByDay.get(day) ?? 0) + 1);
  }
  for (const task of uncensored) {
    if (!newIds.has(task.id)) continue;
    const date = new Date(task.dueAt);
    if (!isSeoWorkday(date)) return "Uncensored 加推只在项目工作日排期";
    if (task.siteDomain==="flatkey.ai" && seoToday(date)>="2026-12-21")continue;
    if ((uncensoredByDay.get(seoToday(date)) ?? 0) > UNCENSORED_DAILY_LIMIT) return "当日 Uncensored 加推已达到两篇上限";
  }
  // Growth boosts also keep their narrower weekly restrictions.
  const scheduled = tasks.filter(task => scheduledIds.has(task.id) && !task.deletedAt && task.capacityClass === WEEKLY_GROWTH_EXTRA)
    .map(task => ({ task, day: seoToday(new Date(task.dueAt)) }));
  for (const { task, day } of scheduled) {
    if (!newIds.has(task.id)) continue;
    const week = workWeekDateRange(day);
    const inWeek = scheduled.filter(other => other.day >= week.start && other.day <= week.end);
    if (inWeek.filter(other => other.day === day).length > 1) return "当日额外交付已有一个上涨加推任务";
    if (inWeek.length > WEEKLY_GROWTH_DELIVERY_LIMIT) return "当前北京时间业务周的上涨加推已达到三项上限";
    if (inWeek.filter(other => other.task.kind === "blog").length > WEEKLY_GROWTH_NEW_PAGE_LIMIT) return "当前北京时间业务周的上涨加推已达到两篇新增博客上限";
    if (inWeek.some(other => other.task.topicId !== task.topicId)) return "当前北京时间业务周已经有一个上涨加推话题";
  }
  return null;
}
