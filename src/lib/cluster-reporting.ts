import type { BrowserOverviewView, TrafficObservation } from "./seo-signals";
import type { ClusterWeek } from "./cluster-week";
import { CLUSTER_SITES } from "./seo-cluster-sites";

// Native day boundaries belong to their original property. Use the separate,
// hour-filtered evidence only for exact LA intervals. Never split a weekly
// scalar across days or fill a missing registration on another site.
export function aligned(sources:TrafficObservation[],site:string,start:string,end:string) {
  const config=CLUSTER_SITES.find(c=>c.domain===site);
  if(!config)return null;
  const method=config.ga4TimeZone==="Asia/Shanghai"?"source_hour_filter_scalar":"native_scalar";
  const windows=sources.filter(r=>r.reportingZone==="America/Los_Angeles" && r.channel==="module-traffic")
    .flatMap(r=>r.windows.filter(w=>w.start===start&&w.end===end));
  const eligible=windows.flatMap(w=>w.peers.filter(p=>p.site===site&&p.method===method&&p.sourceTimezone===config.ga4TimeZone&&p.at&&p.source&&p.freshness!==null));
  eligible.sort((a,b)=>Date.parse(b.at!)-Date.parse(a.at!));
  const first=eligible[0];
  if(!first)return null;
  if(eligible.some(p=>Date.parse(p.at!)===Date.parse(first.at!)&&p.sessions!==first.sessions))return null;
  return first;
}

export function browserDayLA(browser:BrowserOverviewView|null,sources:TrafficObservation[]){
  if(!browser)return null;
  const {cutoff}=browser;
  const ga4=browser.ga4.filter(r=>!CLUSTER_SITES.some(c=>r.site===c.domain&&c.ga4TimeZone!=="America/Los_Angeles"));
  for(const {domain} of CLUSTER_SITES){
    const match=aligned(sources,domain,cutoff,cutoff);
    if(!match||match.sessions===null||match.freshness==="empty"||match.freshness===null)continue;
    if(!ga4.some(r=>r.site===domain&&r.start===cutoff&&r.end===cutoff&&r.kind==="organicSessions")){
      ga4.push({site:domain,start:cutoff,end:cutoff,kind:"organicSessions",value:match.sessions,freshness:match.freshness});
    }
  }
  return {...browser,ga4};
}

// GA4 computes a native range independently from the dated reports. Use one
// rule in both the trend chart and the six-site board. An empty export is
// not a measured zero and a range report cannot create any daily points.
export function sessionTotals(daily: {sessions:number|null}[], scalar: ReturnType<typeof aligned>) {
  const recordedDays=daily.filter(d=>d.sessions!==null).length;
  const period=scalar?.sessions!=null;
  const total=period ? scalar.sessions : daily.length>0 && recordedDays===daily.length
    ? daily.reduce((n,d)=>n+d.sessions!,0) : null;
  return {total,recordedDays,basis:period?"period" as const:"daily" as const,
    provisional:period&&scalar.freshness==="intraday"};
}

export function clusterReporting(report:ClusterWeek,sources:TrafficObservation[]){
  let provisional=false;
  const sites=report.sites.map(site=>{
    const read=(key:"current"|"previous")=>{
      const original=site[key];
      const native=site.timezone==="America/Los_Angeles";
      let dailyProvisional=false;
      const daily=original.daily.map(row=>{
        const p=aligned(sources,site.domain,row.date,row.date);
        const sessions=native && row.sessions!==null?row.sessions:p?.sessions??null;
        if((!native||row.sessions===null)&&p?.freshness==="intraday")dailyProvisional=true;
        return {...row,sessions,registrations:null};
      });
      const range=report.interval?.[key];
      const totals=sessionTotals(daily,range?aligned(sources,site.domain,range.start,range.end):null);
      provisional ||= totals.provisional || dailyProvisional;
      return {...original,sessions:totals.total,daily,registrations:null,gaDays:totals.recordedDays,
        sessionBasis:totals.basis,sessionProvisional:totals.basis==="daily"?dailyProvisional:totals.provisional};
    };
    return {...site,current:read("current"),previous:read("previous")};
  });
  return {...report,sites,reportingZone:"America/Los_Angeles",provisional};
}
