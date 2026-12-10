import type { WorkflowTask } from "./seo-workflow";

// Evidence-only updates preserve every delivery/admission field. They must not
// turn an existing, uncommitted legacy review into a new scheduling request.
export function appendsTaskEvidence(task: WorkflowTask, original: WorkflowTask) {
  const annotations = new Set(["evidence", "nextAction", "version", "recordedAt", "updatedAt"]);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const keys = new Set([...Object.keys(task), ...Object.keys(original)]);
  if ([...keys].some(key => !annotations.has(key) && !same(
    task[key as keyof WorkflowTask], original[key as keyof WorkflowTask],
  ))) return false;
  return task.nextAction.startsWith(original.nextAction)
    && original.evidence.every(item => task.evidence.some(candidate => same(item, candidate)));
}

