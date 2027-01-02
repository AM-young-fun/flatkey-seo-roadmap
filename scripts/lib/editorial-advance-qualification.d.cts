import type {Order} from "./flatkey-weekly.cjs";
export type AdvanceQualification={subjectHash:string;sourceHash:string;date:string;checkedAt:string;reviewer:string;author:string;
 reviewHash:string;evidenceHash:string;proposalHash:string;version:number;claimAllowed:false;releaseAllowed:false};
export function qualification(order:Order,review:{checkedAt:string;reviewer:string;author:string;reviewHash:string;evidenceHash:string;proposalHash:string},version:number):AdvanceQualification;
export function futureQualified(order:Order,now?:Date):boolean;
export function subject(order:Order):string;
