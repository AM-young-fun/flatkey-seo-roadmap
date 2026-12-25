import type { BehaviorObservation, TrafficObservation } from "./seo-signals";
import { matchesBehaviorTraffic } from "./seo-signals";
import { shiftDay } from "./seo-date-range";

// The archive uses the exact selected window. A saved business observation
// never borrows a different day's traffic, revenue, attribution or URL list.
export function behaviorDisplay(
  record: BehaviorObservation, traffic: TrafficObservation | null, start: string, end: string,
) {
  if (record.cutoff !== end || shiftDay(end,-6) !== start || (record.weeks.length && record.weeks[0].start !== start)) return null;
  const matched = matchesBehaviorTraffic(record, traffic);
  if (!matched && !record.clarity.length) return null;
  return {
    observedAt: record.observedAt,
    cutoff: record.cutoff,
    weeks: matched ? record.weeks : [],
    checkout: matched ? record.checkout : null,
    clarity: record.clarity,
    aligned: matched,
  };
}

export type BehaviorDisplay = ReturnType<typeof behaviorDisplay>;

// A rolling card is independent of the Beijing planning board. The daily job
// precedes LA midnight. Keep yesterday's verified card explicitly dated until
// the next collection, without backfilling a selected archive or mixing days.
export function selectObservations(rows:{parent:TrafficObservation|null;record:BehaviorObservation|null}[],
    start:string,cutoff:string,live:boolean) {
  const ends=live?[cutoff,shiftDay(cutoff,-1)]:[cutoff];
  const result={parent:null as TrafficObservation|null,behavior:null as BehaviorDisplay};
  for(const end of ends){
    const begin=end===cutoff?start:shiftDay(end,-6);
    const matches=rows.flatMap(r=>r.parent&&r.parent.cutoff===end&&r.parent.windows.length>=2&&
      r.parent.windows[0].start===begin?[r.parent]:[]).sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt));
    const current=matches[0]??null;
    if(!result.parent)result.parent=current;
    if(!result.behavior){
      const views=rows.flatMap(({record})=>{
        if(!record)return [];
        const item=behaviorDisplay(record,current,begin,end);
        return item?[item]:[];
      });
      const selected=views.sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt))[0];
      if(selected)result.behavior=selected;
    }
    if(result.parent||result.behavior)break;
  }
  return result;
}
