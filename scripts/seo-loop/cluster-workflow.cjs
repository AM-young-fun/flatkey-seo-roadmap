"use strict";

// This projection accounts for existing work. Only the original plan can assign work.
const { isSeoWorkday } = require("../lib/seo-workday.cjs");
const { weekTemplate, EDITORIAL } = require("../lib/flatkey-weekly.cjs");
const { current } = require("../lib/flatkey-signals.cjs");

const sitePolicies = Object.freeze({
  "flatkey.ai": { mode: "primary", daily: null, weekly: null, links: 2 },
  "rackrate.org": { mode: "content", daily: 3, weekly: null, links: 0 },
  "modelfit.cc": { mode: "content", daily: 3, weekly: null, links: 0 },
  "rougecue.org": { mode: "content", daily: null, weekly: 2, links: 0, safetyReview: true },
  "jev-llm.com": { mode: "monitor", daily: null, weekly: null, links: 0 },
  "mochichatbot.com": { mode: "monitor", daily: null, weekly: null, links: 0 },
});
const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const started = new Set(["drafting", "review_pending", "approved", "in_progress", "held"]);
const finished = new Set(["published", "verified", "observing", "completed"]);
const content = new Set(["blog", "landing", "cluster", "optimization", "tool", "guide", "comparison"]);
const research = new Set(["ready", "planned", "researching", "research"]);
const transient = new Set(["authorized_hotspot_extra", "authorized_weekly_growth_extra"]);

function exactPage(value, siteDomain) {
  try {
    const url = new URL(value);
    return url.origin === "https://" + siteDomain && value === url.origin + url.pathname &&
      !url.pathname.includes("//") ? value : null;
  } catch {
    return null;
  }
}

function carryover(task, now) {
  if (finished.has(task.status)) return "complete";
  if (started.has(task.status) || task.draftStartedAt) return "preserve";
  if (!research.has(task.status)) return "reconcile";
  if (transient.has(task.capacityClass) || task.story?.kind === "rapid_hotspot" ||
      (task.story && !current(task, now))) return "expire";
  if (task.carriedFrom || task.carryHash) return "already-carried";
  return "reverify";
}

function researchRecord(task, now, policy) {
  const timestamp = Date.parse(task.dueAt);
  const date = Number.isFinite(timestamp) ? calendar.format(new Date(timestamp)) : null;
  const pageUrl = exactPage(task.pageUrl, task.siteDomain);
  const checks = [];
  if (typeof task.keyword !== "string" || !task.keyword.trim()) checks.push("query");
  if (!task.wordLanguage || task.wordLanguage === "unknown") checks.push("query-language");
  if (!task.country) checks.push("market");
  if (!task.topicId) checks.push("topic");
  if (!pageUrl) checks.push("target");
  if (policy.safetyReview) checks.push("safety-review");
  const state = carryover(task, now);
  return {
    id: task.id, version: task.version, contentVersion: task.contentVersion ?? null,
    dueAt: task.dueAt, date, kind: task.kind, status: task.status,
    keyword: task.keyword ?? null, queryLanguage: task.wordLanguage || "unknown",
    country: task.country ?? null, pageLanguage: task.language ?? null, pageUrl,
    topicId: task.topicId ?? null, checks, carryover: state,
    action: state, counted: false,
  };
}

function projectSite(siteDomain, week, dates, now, valid, duplicates) {
  const policy = sitePolicies[siteDomain];
  const { mode, daily, weekly, links } = policy;
  const result = { siteDomain, mode, links, target: null, assigned: null, remaining: null,
    excess: null, days: [], tasks: [] };
  if (mode === "primary") {
    // Flatkey already has a validated, versioned allocation with its own cutover date.
    const plan = week.flatkeyPlan;
    if (valid && plan?.policy === EDITORIAL && plan.releaseAllowed === false) {
      result.summary = plan.summary;
      result.agendaVersion = plan.agendaVersion;
    }
    return result;
  }
  const records = Array.isArray(week.tasks) ? week.tasks.filter(t => t?.siteDomain === siteDomain) : [];
  if (mode === "monitor") {
    result.excludedIds = records.map(t => t.id);
    return result;
  }
  const days = dates.map(date => ({ date, target: daily, assigned: 0, reserved: 0 }));
  const target = dates.length ? (weekly ?? dates.length * daily) : 0;
  const tasks = records.map(t => researchRecord(t, now, policy));
  Object.assign(result, { days, tasks, target, reserved: 0 });
  const pages = new Set();
  const today = calendar.format(now);
  const open = isSeoWorkday(now) && +now >= Date.parse(today + "T10:15:00+08:00");
  // Existing work keeps its original ID, date and status even on overloaded days.
  const priority = task => ["preserve", "complete"].includes(task.carryover) ? 0 : 1;
  tasks.sort((a, b) => priority(a) - priority(b) || Date.parse(a.dueAt) - Date.parse(b.dueAt) ||
    String(a.id).localeCompare(String(b.id)));
  for (const task of tasks) {
    const day = days.find(d => d.date === task.date);
    if (!valid || duplicates.has(task.id) || !day) {
      task.action = "reconcile";
      continue;
    }
    if (!content.has(task.kind)) {
      task.action = "excluded";
      continue;
    }
    if (task.pageUrl && pages.has(task.pageUrl)) {
      task.action = "check-duplicate";
      continue;
    }
    if (task.pageUrl) pages.add(task.pageUrl);
    day.assigned++;
    if ((daily && day.reserved >= daily) || result.reserved >= target) {
      task.overCapacity = true;
      if (priority(task)) task.action = "over-capacity";
      continue;
    }
    day.reserved++;
    result.reserved++;
    task.counted = true;
    if (task.carryover !== "reverify") continue;
    if (!open || Date.parse(task.dueAt) > +now) task.action = "wait";
    else if (task.checks.length) task.action = "check-evidence";
  }
  if (valid) {
    result.assigned = days.reduce((n, day) => n + day.assigned, 0);
    result.remaining = target - result.reserved;
    result.excess = result.assigned - result.reserved;
  } else {
    result.reserved = null;
    for (const day of days) day.assigned = day.reserved = null;
  }
  return result;
}

function projectClusterWorkflow(plan, now = new Date()) {
  const day = calendar.format(now);
  const start = shift(day, -((new Date(day).getUTCDay() + 2) % 7));
  const issues = [];
  const weeks = [];
  const seen = new Set(), duplicates = new Set();
  const source = Array.isArray(plan?.weeks) ? plan.weeks : [];
  for (const week of source) {
    for (const task of Array.isArray(week?.tasks) ? week.tasks : []) {
      if (!task?.id) continue;
      if (seen.has(task.id)) duplicates.add(task.id);
      seen.add(task.id);
    }
  }
  if (plan?.status !== "completed" || plan.asOf !== day || source.length !== 2 ||
      plan.timeZone !== "Asia/Shanghai" || plan.issues?.length) issues.push("calendar-unverified");
  if (duplicates.size) issues.push("duplicate-id");
  for (const expected of [start, shift(start, 7)]) {
    const week = source.find(w => w?.start === expected);
    const { end, dates } = weekTemplate(expected);
    const ids = new Set(Array.isArray(week?.taskIds) ? week.taskIds : []);
    if (week?.end !== end || week.status !== "completed" || week.issues?.length || !week.planId ||
        !Number.isInteger(week.version) || week.version < 1 || !["scheduled", "reviewed"].includes(week.planStatus) ||
        JSON.stringify(week.workdays) !== JSON.stringify(dates) ||
        !Array.isArray(week.tasks) || !ids.size || ids.size !== week.taskIds.length || ids.size !== week.tasks.length ||
        week.tasks.some(t => !t?.id || !ids.has(t.id) || !Object.hasOwn(sitePolicies, t.siteDomain) ||
          !Number.isFinite(Date.parse(t.dueAt)) || !dates.includes(calendar.format(new Date(t.dueAt))) ||
          (t.dueDate && t.dueDate !== calendar.format(new Date(t.dueAt))))) {
      issues.push("plan-unverified:" + expected);
    }
  }
  const valid = issues.length === 0;
  for (const week of source) {
    if (![start, shift(start, 7)].includes(week?.start)) continue;
    const { end, dates } = weekTemplate(week.start);
    weeks.push({
      start: week.start, end, planId: week.planId, version: week.version, workdays: dates,
      sites: Object.keys(sitePolicies).map(site =>
        projectSite(site, week, dates, now, valid, duplicates)),
    });
  }
  return {
    day, status: valid ? "verified" : "partial", issues, weeks,
    period: { start, end: shift(start, 6), previousStart: shift(start, -7), previousEnd: shift(start, -1) },
    releaseAllowed: false, sendAllowed: false, claimAllowed: false,
  };
}

// Display one signed Friday plan without depending on a daily panel or on
// whether a subsequent week has already been created. No writer or lease.
function reservations(start, plan, agendaVersion, rows, disposition, now = new Date()) {
  const validId = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(value);
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const invalid = () => { throw Error("unverified_cluster_week"); };
  if (!/^20\d\d-\d\d-\d\d$/.test(start) || new Date(start).getUTCDay() !== 5 || shift(start,0)!==start) invalid();
  const { end, dates } = weekTemplate(start);
  const keys = [shift(start,-4), shift(start,3)];
  const range = plan?.targets?.executionRange;
  if (!validId(plan?.id) || !positive(plan.version) || !keys.includes(plan.weekStart) ||
      !positive(agendaVersion) || !["scheduled","reviewed"].includes(plan.status) ||
      range?.start !== start || range.end !== end || !Array.isArray(plan.taskIds) ||
      !plan.taskIds.length || plan.taskIds.some(id=>!validId(id)) || !Array.isArray(rows) ||
      !Array.isArray(disposition?.waitlist) || disposition.week !== start ||
      !Number.isSafeInteger(disposition.revision) || disposition.revision < 0 ||
      (disposition.revision === 0 ? disposition.digest !== null || disposition.waitlist.length :
        !/^[a-f0-9]{64}$/.test(disposition.digest) || !disposition.waitlist.length)) invalid();
  const ids = new Set(plan.taskIds), waiting = new Set(disposition.waitlist);
  const tasks = rows.filter(t=>ids.has(t?.id));
  if (ids.size !== plan.taskIds.length || tasks.length !== ids.size ||
      new Set(tasks.map(t=>t.id)).size !== ids.size || waiting.size !== disposition.waitlist.length ||
      tasks.some(t=>t.deletedAt || !positive(t.version) || !Object.hasOwn(sitePolicies,t.siteDomain) ||
        !keys.includes(t.weekStart) || !Number.isFinite(Date.parse(t.dueAt)) ||
        t.weekStart!==(calendar.format(new Date(t.dueAt))<keys[1]?keys[0]:keys[1]) ||
        !dates.includes(calendar.format(new Date(t.dueAt))) ||
        t.dueDate && t.dueDate !== calendar.format(new Date(t.dueAt)))) invalid();
  const sites = Object.keys(sitePolicies).filter(d=>sitePolicies[d].mode==="content").map(domain=>{
    const p = projectSite(domain,{tasks},dates,now,true,new Set());
    const list = p.tasks.map(t=>{
      if (!validId(t.kind)) invalid();
      const waitlisted = waiting.delete(t.id);
      if (waitlisted && (!t.overCapacity || t.counted || t.carryover!=="reverify" || t.contentVersion)) invalid();
      const action = waitlisted ? "waitlist" : t.overCapacity ? "over-capacity" :
        t.counted && t.carryover==="reverify" ? "research" : t.action;
      return {id:t.id,kind:t.kind,date:t.date,action,counted:t.counted};
    });
    const waitlist=list.filter(t=>t.action==="waitlist").length;
    return {siteDomain:domain,mode:"content",target:p.target,reserved:p.reserved,remaining:p.remaining,
      excess:p.excess,days:p.days,tasks:list,allocation:{waitlist,planVersion:plan.version,agendaVersion,
        dispositionRevision:disposition.revision,research:list.filter(t=>t.counted && t.action==="research").length}};
  });
  if (waiting.size) invalid();
  return {start,end,planId:plan.id,version:plan.version,agendaVersion,sites,write:false,releaseAllowed:false,claimAllowed:false};
}
module.exports = { sitePolicies, projectClusterWorkflow, reservations, carryover, exactPage };
