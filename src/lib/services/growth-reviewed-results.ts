import "server-only";
import { prisma } from "@/lib/prisma";
import { correctedPeriod, correctedRun, originalHash } from "@/lib/growth-cost-review";
import { GrowthCollectionError } from "@/lib/growth-collection";
import {
  reviewedErrorCode, reviewedPageCount, reviewedPageSize, reviewedResultRows, reviewedTargetsPage,
} from "@/lib/growth-reviewed-results";
import { readGrowthCollection } from "@/lib/services/growth-collection";

/** One saved primary run. No task polling, normalization replay or provider requests. */
export async function loadGrowthReviewedResults(page: number) {
  const [state, run] = await Promise.all([
    readGrowthCollection(correctedPeriod),
    prisma.serpMonitorRun.findUnique({ where: { id: correctedRun }, select: {
      id: true, periodKey: true, scope: true, cohortHash: true, queryCount: true, targetCount: true,
      estimatedCostMicros: true, reservedCostMicros: true, actualCostMicros: true, connectionVersion: true, configJson: true,
      status: true, startedAt: true, completedAt: true, errorCode: true,
    } }),
  ]);
  if (!run) throw new GrowthCollectionError("reviewed_results_mismatch", "reviewed_results_mismatch", 409);
  const { queries, targets, paidIds } = reviewedTargetsPage(state, run, page);
  const tasks = await prisma.serpMonitorTask.findMany({
    where: { runId: correctedRun, queryKey: { in: queries.map(q => q.key) } },
    take: queries.length,
    select: {
      id: true, runId: true, queryKey: true, keyword: true, region: true, state: true, errorCode: true,
      submittedAt: true, lastPolledAt: true, checkedAt: true, costMicros: true, providerTaskId: true,
      requestJson: true, targetsJson: true, normalizedJson: true,
    },
  });
  // Never spread the DB records. Task/provider IDs and configuration stay internal.
  return { periodKey: correctedPeriod, manifestHash: originalHash, page, pageSize: reviewedPageSize,
    pageCount: reviewedPageCount, paidRequests: 0,
    run: { id: run.id, periodKey: run.periodKey, scope: run.scope, cohortHash: run.cohortHash,
      queryCount: run.queryCount, targetCount: run.targetCount, status: run.status,
      reservedCostMicros: run.reservedCostMicros, actualCostMicros: run.actualCostMicros,
      startedAt: run.startedAt, completedAt: run.completedAt, errorCode: reviewedErrorCode(run.errorCode) },
    rows: reviewedResultRows(queries, targets, tasks, paidIds) };
}
