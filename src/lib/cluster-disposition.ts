import { createHash } from "node:crypto";
import { z } from "zod";
import { weekTemplate } from "../../scripts/lib/flatkey-task-scope.cjs";
import { seoToday, shiftDay, workWeekDateRange } from "./seo-date-range";
import type { WorkflowTask, WorkflowPlan } from "./seo-workflow";
import { WorkflowError } from "./seo-workflow-state";

export const clusterKind = "cluster_waitlist_v1";
const sha = (s:string) => createHash("sha256").update(s).digest("hex");
const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,199}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const hosts = ["rackrate.org","modelfit.cc","rougecue.org"] as const;
const row = z.strictObject({
  id, version:z.int().positive(), dueAt:z.iso.datetime({offset:true}), sourceHash:digest,
  action:z.enum(["waitlist","research","preserve"]),
  slot:z.strictObject({date:z.iso.date().nullable(),index:z.int().positive().max(3)}).nullable(),
  checks:z.array(z.string().regex(/^[a-z0-9-]{1,64}$/)).max(64)
});
const site = z.strictObject({
  siteDomain:z.enum(hosts), target:z.int().nonnegative(), daily:z.literal(3).nullable(),
  weekly:z.literal(2).nullable(), vacant:z.int().nonnegative(), rows:z.array(row).max(500)
});
export const clusterInput = z.strictObject({
  proposal:z.strictObject({
    schema:z.literal("cluster-adjustment-v1"), day:z.iso.date(), week:z.iso.date(), planId:id,
    version:z.int().positive(), agendaVersion:z.int().positive(), agendaSha256:digest, calendarSha256:digest,
    sites:z.array(site).length(3), claimAllowed:z.literal(false), releaseAllowed:z.literal(false), digest
  }),
  expectedRevision:z.int().nonnegative(),expectedPlanDigest:digest
});
export const claimId = (id:string) => "task-claim:"+sha(id).slice(0,24);
export const conflict = ():never => { throw new WorkflowError("cluster_plan_changed","请刷新后再保存。",409); };
export type Disposition = {week:string,revision:number,digest:string,waitlist:string[]};
export function receipt(week:string,saved?:Disposition) {
  return {storage:"database",week,revision:saved?.revision??0,digest:saved?.digest??null,
    waitlist:saved?.waitlist??[],claimAllowed:false,releaseAllowed:false};
}

// Recompute daily overflow independently from the canonical plan. The caller cannot
// name arbitrary tasks to remove, change the original timestamps or promote a candidate.
export function prepareDisposition(input:z.infer<typeof clusterInput>, plan:WorkflowPlan,
  tasks:WorkflowTask[], agendaVersion:number, liveDigest:string, busy:Set<string>, now:Date):Disposition {
  const {digest,...p}=input.proposal;
  const {dates,end}=weekTemplate(p.week);
  if (p.day!==seoToday(now) || shiftDay(workWeekDateRange(p.day).start,7)!==p.week ||
      sha(JSON.stringify(p))!==digest || input.expectedPlanDigest!==liveDigest ||
      p.planId!==plan.id || p.version!==plan.version || p.agendaVersion!==agendaVersion ||
      !["scheduled","reviewed"].includes(plan.status) || !plan.targets || !("executionRange" in plan.targets) ||
      plan.targets.executionRange.start!==p.week || plan.targets.executionRange.end!==end ||
      new Set(plan.taskIds).size!==plan.taskIds.length) conflict();
  const byId=new Map(tasks.filter(t=>!t.deletedAt).map(t=>[t.id,t]));
  const originals=plan.taskIds.map(i=>byId.get(i)??conflict());
  const waitlist:string[]=[];
  for(const host of hosts){
    const s=p.sites.find(x=>x.siteDomain===host)??conflict();
    const weekly=host==="rougecue.org", target=weekly?(dates.length?2:0):dates.length*3;
    const source=originals.filter(t=>t.siteDomain===host);
    if(s.rows.length!==source.length || new Set(s.rows.map(r=>r.id)).size!==source.length ||
        s.target!==target || s.daily!==(weekly?null:3) || s.weekly!==(weekly?2:null)) conflict();
    const counts=new Map<string,number>();
    const ordered=source.sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt)||a.id.localeCompare(b.id));
    for(const t of ordered){
      const r=s.rows.find(x=>x.id===t.id)??conflict();
      const date=seoToday(new Date(t.dueAt));
      if(!dates.includes(date)||t.version!==r.version||t.dueAt!==r.dueAt||
         !["landing","blog","cluster","optimization","tool","guide","comparison"].includes(t.kind)) conflict();
      const key=weekly?p.week:date, n=(counts.get(key)??0)+1;
      counts.set(key,n);
      const over=n>(weekly?2:3);
      if(over){
        if(r.action!=="waitlist" || r.slot || !["planned","researching","ready"].includes(t.status) ||
            t.draftStartedAt || t.contentVersion || t.artifactUrl || t.codeSource || t.progress?.length ||
            busy.has(claimId(t.id))) conflict();
        waitlist.push(t.id);
      } else if(r.action==="waitlist" || r.slot?.index!==n || r.slot.date!==(weekly?null:date)) conflict();
    }
    const filled=[...counts.values()].reduce((sum,n)=>sum+Math.min(n,weekly?2:3),0);
    if(s.vacant!==target-filled || (source.length>filled && filled<target)) conflict();
  }
  if(!waitlist.length) conflict();
  return {week:p.week,revision:input.expectedRevision+1,digest,waitlist:waitlist.sort()};
}
