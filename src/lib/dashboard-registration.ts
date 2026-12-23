import type { AcquisitionPeriod } from "./seo-acquisition-period";
import type { DateRange } from "./seo-date-range";
import { shiftDay } from "./seo-date-range";
import { reportDayStart } from "./seo-report-time.cjs";

export function exactRegistration(rows:AcquisitionPeriod[], range:DateRange, site:{domain:string;ga4:string;ga4TimeZone:string}){
  const matches=rows.filter(row=>row.site===site.domain && row.property===site.ga4 &&
    row.sourceTimezone===site.ga4TimeZone && row.timezone==="America/Los_Angeles" &&
    row.start===range.start && row.end===range.end && row.complete &&
    row.scope==="seo-earned-sessions-v2" && row.registrationScope==="property-distinct-first-user-v1" &&
    row.method===(row.sourceTimezone===row.timezone?"native_scalar":"source_hour_filter_scalar") &&
    Date.parse(row.intervalStart)===Date.parse(reportDayStart(range.start)) &&
    Date.parse(row.intervalEnd)===Date.parse(reportDayStart(shiftDay(range.end,1))) &&
    Date.parse(row.observedAt)>=Date.parse(row.intervalEnd));
  return matches.length===1?matches[0]:null;
}
