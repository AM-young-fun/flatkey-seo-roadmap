import "server-only";
import { prisma } from "@/lib/prisma";
import { buildGrowthHotspotView, type HotspotPlan } from "@/lib/growth-hotspots";
import { loadGrowthStrategy } from "./growth-strategy";
import { loadWorkflowSnapshot } from "./seo-workflow";
import type { loadDashboardPlans } from "./growth-workspace";

export async function loadGrowthHotspotView(localPreview = false, now = new Date(), mode: "weekly" | "topics" = "weekly",
  history?: ReturnType<typeof loadWorkflowSnapshot>, sharedPlans?: ReturnType<typeof loadDashboardPlans>,
  sharedStrategy?: ReturnType<typeof loadGrowthStrategy>) {
  const [strategy, workflow, planRows] = await Promise.all([
    sharedStrategy ?? loadGrowthStrategy(localPreview), history ?? loadWorkflowSnapshot({ allHistory: true }, localPreview),
    localPreview ? Promise.resolve([]) : sharedPlans ?? prisma.seoWorkflowRecord.findMany({ where: { kind: "plan", status: { in: ["scheduled", "reviewed"] } }, select: { recordId: true, status: true, payload: true } }),
  ]);
  const plans: HotspotPlan[] = planRows.flatMap(row => {
    const plan = row.payload as Record<string, unknown>;
    return plan.id === row.recordId && plan.status === row.status && Array.isArray(plan.taskIds) && plan.taskIds.every(id => typeof id === "string") ? [{ id: row.recordId, status: row.status, taskIds: plan.taskIds as string[] }] : [];
  });
  if (localPreview && workflow.plan) plans.push(workflow.plan);
  return buildGrowthHotspotView(strategy, workflow, plans, now, mode === "topics" ? "topics" : true);
}

export async function loadSavedHotspotTopics(topicIds: string[], localPreview = false) {
  if (!topicIds.length || (localPreview && !process.env.DATABASE_URL)) return [];
  return prisma.topic.findMany({
    where: { id: { in: topicIds }, active: true },
    select: { id: true, text: true, sites: { select: { siteDomain: true } } },
  });
}
