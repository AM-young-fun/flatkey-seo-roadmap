import { GROWTH_COLLECTION_POLICY,assertGrowthCollectionManifest,type GrowthCollectionState } from "./growth-collection";
import { assertGrowthDiscoveryManifest,type GrowthDiscoveryState } from "./growth-discovery";
import { discoveryMarkets } from "./seo-discovery-scope";
// Always read the original four ledgers, including unsettled historical charges.
export const periodDiscoveryIds=(periodKey:string)=>["US","JP","ES","BR"].map(country=>`period_${periodKey}_${country}`);
export function growthPeriodCanAdvance(state:GrowthCollectionState|null,run:{id:string;status:string}|null,labs:(GrowthDiscoveryState|null)[],now=new Date()){
 if(!state)return false;assertGrowthCollectionManifest(state.manifest);
 const m=state.manifest,a=state.approval;
 if(m.scopePolicy!==GROWTH_COLLECTION_POLICY||!a||a.actor!=="human"||a.manifestHash!==m.hash||a.maxCostMicros!==m.maxCostMicros||!m.targets.length||Date.parse(m.periodDueAt)>now.getTime())return false;
 if(m.queries.length&&(!run||run.id!==state.runId||run.status!=="COMPLETED"))return false;
 const ids=periodDiscoveryIds(state.id);
 if(labs.some(s=>!s||!ids.includes(s.id))||new Set(labs.map(s=>s?.id)).size!==labs.length)return false;
 const required=new Set(discoveryMarkets.map(([country])=>`period_${state.id}_${country}`));
 for(const lab of labs){
  if(!lab || lab.manifest.id!==lab.id || lab.manifest.periodKey!==state.id)return false;
  assertGrowthDiscoveryManifest(lab.manifest);
  // No new approval or page is required for an inactive, unstarted locale.
  if(!required.has(lab.id)&&!lab.pages.length)continue;
  if(lab.approval?.actor!=="human"||lab.approval.hash!==lab.manifest.hash||lab.approval.maxCostMicros!==lab.manifest.maxCostMicros
    ||lab.manifest.maxPages!==1||lab.pages.length!==1||lab.pages[0].status!=="SAVED"||lab.nextPage!==1
    ||!["COMPLETE","APPROVED_PAGE_LIMIT_REACHED"].includes(lab.reason))return false;
  required.delete(lab.id);
 }
 return required.size===0;
}
