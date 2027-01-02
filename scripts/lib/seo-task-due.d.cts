import type { WorkflowSnapshot, WorkflowTask } from "../../src/lib/seo-workflow";

export function scopesForTask(task: WorkflowTask): string | undefined;
export function dueTasks(snapshot: WorkflowSnapshot, scope: string, now?: Date): {
  asOf: string;
  candidates: { task: WorkflowTask; disposition: "continue" | "diagnose"; overdue: boolean; reason: string }[];
};
