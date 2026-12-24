import { reservations } from "../../../scripts/seo-loop/cluster-workflow.cjs";
import { clusterKind, type Disposition } from "../cluster-disposition";
import { agendaKind } from "../editorial-agenda";
import { prisma } from "../prisma";
import { shiftDay } from "../seo-date-range";
import type { WorkflowPlan, WorkflowTask } from "../seo-workflow";

type Row = {kind:string;recordId:string;version:number;weekStart:string;payload:unknown};

// A single read sees both Monday buckets, the editorial version and the
// independent waitlist at the same instant. Never read a draft as a plan.
export function projectReservations(start:string, rows:Row[], now=new Date()) {
  function records<T>(kind:string) {
    return rows.filter(r=>r.kind===kind).map(r=>{
      const p=r.payload as {id?:string;weekStart?:string;start?:string;week?:string;version?:number;revision?:number};
      const key=kind===agendaKind?p.start:kind===clusterKind?p.week:p.id;
      if(key!==r.recordId || (kind===clusterKind?p.revision:p.version)!==r.version ||
        (kind===agendaKind||kind===clusterKind?r.recordId:p.weekStart)!==r.weekStart)
        throw Error("invalid_workflow_row");
      return r.payload as T;
    });
  }
  const plans=records<WorkflowPlan>("plan").filter(p=>["scheduled","reviewed"].includes(p.status) &&
    p.targets && "executionRange" in p.targets && p.targets.executionRange.start===start);
  const agendas=records<{start:string;version:number}>(agendaKind);
  const wait=records<Disposition>(clusterKind);
  if(plans.length!==1 || agendas.length!==1 || agendas[0].start!==start || wait.length>1) return null;
  return reservations(start,plans[0],agendas[0].version,records<WorkflowTask>("task"),
    wait[0]??{week:start,revision:0,digest:null,waitlist:[]},now);
}
export async function loadClusterReservations(start:string) {
  const rows=await prisma.seoWorkflowRecord.findMany({
    where:{OR:[
      {kind:{in:["plan","task"]},weekStart:{in:[shiftDay(start,-4),shiftDay(start,3)]}},
      {kind:{in:[agendaKind,clusterKind]},recordId:start},
    ]},
    select:{kind:true,recordId:true,weekStart:true,version:true,payload:true}
  });
  return projectReservations(start,rows);
}
