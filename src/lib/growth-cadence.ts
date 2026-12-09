import { GROWTH_COLLECTION_POLICY,assertGrowthCollectionManifest,type GrowthCollectionState } from "./growth-collection";
import { assertGrowthDiscoveryManifest,type GrowthDiscoveryState } from "./growth-discovery";
export const periodDiscoveryIds=(periodKey:string)=>["US","JP","ES","BR"].map(country=>`period_${periodKey}_${country}`);
export function growthPeriodCanAdvance(state:GrowthCollectionState|null,run:{id:string;status:string}|null,labs:(GrowthDiscoveryState|null)[],now=new Date()){
 if(!state)return false;assertGrowthCollectionManifest(state.manifest);
 const m=state.manifest,a=state.approval;
 if(m.scopePolicy!==GROWTH_COLLECTION_POLICY||!a||a.actor!=="human"||a.manifestHash!==m.hash||a.maxCostMicros!==m.maxCostMicros||!m.targets.length||Date.parse(m.periodDueAt)>now.getTime())return false;
 if(m.queries.length&&(!run||run.id!==state.runId||run.status!=="COMPLETED"))return false;
 const ids=periodDiscoveryIds(state.id);
 return labs.length===4&&ids.every(id=>{const s=labs.find(x=>x?.id===id);if(!s)return false;assertGrowthDiscoveryManifest(s.manifest);return s.manifest.periodKey===state.id&&s.approval?.actor==="human"&&s.approval.hash===s.manifest.hash&&s.approval.maxCostMicros===s.manifest.maxCostMicros&&s.manifest.maxPages===1&&s.pages.length===1&&s.pages[0].status==="SAVED"&&s.nextPage===1&&["COMPLETE","APPROVED_PAGE_LIMIT_REACHED"].includes(s.reason);});
}
