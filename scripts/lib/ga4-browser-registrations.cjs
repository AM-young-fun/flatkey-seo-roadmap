"use strict";

// One GA4 event report. Weekly distinct users come from the report itself.
// A missing daily row is never materialized, even when event totals balance.
const scope = {
  schema: "browser-ga4-registrations-v1",
  source: "Google Analytics 4 browser UI",
  property: "541304395",
  timeZone: "America/Los_Angeles",
  channel: "^Organic Search$",
  host: "^(www\\.|console\\.)?flatkey\\.ai$",
  event: "^(sign_up|sign_up_success)$",
  reportedEvent: "sign_up_success",
  availablePercent: 100,
};
const countries = ["US", "ES", "BR", "JP"];
const exact = (obj, keys) => !!obj && typeof obj === "object" && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const count = n => Number.isSafeInteger(n) && n >= 0;
const metrics = row => count(row.events) && count(row.users) && row.users <= row.events;
const date = s => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const aggregate = (total, parts) => total.events === parts.reduce((n, r) => n + r.events, 0) &&
  parts.every(r => r.users <= total.users) && total.users <= parts.reduce((n, r) => n + r.users, 0);

function validRegistrations(doc, asOf = Date.now()) {
  if (!exact(doc, [...Object.keys(scope), "start", "end", "observedAt", "events", "users", "markets", "days"]) ||
      !Object.entries(scope).every(([k, v]) => doc[k] === v) || !metrics(doc) ||
      !date(doc.start) || !date(doc.end) || Date.parse(doc.end) - Date.parse(doc.start) !== 6 * 86400000 ||
      typeof doc.observedAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(doc.observedAt) ||
      !date(doc.observedAt.slice(0, 10)) || !Number.isFinite(asOf) ||
      !Number.isFinite(Date.parse(doc.observedAt)) || Date.parse(doc.observedAt) > asOf ||
      doc.end >= new Intl.DateTimeFormat("en-CA", {timeZone:scope.timeZone}).format(new Date(doc.observedAt)) ||
      !Array.isArray(doc.markets) || doc.markets.length !== countries.length ||
      !Array.isArray(doc.days) || doc.days.length > 7 * countries.length) return false;
  const seen = new Set(), grouped = new Map();
  for (const item of doc.markets) {
    if (!exact(item, ["market", "events", "users"]) || !countries.includes(item.market) ||
        grouped.has(item.market) || !metrics(item)) return false;
    grouped.set(item.market, []);
  }
  for (const item of doc.days) {
    if (!exact(item, ["market", "date", "events", "users"]) || !grouped.has(item.market) ||
        !date(item.date) || item.date < doc.start || item.date > doc.end || !metrics(item)) return false;
    const key = item.market + item.date;
    if (seen.has(key)) return false;
    seen.add(key);
    grouped.get(item.market).push(item);
  }
  return aggregate(doc, doc.markets) && doc.markets.every(item => aggregate(item, grouped.get(item.market)));
}

module.exports = {validRegistrations};
