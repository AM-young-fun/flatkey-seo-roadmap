import { exactRegistration } from "./dashboard-registration";
import type { AcquisitionPeriod } from "./seo-acquisition-period";
import type { PropertyLine } from "../../scripts/lib/keyword-day.cjs";
import { countryCode, countryLabel } from "./keyword-topics";
import { dashboardRange, latestClosedLa7DayRange, seoToday, shiftDay, validRange, workWeekDateRange, type DateRange } from "./seo-date-range";
import type { TrafficSummaryPeriod } from "./seo-traffic-summary";

// A zero-sized plan is known even if the publication audit is still missing.
export function blogDeliveryValue(item:{done:number|null}, checkedAt?:string) {
  return item.done===0 && !checkedAt ? null : item.done;
}

// Planning uses Beijing Fridays; traffic closes at LA midnight. An archive
// week is an ordinary date range, independent of the planning board cutover.
export function overviewPeriod(week?: string | null, now = new Date()) {
  const today = seoToday(now);
  const current = workWeekDateRange(today).start;
  const closed = dashboardRange(1,now).end;
  const start = week === "past" ? shiftDay(current, -7) : week || current;
  if (!validRange({ start, end: start }) || start < "2000-01-01" || start > shiftDay(current, 730)
    || new Date(start).getUTCDay() !== 5) throw Error("invalid_week");
  const end = shiftDay(start, 6);
  // The planning board is keyed by a Beijing Friday. Traffic evidence is
  // bucketed by the LA calendar, so a historical Beijing Friday starts on
  // the preceding LA day. Keep both identities so schedule links remain on
  // the original plan while traffic cards use the source timezone.
  const trafficStart = start < current && closed < end ? shiftDay(start, -1) : start;
  return { start, end, trafficStart, current, today, laToday: shiftDay(closed, 1), closed };
}
export type OverviewPeriod = ReturnType<typeof overviewPeriod> & {trafficEnd?:string};

/** Keep the project week key stable. Its statistical week is always the
 * preceding LA Thursday through Wednesday, including before the archive
 * switch. Collection and release jobs still own their original cutoffs. */
export function overviewDisplayPeriod(week?: string | null, now = new Date()) {
  const period = overviewPeriod(week, now);
  const trafficStart = shiftDay(period.start,-1);
  const trafficEnd = shiftDay(period.end,-1);
  const latest = latestClosedLa7DayRange(now).end;
  return { ...period, trafficStart, trafficEnd, laToday:shiftDay(latest,1),
    closed:latest < trafficEnd ? latest : trafficEnd };
}

export type DailyMetrics = {
  organicSessions: number | null; totalSessions: number | null;
  organicRegistrations: number | null; totalRegistrations: number | null;
  clicks: number | null; impressions: number | null;
};
export type Metric = keyof DailyMetrics;
export type Evidence = {
  daily: Map<string, DailyMetrics>;
  periods: TrafficSummaryPeriod[];
  acquisitions?: AcquisitionPeriod[];
  registrationPeriods?: Extract<import("./seo-signals").Signal,{channel:"registration"}>["periods"];
  keywords?: Map<string, PropertyLine[]>;
  positions?: Map<string, number | null>;
};
export const emptyDay = (): DailyMetrics => ({
  organicSessions: null, totalSessions: null, organicRegistrations: null,
  totalRegistrations: null, clicks: null, impressions: null,
});

const previous = (range: DateRange) => ({start: shiftDay(range.start, -7), end: shiftDay(range.end, -7)});
const days = ({ start, end }: DateRange) => Array.from({ length: 7 }, (_, i) => shiftDay(start, i)).filter(date => date <= end);

function queries(source: Evidence, range: DateRange) {
  const totals = new Map<string, {
    country: string; query: string; clicks: number; impressions: number; weighted: number;
  }>();
  for (const day of days(range)) {
    const rows = source.keywords?.get(day);
    if (!rows) return null;
    for (const [code, query, clicks, impressions, position] of rows) {
      const country = countryCode(code);
      const id = JSON.stringify([country, query]);
      const entry = totals.get(id) ?? { country, query, clicks: 0, impressions: 0, weighted: 0 };
      entry.clicks += clicks;
      entry.impressions += impressions;
      entry.weighted += impressions * position;
      totals.set(id, entry);
    }
  }
  return totals;
}

function queryChanges(source: Evidence, available: string[]) {
  const observed = available.filter(date => source.keywords?.has(date));
  if (!observed.length) return null;
  const range = { start: observed[0], end: observed.at(-1)! };
  const current = queries(source, range);
  if (!current) return null;
  const prior = queries(source, previous(range));
  const rows = Array.from(current, ([id, item]) => {
    const old = prior?.get(id);
    return {
      query: item.query, country: item.country, clicks: item.clicks, impressions: item.impressions,
      position: item.weighted / item.impressions,
      previousClicks: old?.clicks ?? null,
      previousPosition: old ? old.weighted / old.impressions : null,
      change: old ? item.clicks - old.clicks : null,
    };
  });
  type Row = typeof rows[number];
  const byClicks = (a: Row, b: Row) => b.clicks - a.clicks || b.impressions - a.impressions
    || a.country.localeCompare(b.country) || a.query.localeCompare(b.query);
  const top = (entries: Row[]) => entries.slice(0, 7).map(item => ({ ...item, market: countryLabel(item.country) }));
  const up = rows.filter(row => (row.change ?? 0) > 0);
  const down = rows.filter(row => (row.change ?? 0) < 0);
  return {
    range, previous: previous(range), count: current.size, previousCount: prior?.size ?? null,
    risingCount: prior ? up.length : null, fallingCount: prior ? down.length : null,
    popular: top(rows.sort(byClicks)),
    rising: top(up.sort((a, b) => b.change! - a.change! || byClicks(a, b))),
    falling: top(down.sort((a, b) => a.change! - b.change! || byClicks(a, b))),
  };
}

function traffic(window: DateRange & { closed: string; trafficStart?: string }, source: Evidence, scope: "available" | "whole" = "available") {
  const sourceWindow = { ...window, start: window.trafficStart ?? window.start };
  const available = days(sourceWindow).filter(d => d <= window.closed);
  const read = (date: string) => date <= window.closed ? source.daily.get(date) ?? emptyDay() : emptyDay();
  const daily = days(sourceWindow).map(date => ({
    date, current: read(date), previousDate: shiftDay(date, -7), previous: date <= window.closed ? read(shiftDay(date, -7)) : emptyDay(),
  }));
  const metric = (name: Metric) => {
    // A period can exist even when individual report days are missing.
    const periods = name === "clicks" || name === "impressions" ? [] :
      source.periods.flatMap(row => row[name] ? [{ start: row.start, end: row.end, value: row[name].value }] : []);
    const registration=name==="organicRegistrations"||name==="totalRegistrations";
    const standalone=registration ? source.registrationPeriods??[] : [];
    const dates = scope === "whole" ? available : available.filter(date => read(date)[name] !== null ||
      [...periods,...standalone].some(p => p.start >= sourceWindow.start && p.end <= window.closed && p.end <= window.end &&
        p.start <= date && date <= p.end));
    const exactUsers=(r:DateRange)=>{
      if(!registration)return null;
      const row=exactRegistration(source.acquisitions??[],r,{domain:"flatkey.ai",ga4:"541304395",ga4TimeZone:"America/Los_Angeles"});
      return (name==="organicRegistrations"?row?.organicRegistrations:row?.registrations)??null;
    };
    if(scope === "available" && available.length && exactUsers({start:available[0],end:available.at(-1)!})!==null)dates.splice(0,dates.length,...available);
    if (!dates.length) return { current: null, previous: null, range: null };
    const range = { start: dates[0], end: dates.at(-1)! };
    function total(r: DateRange) {
      const exact = periods.find(p => p.start === r.start && p.end === r.end);
      const users=exactUsers(r);
      const direct=standalone.find(p=>p.start===r.start&&p.end===r.end);
      if(direct){
        const n=name==="organicRegistrations"?direct.organicRegistrations:direct.registrations;
        if((users!==null&&users!==n)||periods.some(p=>p.start===r.start&&p.end===r.end&&p.value!==n))return null;
        return n;
      }
      if (exact) return users!==null && users!==exact.value ? null : exact.value;
      if(users!==null)return users;
      // A user registered on two different days may be one period user.
      if (r.start !== r.end && (name === "organicRegistrations" || name === "totalRegistrations")) return null;
      let value = 0;
      for (const date of days(r)) {
        const n = read(date)[name];
        if (n === null) return null;
        value += n;
      }
      return value;
    }
    const current = total(range);
    return { current, previous: total(previous(range)), range: scope === "whole" && current === null ? null : range };
  };
  return {
    daily,
    metrics: {
      organicSessions: metric("organicSessions"), totalSessions: metric("totalSessions"),
      organicRegistrations: metric("organicRegistrations"), totalRegistrations: metric("totalRegistrations"),
      clicks: metric("clicks"), impressions: metric("impressions"),
    },
  };
}

// The dashboard follows completed organic-search observations, independently
// of the planning week. A missing date breaks a run, a reported zero does not.
export function rollingTraffic(source: Evidence, latestClosed: string) {
  if (!validRange({ start: latestClosed, end: latestClosed })) return null;
  const exact = new Set(source.periods
    .filter(row => row.organicSessions && row.start === shiftDay(row.end, -6))
    .map(row => row.end));
  const ends = new Set([...source.daily.keys(), ...exact]);
  for (const end of [...ends].sort().reverse()) {
    if (end > latestClosed) continue;
    const range = { start: shiftDay(end, -6), end };
    if (!exact.has(end) && !days(range).every(date => source.daily.get(date)?.organicSessions != null)) continue;
    const result = traffic({ ...range, closed: end }, source, "whole");
    // GA4's interval sessions may differ from the sum of seven date reports.
    // A fallback week must never be compared to an interval-level estimate.
    const prior = previous(range);
    function sessionBasis(key: "organicSessions" | "totalSessions") {
      const value = result.metrics[key];
      if (value.current === null) return null;
      const exact = (r: DateRange) => source.periods.some(row => row.start === r.start && row.end === r.end && row[key] != null);
      if (exact(range)) {
        if (!exact(prior)) value.previous = null;
        return "period" as const;
      }
      const values = result.daily.map(day => day.previous[key]);
      value.previous = values.every(n => n !== null) ? values.reduce((sum,n) => sum + n, 0) : null;
      return "daily" as const;
    }
    const sessionBasisByMetric = { organicSessions: sessionBasis("organicSessions"), totalSessions: sessionBasis("totalSessions") };
    return { range, ...result, sessionBasisByMetric };
  }
  return null;
}

// All six rows use exactly the same closed dates. A shorter receipt may
// still be useful in a dated Flatkey card, but never as a whole-row total.
function siteTotals(window: OverviewPeriod, source: Evidence, selected: ReturnType<typeof traffic>) {
  const end=window.closed<window.end?window.closed:window.end;
  const start=window.trafficStart ?? window.start;
  function period(which:"current"|"previous") {
    const exact=(key:Metric)=>{
      const metric=selected.metrics[key];
      return metric.range?.start===start && metric.range.end===end ? metric[which] : null;
    };
    const daily=selected.daily.filter(row=>row.date<=end).map(row=>{
      const date=which==="current"?row.date:row.previousDate;
      const m=row[which];
      return {date,sessions:m.organicSessions,clicks:m.clicks,impressions:m.impressions,
        position:source.positions?.get(date)??null,registrations:m.organicRegistrations};
    });
    const impressions=exact("impressions");
    const position=impressions && daily.every(day=>!day.impressions || day.position!==null)
      ? daily.reduce((sum,day)=>sum+(day.impressions??0)*(day.position??0),0)/impressions : null;
    return {daily, sessions:exact("organicSessions"), clicks:exact("clicks"), impressions, position,
      registrations:exact("organicRegistrations"), gaDays:daily.filter(d=>d.sessions!==null).length,
      gscDays:daily.filter(d=>d.clicks!==null).length};
  }
  return {current:period("current"),previous:period("previous")};
}

export function buildOverview(window: OverviewPeriod, source: Evidence) {
  const scope = {...window,end:window.trafficEnd??window.end};
  const currentDisplay = window.start === window.current && !!window.trafficEnd;
  // An incomplete week is compared with the same weekdays in the prior
  // week. Do not shrink sparse series to their visible rows or mix GA4
  // period estimates with sums of daily reports.
  const selected = traffic(scope, source, currentDisplay ? "whole" : "available");
  const available = days({ ...scope, start: window.trafficStart ?? window.start }).filter(d => d <= window.closed);
  if (currentDisplay && available.length) {
    const range = {start:available[0],end:available.at(-1)!};
    for (const name of ["organicSessions","totalSessions"] as const) {
      const current = selected.metrics[name];
      if (!current.range) continue;
      const exact = (r:DateRange) => source.periods.some(row=>row.start===r.start && row.end===r.end && row[name]!=null);
      if (exact(range)) {
        if (!exact(previous(range))) current.previous=null;
      } else {
        const values=selected.daily.filter(d=>d.date<=range.end).map(d=>d.previous[name]);
        current.previous=values.every(n=>n!==null)?values.reduce((sum,n)=>sum+n,0):null;
      }
    }
  }
  let priorTraffic = null;
  // Never substitute one archive week for another. In an empty current
  // week only, show a separately dated comparison from the previous week.
  if (window.start === window.current && Object.values(selected.metrics).every(metric => !metric.range)) {
    const range = previous({start:window.trafficStart ?? window.start,end:scope.end});
    const prior = traffic({ ...window, ...range, trafficStart: range.start }, source);
    const sessions = prior.metrics.organicSessions;
    if (sessions.current !== null && sessions.range?.start === range.start) {
      if (sessions.range.end === range.end) {
        priorTraffic = { ...prior, range };
      } else if (sessions.previous !== null) {
        // An incomplete archive is usable only with contiguous, matched days.
        // Recompute every card against the same cutoff. Preserve the seven
        // weekday labels but leave both lines empty beyond the compared range.
        const cutoff = sessions.range.end;
        const matched = traffic({ ...window, ...range, trafficStart: range.start, closed: cutoff }, source);
        const daily = matched.daily.map(day => day.date <= cutoff ? day :
          { ...day, current: emptyDay(), previous: emptyDay() });
        priorTraffic = { ...matched, daily, range: sessions.range };
      }
    }
  }
  // The separately measured Friday-to-cutoff period must retain the two
  // exact original windows. It never replaces the LA Thursday series.
  const exactPeriod = (offset:number) => source.periods.filter(row =>
    row.start===shiftDay(window.start,offset) && row.end===shiftDay(window.closed,offset));
  const currentPeriod=exactPeriod(0), priorPeriod=exactPeriod(-7);
  const ga4PeriodPair=currentDisplay && window.start!==window.trafficStart && window.closed>=window.start &&
    currentPeriod.length===1 && priorPeriod.length===1
    ? {current:currentPeriod[0],previous:priorPeriod[0]} : undefined;
  return { window, ...selected, ga4PeriodPair, site:siteTotals(scope,source,selected), priorTraffic, keywords: source.keywords ? queryChanges(source, available) : null };
}

export type OverviewReport = ReturnType<typeof buildOverview> & {
  goals?: import("./growth-goals").GoalProgress | null;
  moduleTraffic?: import("./traffic-display").TrafficDisplay;
  moduleArchive?: import("./behavior-display").ModuleArchive | null;
  behavior?: import("./behavior-display").BehaviorDisplay;
  rolling?: ReturnType<typeof rollingTraffic>;
  latestClosed?: string;
  browserOverview?: import("./seo-signals").BrowserOverviewView | null;
  landingPages?: import("./services/overview-landing-pages").OverviewLandingPages;
  conversions?: import("./services/overview-conversions").OverviewConversions | null;
  priorConversions?: import("./services/overview-conversions").OverviewConversions | null;
  research?: import("./seo-batch").Batch | null;
  signals?: import("./overview-signals").OverviewSignals | null;
  progress: ReturnType<typeof import("./overview-progress").overviewProgress>;
  tasks?: ReturnType<typeof import("./directory-view").overviewTasks>;
  registrationWindow?:{start:string;end:string;all:number;organic:number}|null;
  keywordPlan?: {total:number;filled:number;regular:number;extra:number;refresh:number;proposed:number};
  writing?: { readyNew?:number; newTarget?:number; readyRefresh?:number; refreshTarget?:number; research?:number; burst?:number };
  editorial?: { target:number|null; reserved:number; blocked:number; byChannel:Record<string,number>; research:number; ready:number; held:number; burst:number; rapidEvents:number; missing:number };
  published: { blogs: number; landings: number; refresh: number; languages: number } | null;
  unavailable: string[];
};

// Only additive measures can use an observed-days subtotal. Match the
// exact weekdays before allowing a comparison, including gaps and zeros.
export function displayTrafficCard(
  daily: OverviewReport["daily"], key: "organicSessions"|"totalSessions"|"clicks"|"impressions",
  metric: OverviewReport["metrics"][typeof key]
) {
  const seen=daily.filter(d=>d.current[key]!=null);
  if(metric.current!=null)return {...metric,partial:false,days:seen.length};
  const prior=seen.map(d=>d.previous[key]);
  return {current:seen.length?seen.reduce((sum,d)=>sum+d.current[key]!,0):null,
    previous:seen.length&&prior.every(v=>v!=null)?prior.reduce<number>((sum,v)=>sum+v!,0):null,
    range:null,days:seen.length,partial:true};
}
