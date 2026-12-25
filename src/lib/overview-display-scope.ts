import type { BrowserOverviewView } from "./seo-signals";
import type { DateRange } from "./seo-date-range";
import { shiftDay } from "./seo-date-range";

/** Return true only when a dated value belongs to the selected display week. */
export function dateInDisplayWeek(date: string | null | undefined, week: DateRange) {
  return !!date && date >= week.start && date <= week.end;
}

/** A multi-day report may be shown only when every day is in the selected week. */
export function rangeInDisplayWeek(range: DateRange | null | undefined, week: DateRange) {
  return !!range && range.start >= week.start && range.end <= week.end && range.start <= range.end;
}

/**
 * The rolling traffic series is a live observation, rather than a planning
 * week.  It is safe for a selected week only when its complete range is inside
 * that week.  This prevents a new Friday from displaying the previous week's
 * seven-day result while its own data is still being collected.
 */
export function rollingForDisplay<T extends { range: DateRange }>(rolling: T | null | undefined, week: DateRange) {
  return rangeInDisplayWeek(rolling?.range, week) ? rolling : null;
}

/** Keep a browser day report tied to the selected Beijing Friday–Thursday week. */
export function browserForDisplay(browser: BrowserOverviewView | null | undefined, week: DateRange) {
  return browser && dateInDisplayWeek(browser.cutoff, week) ? browser : null;
}

/**
 * Traffic cards contain seven-day aggregates in addition to the cutoff-day
 * snapshot.  Do not show those cards when the aggregate crosses the selected
 * week boundary, even if the cutoff itself happens to be inside the week.
 */
export function browserTrafficForDisplay(browser: BrowserOverviewView | null | undefined, week: DateRange) {
  if (!browserForDisplay(browser, week)) return null;
  const value = browser!;
  if (value.week?.some(row => !dateInDisplayWeek(row.date, week))) return null;
  if (value.ga4.some(row => row.end === value.cutoff &&
      (!dateInDisplayWeek(row.start, week) || !dateInDisplayWeek(row.end, week)))) return null;
  if (value.sessionPeriods?.some(row => !rangeInDisplayWeek({start:row.start,end:row.end}, week))) return null;
  return value;
}

/** A six-day display end is useful for tests and consumers that need the week boundary. */
export function displayWeekEnd(start: string) {
  return shiftDay(start, 6);
}
