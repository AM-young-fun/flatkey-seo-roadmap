import type { ClusterPlan } from "../../src/lib/cluster-week";
import type { WorkflowTask, WorkflowPlan } from "../../src/lib/seo-workflow";
import type { Disposition } from "../../src/lib/cluster-disposition";
export const sitePolicies: Record<string, {mode:"primary"|"content"|"monitor";daily:number|null;weekly:number|null;links:number;safetyReview?:boolean}>;
export function exactPage(value:string,siteDomain:string):string|null;
export function reservations(start:string, plan:WorkflowPlan, agendaVersion:number, tasks:WorkflowTask[],
  disposition:Disposition|{week:string;revision:0;digest:null;waitlist:[]}, now?:Date):ClusterPlan;
