import { reportDay, SEO_REPORT_LA_TIME_ZONE } from "./seo-report-time.cjs";

/** Presentation only. A calendar key without an offset is never a UTC instant. */
type ClockValue = string | Date | null | undefined;
const calendar = /^\d{4}-\d{2}-\d{2}$/;
const explicitClock = /^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;
const laTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: SEO_REPORT_LA_TIME_ZONE, hourCycle: "h23", hour: "2-digit", minute: "2-digit",
});
const projectDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });

function validDay(day: string) {
  return calendar.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day + "T00:00:00Z").toISOString().slice(0, 10) === day;
}
function instant(value: ClockValue) {
  if (value instanceof Date) return Number.isFinite(+value) ? value : null;
  if (!value || !explicitClock.test(value) || !validDay(value.slice(0, 10))) return null;
  const date = new Date(value);
  return Number.isFinite(+date) ? date : null;
}

export function observationDay(value: ClockValue, missing = "待核实") {
  if (typeof value === "string" && validDay(value)) return value;
  const at = instant(value);
  return at ? reportDay(at) : missing;
}

export function observationStamp(value: ClockValue, missing = "待核实") {
  if (typeof value === "string" && validDay(value)) return value;
  const at = instant(value);
  return at ? reportDay(at) + " " + laTime.format(at) : missing;
}

/** Show both endpoints of a budget month without moving an expense to another ledger. */
export function billingMonthInLA(month: string) {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return "待核实";
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 7);
  return `${slotStamp(month + "-01", "00:00")} — ${slotStamp(next + "-01", "00:00")}`;
}

export function slotStamp(day: string, time: string) {
  return observationStamp(day + "T" + time + ":00+08:00");
}

// Calendar keys, eligibility, task slots and cutoffs are owned by the original
// scheduler. Only render its actual instant, using the target date's DST offset.
const weekdays = "日一二三四五六";
function dayFor(label: string, reference: ClockValue) {
  const at = instant(reference) ?? new Date();
  const day = typeof reference === "string" && validDay(reference) ? reference : projectDay.format(at);
  const weekday = /^(?:隔周)?周([一二三四五六日])$/.exec(label);
  if (!weekday) return day;
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + (7 + weekdays.indexOf(weekday[1]) - d.getUTCDay()) % 7);
  return d.toISOString().slice(0,10);
}
function localLabel(label: string, prior: boolean) {
  if (!prior || /^(每天|每日)$/.test(label)) return label;
  if (/^(?:隔周)?周[一二三四五六日](、[一二三四五六日])*$/.test(label)) {
    return label.replace(/[一二三四五六日]/g, c => weekdays[(weekdays.indexOf(c) + 6) % 7]);
  }
  return label + "前一天";
}

const slotList = /(每月首个工作日|月初首个工作日|每月 \d{1,2} 日|工作日|每天|每日|(?:隔周)?周[一二三四五六日](?:、[一二三四五六日])*)\s+(\d{2}:\d{2}(?:[、–]\d{2}:\d{2})*)/g;
export function cadenceInLA(source: string, reference?: ClockValue) {
  return source.replace(slotList, (_, label: string, times: string) => {
    const day = dayFor(label, reference);
    const divider = times.includes("–") ? "–" : "、";
    let last = "";
    return times.split(divider).map(time => {
      const stamp = slotStamp(day, time);
      if (stamp.length !== 16) return "时段待核实";
      const prefix = localLabel(label, stamp.slice(0,10) < day);
      const display = (prefix === last ? "" : prefix + " ") + stamp.slice(11);
      last = prefix;
      return display;
    }).join(divider);
  });
}

export function planDescription(note: string, reference?: ClockValue) {
  // The planning note lists two steps on the same project Thursday.
  return cadenceInLA(note.replace("，17:30 核定", "，周四 17:30 核定"), reference);
}
