import { category, managed } from "../../scripts/lib/flatkey-task-scope.cjs";
import type { WorkflowTask, WorkflowPublication } from "./seo-workflow";

// The original status and any verified delivery stay intact. Only its
// outstanding work is cancelled, using the same explicit marker as task due.
export function userCancelled(task: Pick<WorkflowTask, "siteDomain" | "title">) {
  return task.siteDomain === "flatkey.ai" && /【用户已取消】/u.test(task.title);
}

// A pending rewrite still points to an existing page. Draft approval alone
// cannot turn a new article or tool into a public destination.
export function pendingNewPage(task: WorkflowTask) {
  return managed(task) && Boolean(task.pageUrl) && !("pageFollowUp" in task && task.pageFollowUp) && !task.maintenance?.refresh &&
    (category(task)==="new" || task.kind==="landing") &&
    !["published","verified","observing"].includes(task.status);
}

export function currentPublication(task: WorkflowTask, publications: WorkflowPublication[], now=Date.now()) {
  return publications.some(p=>p.siteDomain===task.siteDomain && p.taskId===task.id && p.pageUrl===task.pageUrl &&
    ["published","verified"].includes(p.status) && Date.parse(p.publishedAt)<=now);
}

// A fragment or tracking parameter does not turn a planned page into a preview.
export function samePage(url: string | null | undefined, page: string | null | undefined) {
  if (!url || !page) return false;
  try {
    const a=new URL(url), b=new URL(page);
    return a.origin===b.origin && a.pathname.replace(/\/$/,"")===b.pathname.replace(/\/$/,"");
  } catch {return url===page;}
}
