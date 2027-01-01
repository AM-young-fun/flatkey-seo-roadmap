import { shiftDay } from "./seo-date-range";
import type { GrowthGoals } from "./seo-signals";
import type { Evidence } from "./library-overview";

type Point = Pick<GrowthGoals["readings"][number], "start" | "end" | "value" | "quality">;
const distance = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

export function goalProgress(plan: GrowthGoals, evidence: Evidence, latestClosed: string) {
  const target = plan.months[plan.months.length - 1];
  // Stop advancing the two windows at the deadline, even after the next daily import.
  const cutoff = latestClosed < target.end ? latestClosed : target.end;
  const today = shiftDay(latestClosed, 1);
  const month = plan.months.find(m => m.end >= today) ?? target;
  const weekly = new Map<string, Point>();
  const users = new Map<string, Point>();
  for (const {metric, start, end, value, quality} of plan.readings) {
    if (end <= cutoff) (metric === "organicSessions" ? weekly : users).set(end,{start,end,value,quality});
  }
  // Reuse exact verified GA4 intervals. Do not fill a missing week with a partial sum.
  for (const period of evidence.periods) {
    if (!period.organicSessions || period.end > cutoff || period.start !== shiftDay(period.end,-6) ||
        period.end < shiftDay(plan.start,-14)) continue;
    const { start, end } = period;
    if (weekly.get(end)?.quality !== "observed") {
      weekly.set(end, {start, end, value: period.organicSessions.value, quality:"observed"});
    }
  }
  function latest(map: Map<string, Point>) {
    return [...map.values()].sort((a,b) => b.end.localeCompare(a.end))[0] ?? null;
  }
  const traffic = latest(weekly);
  const acquired = latest(users);
  const priorTraffic = traffic && weekly.get(shiftDay(traffic.end,-7));
  const remaining = Math.max(0, distance(cutoff, target.end));
  const days = distance(shiftDay(plan.start,-1),target.end);
  const previousMonth = plan.months.filter(m=>m.end<month.end).at(-1);
  const monthBase = previousMonth?.end ?? shiftDay(plan.start,-1);
  // Pace is a planning reference, not a forecast. Never use stale observations as today's balance.
  const fresh = acquired && acquired.end === cutoff;
  const planned = fresh && cutoff >= monthBase ? Math.round((previousMonth?.newUsers ?? 0) +
    (month.newUsers - (previousMonth?.newUsers ?? 0)) * distance(monthBase,cutoff) / distance(monthBase,month.end)) : null;
  const needed = fresh && remaining > 0 ? Math.ceil(Math.max(0,target.newUsers-acquired.value)/remaining) : null;
  return {
    start: plan.start, deadline: target.end, cutoff, today, days, remaining: Math.min(days,remaining),
    month, target, planned, needed, traffic, acquired, priorTraffic:priorTraffic ?? null,
    milestones: plan.months.map(m=>({...m, sessionsAtEnd: weekly.get(m.end) ?? null, usersAtEnd: users.get(m.end) ?? null})),
  };
}
export type GoalProgress = ReturnType<typeof goalProgress>;
