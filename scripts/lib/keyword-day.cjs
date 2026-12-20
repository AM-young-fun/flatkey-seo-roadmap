"use strict";
// One property, two non-additive views. A complete response means all available API
// pages were read. It does not include anonymised queries or impute missing rows.
const KIND = "flatkey-keywords-v1";
const PROPERTY = "sc-domain:flatkey.ai";
const ROWS = 25_000;
const DIMENSIONS = { byProperty: ["country", "query"], byPage: ["country", "page", "query"] };
const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
const shift = (date, days) => new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
function validDay(date) {
  return typeof date === "string" && /^\d{4}-\d\d-\d\d$/.test(date)
    && Number.isFinite(Date.parse(date)) && shift(date, 0) === date;
}
const validTime = (value, now) => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  && Date.parse(value) <= now.getTime() + 300_000 && new Date(value).toISOString() === value;
const keys = (obj, allowed) => obj && typeof obj === "object" && !Array.isArray(obj)
  && Object.keys(obj).length === allowed.length && allowed.every(k => Object.hasOwn(obj, k));
function validUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.port && !url.username && !url.password &&
      (url.hostname === "flatkey.ai" || url.hostname.endsWith(".flatkey.ai"));
  } catch { return false; }
}
function validateRows(rows, group) {
  if (!Object.hasOwn(DIMENSIONS, group) || !Array.isArray(rows) || rows.length >= 2 * ROWS) throw Error("row_limit");
  const size = DIMENSIONS[group].length;
  const seen = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== size + 3) throw Error("invalid_shape");
    const labels = row.slice(0, size);
    const [clicks, impressions, position] = row.slice(size);
    if (!labels.every(label => typeof label === "string" && label.trim().length > 0)
      || !/^[a-z]{3}$/.test(labels[0]) || group === "byPage" && !validUrl(labels[1])
      || !Number.isSafeInteger(clicks) || clicks < 0 || !Number.isSafeInteger(impressions) || impressions < 1
      || !Number.isFinite(position) || position <= 0) throw Error("invalid_row");
    const key = JSON.stringify(labels);
    if (seen.has(key)) throw Error("duplicate_row");
    seen.add(key);
  }
  return rows;
}
function validateDay(data, now = new Date()) {
  if (!keys(data, ["kind", "property", "date", "dataState", "type", "complete", "observedAt", "byProperty", "byPage"])
    || data.kind !== KIND || data.property !== PROPERTY || data.type !== "web" || data.complete !== true || data.dataState !== "final"
    || !validDay(data.date) || data.date >= la.format(now) || !validTime(data.observedAt, now)) throw Error("invalid_day");
  for (const [group, fields] of Object.entries(DIMENSIONS)) {
    const result = data[group];
    if (!keys(result, ["aggregationType", "dimensions", "observedAt", "rows", "pageSizes"])
      || result.aggregationType !== group || JSON.stringify(result.dimensions) !== JSON.stringify(fields)
      || !validTime(result.observedAt, now) || result.observedAt > data.observedAt
      || la.format(new Date(result.observedAt)) <= data.date) throw Error("invalid_source");
    const count = validateRows(result.rows, group).length;
    const expected = count >= ROWS ? [ROWS, count - ROWS] : [count];
    if (JSON.stringify(expected) !== JSON.stringify(result.pageSizes)) throw Error("incomplete_pages");
  }
  return data;
}
module.exports = { KIND, PROPERTY, ROWS, DIMENSIONS, shift, validDay, validateRows, validateDay };
