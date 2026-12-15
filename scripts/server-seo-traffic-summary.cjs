const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { bootstrap } = require("./server-seo-report-scalars.cjs");
const { PROPERTY, TIMEZONE, canonical, jobsFor, loadCache, validate } = require("./lib/seo-report-ga4-scalars.cjs");
const origin = "https://flatkey-seo-roadmap.vercel.app";
const exact = (fieldName, value) => ({ filter: { fieldName, stringFilter: { matchType: "EXACT", value, caseSensitive: true } } });
const sha256 = text => createHash("sha256").update(text).digest("hex");

function siteJob(start, end, key, metric, expressions, module = null) {
  return { key, module, date: end, metric, request: {
    dateRanges: [{ startDate: start, endDate: end }], metrics: [{ name: metric }],
    dimensionFilter: { andGroup: { expressions } }, keepEmptyRows: true, metricAggregations: ["TOTAL"], limit: "1",
  } };
}

function trafficSiteJobs(start, end, entryHosts) {
  const hostScope = { filter: { fieldName: "hostName", inListFilter: { values: [...entryHosts], caseSensitive: false } } };
  const startup = [hostScope, exact("eventName", "session_start")];
  // Successful registrations can lack a page hostname. Keep the property-wide
  // event and let GA4 deduplicate totalUsers over the exact requested interval.
  const registration = [exact("eventName", "sign_up_success")];
  return [
    siteJob(start, end, "totalSessions", "sessions", startup),
    siteJob(start, end, "organicSessions", "sessions", [...startup, exact("sessionDefaultChannelGroup", "Organic Search")]),
    siteJob(start, end, "totalRegistrations", "totalUsers", registration),
    siteJob(start, end, "organicRegistrations", "totalUsers", [...registration, exact("firstUserPrimaryChannelGroup", "Organic Search")]),
  ];
}

function trafficPageGroupJobs(date) {
  const { TRAFFIC_PAGE_GROUP_ROUTES } = require("../src/lib/seo-page-group-scope.ts");
  const landing = value => ({ filter: { fieldName: "landingPage", stringFilter: { matchType: "FULL_REGEXP", value, caseSensitive: true } } });
  const website = { filter: { fieldName: "hostName", inListFilter: { values: ["flatkey.ai", "www.flatkey.ai"], caseSensitive: false } } };
  return Object.entries(TRAFFIC_PAGE_GROUP_ROUTES).flatMap(([module, route]) => {
    const expressions = [website, exact("eventName", "session_start"), landing(route.include)];
    if (route.exclude) expressions.push({ notExpression: landing(route.exclude) });
    return [
      siteJob(date, date, "totalSessions", "sessions", expressions, module),
      siteJob(date, date, "organicSessions", "sessions", [...expressions, exact("sessionDefaultChannelGroup", "Organic Search")], module),
    ];
  });
}

function trafficChannelJobs(date) {
  return trafficPageGroupJobs(date).filter(job => job.key === "totalSessions").map(job => ({
    ...job, key: "channels", request: {
      ...job.request, dimensions: [{ name: "sessionDefaultChannelGroup" }], limit: "100",
    },
  }));
}

function trafficDetailJobs(date) {
  return trafficPageGroupJobs(date).filter(job => job.key === "totalSessions").map(job => ({
    ...job, key: "pages", request: {
      ...job.request, dimensions: [{ name: "landingPage" }, { name: "sessionDefaultChannelGroup" }], limit: "10000",
    },
  }));
}

function verifyTrafficJob(job, evidence, now) {
  const byPage = job.key === "pages";
  if (job.key !== "channels" && !byPage) return validate(job, evidence, now);
  const { data } = evidence;
  const { rows = [], rowCount, totals = [] } = data ?? {};
  const expected = job.request.dimensions.map(dimension => dimension.name).join();
  const invalid = reason => ({ value: null, observedAt: evidence.observedAt, reasons: [reason] });
  if (data?.dimensionHeaders?.map(header => header.name).join() !== expected
    || (rowCount ?? 0) !== rows.length || rows.length > Number(job.request.limit) || totals.length !== 1) return invalid("breakdown_unverified");
  const counts = rows.map(row => [row.dimensionValues?.map(dimension => dimension.value) ?? [], row.metricValues?.[0]?.value]);
  if (counts.some(([labels, value]) => labels.length !== job.request.dimensions.length
    || labels.some(label => typeof label !== "string" || !label)
    || labels.at(-1).length > 100 || !/^\d+$/.test(value ?? "") || !Number.isSafeInteger(Number(value)))
    || new Set(counts.map(([labels]) => JSON.stringify(labels))).size !== counts.length) return invalid("breakdown_invalid_rows");
  const scalar = validate(job, { ...evidence, data: { ...data, dimensionHeaders: [], rows: [], rowCount: 0 } }, now);
  if (scalar.value === null) return scalar;
  if (!byPage) return { ...scalar, reportTotal: scalar.value, value: Object.fromEntries(counts.map(([[label], value]) => [label, Number(value)])) };
  const { trafficPageGroup } = require("../src/lib/seo-page-group-scope.ts");
  const pages = new Map();
  for (const [[path, channel], value] of counts) {
    if (!/^\/(?!\/)[^?#]+$/u.test(path) || path.length > 2048
      || trafficPageGroup("https://flatkey.ai" + path) !== job.module) return invalid("breakdown_path_scope");
    const page = pages.get(path) ?? [path, 0, 0];
    page[1] += Number(value);
    if (channel === "Organic Search") page[2] += Number(value);
    pages.set(path, page);
  }
  return { ...scalar, reportTotal: scalar.value, value: [...pages.values()].sort(([a], [b]) => a.localeCompare(b)) };
}

function trafficEvidence(job, verification, hash) {
  const key = job.key === "pages" ? "rows" : job.key === "channels" ? "values" : "value";
  return { [key]: verification.value, ...(verification.reportTotal === undefined ? {} : { reportTotal: verification.reportTotal }), observedAt: verification.observedAt, sourceSha256: hash };
}

function trafficJobs(date, definitions, now) {
  const modules = jobsFor(date, definitions, now).filter(row => row.kind === "module" && row.side === "current");
  return [
    ...trafficSiteJobs(date, date, definitions.entryHosts),
    ...trafficPageGroupJobs(date),
    ...modules.flatMap(row => {
      const expressions = row.request.dimensionFilter.andGroup.expressions;
      return [{ ...row, key: "organicSessions", module: row.key },
        siteJob(date, date, "totalSessions", "sessions", expressions.filter(part => part.filter?.fieldName !== "sessionDefaultChannelGroup"), row.key)];
    }),
  ];
}

function trafficPeriodJobs(range, entryHosts) {
  return trafficSiteJobs(range.start, range.end, entryHosts);
}

async function collectPeriods({ date, output, importing, api, readEvidence, entryHosts, refresh }) {
  const { acquisitionComparisonRanges, previousRange, shiftDay } = require("../src/lib/seo-date-range.ts");
  const { mergeTrafficSummaryPeriod, trafficSummaryPeriodEvidence, trafficSummaryPeriodSchema, TRAFFIC_SUMMARY_PERIOD } = require("../src/lib/seo-traffic-summary.ts");
  const current = { start: shiftDay(date, -6), end: date };
  const { week, month } = acquisitionComparisonRanges(date);
  const targets = new Map([week.previous, week.current, month.previous, month.current].map(range =>
    [range.start + "--" + range.end, { range, refresh: refresh && range.end >= shiftDay(date, -2) }]));
  for (const range of [previousRange(current), current]) targets.set(range.start + "--" + range.end, { range, refresh });
  const receipts = [];
  for (const { range, refresh } of targets.values()) {
    const directory = path.join(output, "periods", range.start + "--" + range.end);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const query = "?" + new URLSearchParams({ view: "period", ...range });
    const before = importing ? (await api(query)).period : null;
    const payload = { kind: TRAFFIC_SUMMARY_PERIOD, ...range, property: PROPERTY, timezone: TIMEZONE };
    const cache = refresh ? [] : await loadCache([directory]);
    for (const job of trafficPeriodJobs(range, entryHosts)) {
      if (before?.[job.key] && !refresh) {
        payload[job.key] = before[job.key];
        continue;
      }
      const cached = cache.flatMap(record => {
        const valid = validate(job, record, new Date());
        return valid.value !== null ? [{ record, valid }] : [];
      }).sort((a, b) => b.valid.observedAt.localeCompare(a.valid.observedAt))[0];
      const source = cached ? { ...cached.record } : await readEvidence(job);
      delete source.cacheArtifact;
      const check = cached?.valid ?? validate(job, source, new Date());
      const bytes = JSON.stringify(source, null, 2) + "\n";
      const hash = sha256(bytes);
      await fs.writeFile(path.join(directory, job.key + "-" + hash.slice(0, 12) + "-source.json"), bytes, { mode: 0o600 });
      payload[job.key] = check.value === null ? before?.[job.key] ?? null : {
        value: check.value, observedAt: check.observedAt, sourceSha256: hash,
      };
    }
    const record = trafficSummaryPeriodSchema.parse(payload);
    const metrics = trafficSummaryPeriodEvidence(record);
    if (importing && metrics.some(Boolean) && canonical(before) !== canonical(record)) {
      let error;
      try { await api("", record); } catch (failure) { error = failure; }
      const { period } = await api(query);
      if (canonical(period) !== canonical(mergeTrafficSummaryPeriod(before, record))) throw error ?? Error("traffic_period_production_readback_mismatch");
    }
    await fs.writeFile(path.join(directory, "traffic-period-receipt.json"), JSON.stringify({ record, imported: importing }, null, 2) + "\n", { mode: 0o600 });
    receipts.push({ ...range, sessions: record.totalSessions?.value ?? null, organicSessions: record.organicSessions?.value ?? null,
      registrations: record.totalRegistrations?.value ?? null, organicRegistrations: record.organicRegistrations?.value ?? null,
      complete: metrics.every(Boolean) });
  }
  console.log(JSON.stringify({ periods: receipts, imported: importing }));
  if (receipts.some(period => !period.complete)) process.exitCode = 2;
}

async function run() {
  bootstrap();
  const { closedTrafficSummaryDay, mergeTrafficSummaryDay, trafficSummaryDaySchema, TRAFFIC_SUMMARY_KIND, TRAFFIC_SUMMARY_MODULES } = require("../src/lib/seo-traffic-summary.ts");
  const { getGoogleReadAccessToken } = require("../src/lib/google-read-auth.ts");
  const { PILLAR_PAGE_GROUPS } = require("../src/lib/weekly-page-visitors.ts");
  const { DAILY_SEO_PAGE_GROUPS } = require("../src/lib/daily-seo-page-groups.ts");
  const { FLATKEY_ENTRY_HOSTS } = require("../src/lib/ga4-host-scope.ts");
  const now = new Date(), option = name => process.argv.find(arg => arg.startsWith("--" + name + "="))?.split("=").slice(1).join("=");
  const date = option("date") ?? closedTrafficSummaryDay(now);
  const output = path.resolve(option("out") ?? path.join(".local", "seo-traffic-summary", date));
  const importing = process.argv.includes("--import");
  let token = process.env.SEO_IMPORT_TOKEN;
  if (importing && !token && option("settings")) {
    const { tokenFile } = JSON.parse(await fs.readFile(option("settings"), "utf8"));
    const stat = await fs.lstat(tokenFile);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw Error("collector_token_file_permissions");
    token = (await fs.readFile(tokenFile, "utf8")).trim();
  }
  if (importing && !token) throw Error("missing_seo_import_token");
  const api = async (suffix, body) => {
    const response = await fetch(origin + "/api/seo/traffic-summary" + suffix, { method: body ? "POST" : "GET", redirect: "error",
      headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw Error("traffic_summary_platform_" + response.status);
    return response.json();
  };
  let google;
  const readEvidence = async item => {
    try {
      google ??= await getGoogleReadAccessToken("https://www.googleapis.com/auth/analytics.readonly");
      const response = await fetch("https://analyticsdata.googleapis.com/v1beta/properties/" + PROPERTY + ":runReport",
        { method: "POST", headers: { authorization: "Bearer " + google, "content-type": "application/json" },
          body: JSON.stringify(item.request), redirect: "error", signal: AbortSignal.timeout(45000) });
      return { propertyId: PROPERTY, request: item.request, status: response.status, observedAt: new Date().toISOString(), data: await response.json() };
    } catch (error) {
      return { propertyId: PROPERTY, request: item.request, status: null, observedAt: new Date().toISOString(), error: error.code ?? "source_unavailable" };
    }
  };
  const refresh = process.argv.includes("--refresh");
  const collect = () => collectPeriods({ date, output, importing, api, readEvidence, entryHosts: FLATKEY_ENTRY_HOSTS, refresh });
  if (process.argv.includes("--periods-only")) return collect();
  const pageGroupsOnly = process.argv.includes("--page-groups-only");
  if (pageGroupsOnly && !option("date")) throw Error("page_groups_only_requires_date");
  const dayQuery = "?date=" + encodeURIComponent(date);
  const before = importing ? (await api(dayQuery)).day : null;
  const allJobs = [...trafficJobs(date, { pillars: PILLAR_PAGE_GROUPS, pageGroups: DAILY_SEO_PAGE_GROUPS, entryHosts: FLATKEY_ENTRY_HOSTS }, now), ...trafficChannelJobs(date), ...trafficDetailJobs(date)];
  const jobs = pageGroupsOnly ? allJobs.filter(job => job.module === "modelDetail" || job.module === "blogArticle") : allJobs;
  const day = { kind: TRAFFIC_SUMMARY_KIND, date, property: PROPERTY, timezone: TIMEZONE,
    site: { totalSessions: null, organicSessions: null, totalRegistrations: null, organicRegistrations: null },
    modules: Object.fromEntries(TRAFFIC_SUMMARY_MODULES.map(([key]) => [key, { totalSessions: null, organicSessions: null }])) };
  const store = (target, name, value) => { (target ? day.modules[target] : day.site)[name] = value; };
  const oldValue = item => (item.module ? before?.modules?.[item.module] : before?.site)?.[item.key];
  const base = path.join(output, "sources");
  await fs.mkdir(base, { recursive: true, mode: 0o700 });
  let requests = 0;
  const missing = [];
  const cached = refresh ? [] : await loadCache([base]);
  const pending = jobs.filter(item => refresh || !oldValue(item));
  for (const item of jobs) {
    if (["pages", "channels"].includes(item.key) && day.modules[item.module].totalSessions?.value === 0 && !oldValue(item)) continue;
    if (!pending.includes(item)) {
      store(item.module, item.key, oldValue(item));
      continue;
    }
    let evidence = cached.filter(row => verifyTrafficJob(item, row, new Date()).value !== null)
      .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
    if (evidence) {
      evidence = { ...evidence };
      delete evidence.cacheArtifact;
    } else {
      requests++;
      evidence = await readEvidence(item);
    }
    const verification = verifyTrafficJob(item, evidence, new Date()), bytes = JSON.stringify(evidence, null, 2) + "\n";
    const hash = sha256(bytes);
    await fs.writeFile(path.join(base, (item.module ?? "site") + "-" + item.key + "-" + hash.slice(0, 12) + "-source.json"), bytes, { mode: 0o600 });
    const value = verification.value === null ? oldValue(item) ?? null : trafficEvidence(item, verification, hash);
    if (value === null) missing.push({ module: item.module, key: item.key, reasons: verification.reasons });
    store(item.module, item.key, value);
  }
  const record = trafficSummaryDaySchema.parse(day);
  const manifest = { record, missing, requests, reused: jobs.length - requests, readback: null };
  if (importing && pending.length && missing.length < jobs.length) {
    await fs.writeFile(path.join(output, "traffic-summary-submission.json"), JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
    let write, writeError;
    try { write = await api("", record); } catch (error) { writeError = error; }
    const { day: readback } = await api(dayQuery);
    if (canonical(readback) !== canonical(mergeTrafficSummaryDay(before, record))) throw writeError ?? Error("traffic_summary_production_readback_mismatch");
    manifest.readback = write ?? { date, complete: missing.length === 0, verifiedAfterAmbiguousResponse: true };
  } else if (before) {
    manifest.readback = { date, complete: missing.length === 0, replay: true };
  }
  const file = path.join(output, "traffic-summary-receipt.json");
  await fs.writeFile(file, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  console.log(JSON.stringify({ date, requests, missing: missing.length, readback: manifest.readback, file }));
  if (pageGroupsOnly && missing.length) process.exitCode = 2;
  if ((importing && !option("date")) || process.argv.includes("--with-periods")) await collect();
}

module.exports = { trafficJobs, trafficPeriodJobs, trafficChannelJobs, trafficDetailJobs, verifyTrafficJob };
if (require.main === module) run().catch(error => { console.error(error.message); process.exitCode = 1; });
