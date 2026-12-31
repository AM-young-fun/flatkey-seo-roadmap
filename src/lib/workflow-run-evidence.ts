import { workflowRunEvidenceAppendSchema, workflowRunSchema, type WorkflowRun } from "./seo-workflow";
import { WorkflowError, workflowHash, type WorkflowActor } from "./seo-workflow-state";

// A post-run audit is separate from execution. Construct from the stored run;
// clients cannot submit any execution field or change a previous supplement.
export function prepareRunEvidenceAppend(input: unknown, previous: WorkflowRun | undefined, now = new Date(), actor: WorkflowActor = "collector") {
  const request = workflowRunEvidenceAppendSchema.parse(input);
  if (!previous || previous.id !== request.runId) throw new WorkflowError("run_not_found", "Original run not found.", 404);
  if (previous.stage !== "WEEKLY_GROWTH_REVIEW" || !previous.weeklyGrowthReview ||
      previous.id !== `WEEKLY_GROWTH_REVIEW:${previous.scheduledFor}`) {
    throw new WorkflowError("run_evidence_scope", "Evidence supplements are limited to the original weekly growth review.");
  }
  if (previous.status !== "completed" || !previous.completedAt) throw new WorkflowError("run_not_completed", "Evidence supplements require a completed original run.");
  if (previous.version !== request.expectedVersion) throw new WorkflowError("version_conflict", "Read the latest original run before appending evidence.");
  const prior = previous.evidenceSupplements ?? [];
  if (prior.some(item => item.id === request.supplement.id)) throw new WorkflowError("run_evidence_exists", "This supplement already exists; read its original receipt.");
  if (prior.length >= 100) throw new WorkflowError("run_evidence_limit", "The original run has reached its evidence supplement limit.");
  const factTimes = [request.supplement.observedAt, ...request.supplement.evidence.map(item => item.observedAt)];
  if (factTimes.some(time => Date.parse(time) > now.getTime()) || request.supplement.evidence.some(item => Date.parse(item.observedAt) > Date.parse(request.supplement.observedAt))) {
    throw new WorkflowError("future_evidence", "Evidence timestamps must precede the supplement and server receipt.");
  }
  const supplement = { ...request.supplement, baseVersion: previous.version, recordedAt: now.toISOString(), recordedBy: actor,
    status: request.supplement.checks.every(check => check.status === "verified") ? "verified" as const : "not_verified" as const };
  const seen = new Set(previous.evidence.map(workflowHash));
  const evidence = [...previous.evidence];
  for (const item of supplement.evidence) if (!seen.has(workflowHash(item))) { evidence.push(item); seen.add(workflowHash(item)); }
  const record: WorkflowRun = { ...previous, evidence, evidenceSupplements: [...prior, supplement],
    version: previous.version + 1, updatedAt: now.toISOString() };
  const { version, recordedAt, updatedAt, ...fields } = record;
  void version; void recordedAt; void updatedAt;
  workflowRunSchema.parse(fields);
  return { request, record, key: `run:${previous.id}` };
}
