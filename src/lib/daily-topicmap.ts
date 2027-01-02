import type { Slot } from "../../scripts/lib/flatkey-weekly.cjs";
import type { Signal } from "./seo-signals";

// This projection reports selection, never permission to claim. The writer
// verifies the independent source and the live relationship before credit.
export function dailyTopicMap(start:string, slots:Slot[], report?:Signal) {
  const fixed=slots.filter(s=>s.lane==="regular"&&!s.gpuDeferred&&s.kind==="new");
  const days=[...new Set(fixed.map(s=>s.date))].sort().map(date=>({date,selected:0}));
  const result={days,target:2*days.length,selected:0,known:false};
  if(!days.length||report?.channel!=="keyword-plan"||report.week!==start)return result;
  const seen=new Set<string>();
  for(const day of days) {
    const markets=new Set<string>();
    for(const slot of fixed.filter(s=>s.date===day.date)){
      const o=slot.order;
      if(!o||!o.id||o.date!==slot.date||o.country!==slot.country||o.index!==slot.index||
        o.lane!=="regular"||!o.keyword||!o.pageUrl||o.state==="blocked")continue;
      const rows=report.rows.filter(r=>r.date===day.date&&r.lane==="regular"&&r.country===slot.country&&r.index===slot.index);
      if(rows.length!==1)continue;
      const r=rows[0],g=r.keywordGroup;
      if(r.origin!=="TopicMap"||r.keyword!==o.keyword||r.target!==o.pageUrl||!g||
        g.primary!==o.keyword||g.country!==o.country||g.language!==o.queryLanguage||
        !o.intake?.intent||g.intent!==o.intake.intent||seen.has(o.id))continue;
      seen.add(o.id);
      markets.add(slot.country);
    }
    day.selected=Math.min(markets.size,2);
    result.selected+=day.selected;
  }
  result.known=true;
  return result;
}
