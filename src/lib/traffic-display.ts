import type { TrafficObservation } from "./seo-signals";

export function trafficDisplay(report: TrafficObservation, start: string, end: string) {
  if(report.cutoff!==end || report.windows[0].start!==start || report.windows.length<2)return null;
  return report.windows.slice(0,2).map(w=>{
    const purchase=(p:typeof w.organic)=>p && ({events:p.events,payers:p.payers,micros:p.micros,freshness:p.freshness});
    return {start:w.start,end:w.end,organic:purchase(w.organic),all:purchase(w.all),
      landing:w.landing&&{sessions:w.landing.sessions,buckets:w.landing.buckets,residual:w.landing.residual,freshness:w.landing.freshness},
      peers:w.peers.map(({site,sessions,freshness})=>({site,sessions,freshness}))};
  });
}
export type TrafficDisplay=ReturnType<typeof trafficDisplay>;
