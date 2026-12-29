import type { BehaviorObservation, TrafficObservation } from "./seo-signals";
import { matchesBehaviorTraffic } from "./seo-signals";
import { shiftDay } from "./seo-date-range";
import { trafficDisplay } from "./traffic-display";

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
    // A current Clarity-only reading must not suppress the independently
    // dated traffic window. Never join it to the older GA4 observations.
    if(result.parent)break;
  }
  return result;
}

// Last available matched archive for live review only. The archive carries
// its own dates and cannot take part in the current week or comparisons.
export function moduleArchive(rows: Parameters<typeof selectObservations>[0], cutoff: string) {
  const parents = rows.flatMap(({ parent }) => parent && parent.cutoff <= cutoff &&
    parent.windows.length >= 2 && parent.windows[0].start === shiftDay(parent.cutoff,-6) &&
    parent.windows[0].end === parent.cutoff && parent.windows[1].start === shiftDay(parent.cutoff,-13) &&
    parent.windows[1].end === shiftDay(parent.cutoff,-7) ? [parent] : [])
    .sort((a, b) => b.cutoff.localeCompare(a.cutoff) || b.observedAt.localeCompare(a.observedAt));
  const parent = parents[0];
  if (!parent) return null;
  const start = parent.windows[0].start;
  const { behavior } = selectObservations(rows.filter(row =>
    !row.parent || row.parent === parent), start, parent.cutoff, false);
  return {
    start, end: parent.cutoff, observedAt: parent.observedAt,
    windows: trafficDisplay(parent, start, parent.cutoff),
    behavior: behavior?.aligned && behavior.weeks.length ? behavior : null,
  };
}
export type ModuleArchive = ReturnType<typeof moduleArchive>;
