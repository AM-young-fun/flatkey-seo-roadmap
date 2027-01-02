"use strict";
// Shared task classification must remain usable by the client without loading
// the server's evidence hashing and advance-approval implementation.
const {isSeoWorkday}=require("./seo-workday.cjs");
const {JP_FROM,fixedSlots,locale:locales}=require("./flatkey-signals.cjs");
const {hasBlogYear}=require("./flatkey-blog-url.cjs");
const START="2026-12-18";
const stamp=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const day=t=>Number.isFinite(Date.parse(t))?stamp.format(new Date(t)):"";
const approvedTool="https://flatkey.ai/compute/gpu-training-cost-calculator";
function category(t) {
  if(t?.siteDomain!=="flatkey.ai" || t.channel==="product" || t.channel==="github" || t.loopWork ||
      t.workClass==="internal_linking")return;
  if(t.kind==="blog")return "new";
  if(t.kind==="optimization" && (t.pageType==="blog" || /\/blogs?\//i.test(t.pageUrl||"")))return "refresh";
  if(t.kind==="landing" || t.kind==="cluster")return "tool";
}
function managed(t) {
  return !!category(t) && day(t.dueAt)>=START;
}
function canonical(raw) {
  try {
    const u=new URL(raw);
    if(u.origin==="https://flatkey.ai"&&raw===u.origin+u.pathname&&!u.pathname.includes("//")&&u.pathname!=="/")return u.pathname;
  }catch{return "";}
  return "";
}
function localeFor(t) {
  if(!Object.hasOwn(locales,t.country))return "";
  if(t.country==="JP"&&(day(t.dueAt)<JP_FROM||t.wordLanguage!=="ja"||
    t.queryLanguage!==undefined&&t.queryLanguage!=="ja"))return "";
  const locale=locales[t.country], prefix=locale.slice(0,2);
  const match=x=>typeof x==="string" && [prefix,locale?.toLowerCase()].includes(x.replace("_","-").toLowerCase());
  return locale&&match(t.language)&&(!t.wordLanguage||match(t.wordLanguage))?locale:"";
}
function qualification(t,existing=new Set()) {
  const issue=scopeIssue(t,existing);
  return issue||(category(t)==="new"&&hasBlogYear(t.pageUrl)?"unconfirmed":"");
}
// An existing publication consumes its original capacity even when its URL
// can no longer be proposed for a new article.
function scopeIssue(t,existing=new Set()) {
  const kind=category(t),path=canonical(t.pageUrl);
  if(!kind || !path || !t.keyword?.trim() || !t.id || !day(t.dueAt) || !isSeoWorkday(new Date(t.dueAt)))return "unconfirmed";
  if(kind==="tool"){
    if(existing.has(t.pageUrl)||t.pageFollowUp||/locali[sz]ation|translation/i.test(t.id)||
       /^\/[a-z]{2}(?:-[a-z]{2})?\//i.test(path))return "existing";
    // A path containing 'tools' can also be a marketing article. Require an
    // explicit tool record, or the pinned, already researched calculator.
    if(t.kind!=="landing" || (t.pageType!=="tool" && !(t.id==="seo-20261225-flatkey-us-gpu-training-cost-calculator"&&
       t.pageUrl===approvedTool&&t.country==="US"&&t.language==="en")) || /^\/(?:blog|models|prompts)(?:\/|$)/.test(path))return "not_tool";
    return "";
  }
  const locale=localeFor(t);
  if(!locale)return "market";
  const base=locale==="en-US"?"":"/"+locale.slice(0,2);
  if(!path.startsWith(base+"/blog/")||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path.slice(base.length+6)))return "unconfirmed";
  if(kind==="new"&&existing.has(t.pageUrl))return "existing";
  return "";
}
function executionMap(weeks) {
  const result=new Map();
  for(const w of weeks)for(const row of w.items)if(!result.has(row.taskId)||row.date)result.set(row.taskId,row);
  return result;
}
const CUTOVER="2026-12-21";
const shift=(d,i)=>new Date(Date.parse(d)+86400000*i).toISOString().slice(0,10);
function workdays(start) {
  return Array.from({length:7},(_,i)=>shift(start,i)).filter(d=>isSeoWorkday(new Date(d+"T12:00:00+08:00")));
}
function weekTemplate(start) {
  const dates=workdays(start);
  const slots=start>=JP_FROM?dates.flatMap(fixedSlots):dates.flatMap(date=>Object.entries(locales).flatMap(([country,language])=>
    country==="JP"?[]:["new","refresh"].map(kind=>({date,kind,country,language,taskId:null}))));
  return {start,end:shift(start,6),dates,slots,toolCap:dates.length?2:0};
}
function editorialSlots(start) {
  return workdays(start).filter(d=>d>=CUTOVER).flatMap(fixedSlots);
}
module.exports={CUTOVER,shift,workdays,weekTemplate,editorialSlots,JP_FROM,executionMap,START,stamp,day,canonical,category,managed,localeFor,qualification,scopeIssue};
