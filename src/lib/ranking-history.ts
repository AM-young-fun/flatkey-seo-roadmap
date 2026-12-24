import {reconcileRankings, wordKey, type RankingCheck} from "./ranking-reconciliation";
import {rankingOverview, type RankingOverview} from "./ranking-overview";
import type {summarizeSavedRankings} from "./saved-ranking-coverage";
import {shiftDay} from "./seo-date-range";

type Discovery = ReturnType<typeof summarizeSavedRankings>;
export type DatedCheck = { periodKey:string; check:RankingCheck };
export type RankingPeriod = {
  periodKey:string; collectedAt:string|null; markets:string[]; combined:boolean;
  results:RankingOverview|null;
};
export type RankingTimeline = { periods:RankingPeriod[]; historyUnavailable:boolean };

export function priorPeriods(latest:string) {
  const keys:string[]=[];
  for (let date=shiftDay(latest,-14); date>="2026-10-20" && keys.length<11; date=shiftDay(date,-14))
    keys.unshift(date);
  return keys;
}

export function rankingPeriod(discovery:Discovery, results:RankingOverview|null, combined:boolean):RankingPeriod {
  const available=discovery.countries.filter(c=>c.rawDistinctKeywords!==null);
  const collectedAt=available.flatMap(c=>c.collectedAt?[c.collectedAt]:[]).sort().at(-1)??null;
  return {periodKey:discovery.periodKey,collectedAt,markets:available.map(c=>c.country),combined,results};
}

// Replay saved checks as they stood for each original period. A later hit or
// miss must never rewrite an earlier snapshot, even for a late Labs collection.
export function historicalRankings(discoveries:Discovery[], observations:DatedCheck[], now:Date) {
  return discoveries.map(discovery=>{
    if(!discovery.availableCountryCount)return rankingPeriod(discovery,null,false);
    const end=Date.parse(shiftDay(discovery.periodKey,14)+"T00:00:00+08:00");
    const last=new Map<string,RankingCheck>();
    for(const {periodKey,check} of observations) {
      if(periodKey>discovery.periodKey || !check.captured || !check.checkedAt || !(Date.parse(check.checkedAt)<end))continue;
      const key=check.country+":"+wordKey(check.keyword), previous=last.get(key);
      if(!previous || Date.parse(previous.checkedAt!)<Date.parse(check.checkedAt))last.set(key,check);
    }
    const report=reconcileRankings({checks:[...last.values()],discovery,memberships:[],inventory:[],
      workflow:{},generatedAt:now.toISOString()});
    return rankingPeriod(discovery,rankingOverview(report),last.size>0);
  });
}
