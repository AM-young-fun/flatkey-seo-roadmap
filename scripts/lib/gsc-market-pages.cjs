"use strict";
// Weekly totals use the same aggregation as their daily input. Site metrics
// and byPage controls have different counting rules and must never be added.
const countries = ["US","ES","BR","JP"];
const keys = (value, fields) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(k=>Object.hasOwn(value,k));
const day = d => typeof d==="string" && /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
const time = t => typeof t==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(t) &&
  Number.isFinite(Date.parse(t)) && new Date(t).toISOString()===t;
const pair = p => Array.isArray(p) && p.length===2 &&
  p.every(v=>Number.isSafeInteger(v) && v>=0 && v<=Number.MAX_SAFE_INTEGER/28);
function validMarketPages(report, asOf = Date.now()) {
  if (!keys(report,["schema","property","source","type","start","end","verifiedAt","days"]) ||
      report.schema!=="browser-gsc-market-v1" || report.property!=="sc-domain:flatkey.ai" ||
      report.source!=="Google Search Console browser UI" || report.type!=="Web" ||
      !day(report.start) || !day(report.end) || Date.parse(report.end)-Date.parse(report.start)!==6*86400000 ||
      !time(report.verifiedAt) || !Number.isFinite(asOf) || Date.parse(report.verifiedAt)>asOf ||
      !Array.isArray(report.days) || report.days.length!==28) return false;
  const seen=new Set(), pacific=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"});
  for (const row of report.days) {
    if (!keys(row,["market","date","observedAt","visibleRows","site","pageView","officialByPage"]) ||
        !countries.includes(row.market) || !day(row.date) || row.date<report.start || row.date>report.end ||
        !time(row.observedAt) || row.observedAt>report.verifiedAt || report.end>=pacific.format(new Date(row.observedAt)) ||
        !Number.isInteger(row.visibleRows) || row.visibleRows<1 || row.visibleRows>=1000 ||
        ![row.site,row.pageView,row.officialByPage].every(pair) ||
        row.pageView.some((v,i)=>v>row.officialByPage[i])) return false;
    seen.add(row.market+"/"+row.date);
  }
  return seen.size===28;
}
module.exports = {validMarketPages};
