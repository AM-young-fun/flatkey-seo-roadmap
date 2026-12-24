"use strict";
// A single production unit for Flatkey. Monitoring, research, other sites and
// blog language selection do not share this capacity.
const { isSeoWorkday } = require("./seo-workday.cjs");
const FROM = "2026-12-23";
const KEYWORD_FROM = "2026-12-24";
const date = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Shanghai"});
const day = t => Number.isFinite(Date.parse(t)) ? date.format(new Date(t)) : "";
const supported = ["en","es","pt","zh","ja","fr","ru","de","id","vi"];
const base = tag => typeof tag === "string" ? tag.toLowerCase().split(/[-_]/)[0] : "";
const calculator = "/compute/gpu-training-cost-calculator";

function isToolPage(t) {
  if (!t || t.siteDomain !== "flatkey.ai" || t.channel && t.channel !== "website" ||
      t.loopWork || t.workClass === "internal_linking" ||
      !["landing","optimization","translation","backfill_translation"].includes(t.kind)) return false;
  const path = (t.pageUrl || "").replace(/^https:\/\/flatkey\.ai(?:\/[a-z]{2})?(?=\/)/,"");
  return t.pageType === "tool" || path.startsWith("/tools/") || path === calculator;
}

// A reserved day still consumes capacity. It is not evidence of query language.
// Use the execution day for claims, and the original date for historical views.
function toolNeedsResearch(t, binding, asOf) {
  if (!isToolPage(t) || t.kind !== "landing" || t.pageFollowUp || t.maintenance?.refresh) return false;
  const on = asOf || binding?.date || day(t.dueAt);
  if (on && on < KEYWORD_FROM) return false;
  const word = t.wordLanguage;
  return typeof t.keyword !== "string" || !t.keyword.trim() ||
    typeof t.country !== "string" || !/^[A-Z]{2}$/.test(t.country) || t.country === "ZZ" ||
    t.languageStatus === "mismatch" || typeof word !== "string" ||
    !/^[a-z]{2,3}(?:[-_][a-zA-Z]{2,4})?$/.test(word) || /^(?:unknown|und|mul|zxx|zzz)(?:$|[-_])/i.test(word) ||
    !supported.includes(base(t.language)) || base(word) !== base(t.language) ||
    !!binding && (binding.taskId !== t.id || binding.country !== t.country || binding.language !== t.language);
}

function toolUnit(t) {
  if (!isToolPage(t) || !t.id || !day(t.dueAt) || t.deletedAt) return null;
  const locale = base(t.language);
  if (!supported.includes(locale) || !/^[a-z]{2}(?:[-_][a-z]{2,4})?$/i.test(t.language)) return null;
  let url;
  try { url = new URL(t.pageUrl); } catch { return null; }
  if (t.pageUrl !== "https://flatkey.ai" + url.pathname || !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(url.pathname)) return null;
  const declared = url.pathname.match(/^\/([a-z]{2})(?=\/)/)?.[1];
  if ((declared || "en") !== locale || declared === "en") return null;
  const path = declared ? url.pathname.slice(3) : url.pathname;
  if (/^\/(?:blog|blogs|prompts|models|api|dashboard)(?:\/|$)/.test(path)) return null;
  return {taskId:t.id, language:t.language, locale, pageUrl:t.pageUrl, originalDueAt:t.dueAt};
}

function toolDayAllowed(task, records, now) {
  const today = date.format(now);
  if (today < FROM || !isToolPage(task)) return true;
  const unit = toolUnit(task);
  if (!unit || toolNeedsResearch(task, undefined, today) || !isSeoWorkday(now) || Date.parse(task.dueAt) > +now ||
      +now < Date.parse(today + "T10:15:00+08:00")) return false;
  return !records.some(t => isToolPage(t) && day(t.draftStartedAt) === today &&
    (t.id !== task.id || t.language !== task.language || t.pageUrl !== task.pageUrl));
}

// Evidence comes from the parent task and one exact source version. Remaining
// languages stay attached to that task; this creates no new orders or dates.
function remainingLocales(source, version, verified, requests) {
  const unit = toolUnit(source);
  if (!unit || !version || !Array.isArray(verified) || !Array.isArray(requests)) throw Error("tool_source_unverified");
  const bound = row => row.taskId === source.id && row.sourceVersion === version && row.sourceUrl === source.pageUrl;
  const complete = new Set(verified.filter(row => bound(row) && row.verified === true).map(row => base(row.language)));
  const available = new Set(requests.filter(row => bound(row) && row.eligible === true).map(row => base(row.language)));
  const queue = [unit.locale, ...supported.filter(lang => lang !== unit.locale)].filter(lang => !complete.has(lang));
  const next = complete.has(unit.locale) ? queue.find(lang => available.has(lang)) :
    available.has(unit.locale) ? unit.locale : undefined;
  return {taskId:unit.taskId, sourceVersion:version, next:next ?? null,
    pending:queue.filter(lang => lang !== next), releaseAllowed:false};
}
module.exports = {FROM, isToolPage, toolNeedsResearch, toolUnit, toolDayAllowed, remainingLocales};
