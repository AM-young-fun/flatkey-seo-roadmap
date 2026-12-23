"use strict";

// Offline only. No credentials, remote calls, writes or collector registration.
// Use projectClusterAttribution(privateRoot) on the server with a trusted root.
// Never serialize the input bundle or expose reportDefinitions as a public API.
const { isDeepStrictEqual: same } = require("node:util");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { URL } = require("node:url");

const LA = "America/Los_Angeles";
const BJ = "Asia/Shanghai";
const sites = [
  { id: "rackrate", domain: "rackrate.org", source: "rackrate", property: "558899190", zone: BJ,
    paths: ["/providers/flatkey"], campaigns: ["gpu_quote"], actions: ["quote_started", "brief_copied", "offer_viewed"] },
  { id: "modelfit", domain: "modelfit.cc", source: "modelfit", property: "558978062", zone: BJ,
    paths: ["/", "/calculator", "/models/qwen3-8b", "/hardware/nvidia-h100-80gb", "/calculators/kv-cache",
      "/calculators/model-memory", "/calculators/multi-gpu", "/guides/llm-vram-calculator"],
    campaigns: ["model_fit", "model_profile", "hardware_profile", "specialized_calculator", "llm_deployment_research"],
    actions: ["fit_result_viewed", "launch_command_copied", "fit_conversion_clicked"] },
  { id: "rouge-cue", domain: "rougecue.org", source: "rouge_cue", property: "565596386", zone: LA,
    paths: ["/create", "/zh/create"], campaigns: ["video_prompt", "image_prompt"], actions: ["click"] },
];
const flatkey = "541304395";
const entryHosts = ["flatkey.ai", "www.flatkey.ai", "console.flatkey.ai"];
const businessHosts = Object.freeze([...entryHosts, "router.flatkey.ai"]);
const conversionEvents = Object.freeze(["gpu_rental_success", "first_model_success", "first_payment_completed", "purchase"]);
function referralLanding(id, campaign) {
  if (!sites.find(site => site.id === id)?.campaigns.includes(campaign)) return null;
  if (id === "rackrate") return "https://flatkey.ai/compute";
  if (id === "rouge-cue") return "https://console.flatkey.ai/playground";
  return campaign === "llm_deployment_research" ? "https://flatkey.ai/compute/prices" :
    "https://console.flatkey.ai/compute/market";
}
const registration = ["sign_up_success", "sign_up"];
const downstream = ["page_view", "cta_click", "flow_step", "content_engagement", "prompt_copy", ...registration, ...conversionEvents];
const clickEvents = ["flatkey_website_clicked", "flatkey_console_clicked"];
const sourceEvents = site => ["page_view", "user_engagement", "outbound_click", ...clickEvents, ...site.actions];
const inList = (fieldName, ...values) => ({ filter: { fieldName, inListFilter: { values, caseSensitive: true } } });
const host = (...values) => ({ filter: { fieldName: "hostName", inListFilter: { values, caseSensitive: false } } });
const shift = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
const day = (date, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(date));
const validDay = date => typeof date === "string" && /^20\d\d-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) && shift(date, 0) === date;
const sample = site => [...new Set(["/", ...site.paths])];

// Exact request contracts let a caller replay private, already authorized reads.
// Users are measured once over the period, never summed across dates or events.
function reportDefinitions(start, end) {
  if (!validDay(start) || !validDay(end) || end < start || end > shift(start, 27)) throw Error("invalid-window");
  const defs = {};
  function ga(key, property, filters, metrics, dimensions = []) {
    const names = fields => fields.map(name => ({ name }));
    defs[key] = { kind: "ga4", property, request: {
      dateRanges: [{ startDate: start, endDate: end }], metrics: names(metrics), dimensions: names(dimensions),
      dimensionFilter: { andGroup: { expressions: filters } }, keepEmptyRows: true, limit: "100",
    } };
  }
  const events = (key, property, filters, names) =>
    ga(key, property, [...filters, inList("eventName", ...names)], ["eventCount", "totalUsers"], ["eventName"]);
  events("destination", flatkey, [host(...businessHosts)], downstream);
  for (const s of sites) {
    const { domain, source, property, id } = s;
    const rouge = id === "rouge-cue";
    const local = host(...(rouge ? [domain] : [domain, "www." + domain]));
    const sessions = ["sessions", "totalUsers", "engagedSessions"];
    ga(id + ".traffic", property, [local], sessions);
    ga(id + ".organic", property, [local, inList("sessionDefaultChannelGroup", "Organic Search")], sessions);
    events(id + ".activity", property, [local], sourceEvents(s));
    events(id + ".onsite", property, [local], [...registration, "generate_lead", ...conversionEvents]);
    if (!rouge) ga(id + ".custom", property, [local, inList("eventName", ...clickEvents)], ["eventCount", "totalUsers"]);
    ga(id + ".link", property, [local, inList("eventName", "click"), inList("linkDomain", ...entryHosts)], ["eventCount", "totalUsers"]);
    const tagged = [inList("sessionSource", source), inList("sessionMedium", "referral")];
    const referrals = [inList("sessionSource", domain, "www." + domain), inList("sessionMedium", "referral")];
    const anySource = [inList("sessionSource", source, domain, "www." + domain), inList("sessionMedium", "referral")];
    ga(id + ".utm", flatkey, [host(...entryHosts), ...tagged], sessions);
    ga(id + ".hosts", flatkey, [host(...entryHosts), ...tagged], sessions, ["hostName"]);
    ga(id + ".campaign", flatkey, [host(...entryHosts), ...tagged, inList("sessionCampaignName", ...s.campaigns)], sessions, ["sessionCampaignName"]);
    ga(id + ".referral", flatkey, [host(...entryHosts), ...referrals], sessions);
    ga(id + ".referrer", flatkey, [host(...entryHosts), inList("eventName", "page_view"),
      { filter: { fieldName: "pageReferrer", stringFilter: { matchType: "FULL_REGEXP",
        value: "^https?://(www\\.)?" + domain.replace(".", "\\.") + "(/.*)?$", caseSensitive: false } } }], ["eventCount", "totalUsers"]);
    events(id + ".behavior", flatkey, [host(...businessHosts), ...anySource], downstream);
    ga(id + ".registered", flatkey, [host(...businessHosts), ...anySource, inList("eventName", ...registration)], ["totalUsers"]);
    ga(id + ".success", flatkey, [host(...businessHosts), ...anySource, inList("eventName", "sign_up_success")], ["totalUsers"]);
    ga(id + ".purchase", flatkey, [host(...businessHosts), ...anySource, inList("eventName", "purchase")], ["eventCount", "totalUsers"]);
    ga(id + ".acquired", flatkey, [host(...businessHosts), inList("firstUserSource", source, domain, "www." + domain),
      inList("firstUserMedium", "referral"), inList("eventName", ...registration)], ["totalUsers"]);
    const siteUrl = rouge ? "sc-domain:" + domain : "https://" + domain + "/";
    defs[id + ".search"] = { kind: "gsc", property: siteUrl, request: {
      startDate: start, endDate: end, type: "web", dataState: "final", aggregationType: "byProperty", dimensions: ["date"], rowLimit: 28,
    } };
    for (const [index, path] of sample(s).entries()) {
      defs[id + ".index" + index] = { kind: "inspection", property: siteUrl,
        request: { siteUrl, inspectionUrl: "https://" + domain + path, languageCode: "en-US" } };
    }
  }
  return defs;
}

const count = n => Number.isSafeInteger(n) && n >= 0;
const isoTime = value => typeof value === "string" && /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  && Number.isFinite(Date.parse(value));
const hash = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const fromNames = (names, fn) => Object.fromEntries(names.map(n => [n, fn(n)]));
const issue = status => ({ status, values: null });

function readGa(data, request, zone) {
  const meta = data?.metadata;
  if (meta?.timeZone !== zone) return issue("timezone");
  if (meta.subjectToThresholding || meta.dataLossFromOtherRow || meta.samplingMetadatas?.length ||
      meta.schemaRestrictionResponse?.activeMetricRestrictions?.length || meta.dataTruncationReasons?.length ||
      meta.emptyReason) return issue("limited");
  const rows = data.rows ?? [];
  if (!Array.isArray(rows) || (data.rowCount ?? rows.length) !== rows.length || rows.length > +request.limit)
    return issue("incomplete");
  if (!rows.length) return issue("no-row");
  const metrics = request.metrics.map(m => m.name);
  const dimension = request.dimensions[0]?.name;
  if (!["analyticsData#runReport","ga4-browser-table"].includes(data.kind) || !same(data.dimensionHeaders ?? [], request.dimensions) ||
      !same(data.metricHeaders, metrics.map(name => ({ name, type: "TYPE_INTEGER" })))) return issue("schema");
  const allowed = dimension && request.dimensionFilter.andGroup.expressions
    .find(x => x.filter.fieldName === dimension).filter.inListFilter.values;
  const seen = new Map();
  for (const row of rows) {
    const fields = row?.dimensionValues ?? [];
    const key = dimension ? fields[0]?.value : "total";
    if (!Array.isArray(fields) || fields.length !== request.dimensions.length || (dimension && !allowed.includes(key)) ||
        seen.has(key) || !Array.isArray(row?.metricValues) || row.metricValues.length !== metrics.length)
      return issue("invalid-row");
    const values = row.metricValues.map(m => m?.value);
    if (!values.every(n => typeof n === "string" && /^\d+$/.test(n) && count(Number(n)))) return issue("invalid-count");
    seen.set(key, Object.fromEntries(metrics.map((m, i) => [m, Number(values[i])])));
  }
  return { status: "verified", values: dimension ? fromNames(allowed, key => seen.get(key) ?? null) : seen.get("total") };
}

function aggregateOnly(data, request) {
  const fields = ["kind", "metadata", "dimensionHeaders", "metricHeaders", "rowCount", "rows"];
  const fieldsOnly = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
  if (!fieldsOnly(data, fields) || !["analyticsData#runReport","ga4-browser-table"].includes(data.kind) ||
      !fieldsOnly(data.metadata, ["currencyCode", "timeZone", "subjectToThresholding", "dataLossFromOtherRow"]) ||
      ["subjectToThresholding", "dataLossFromOtherRow"].some(key => data.metadata[key] !== undefined && data.metadata[key] !== false) ||
      (data.metadata.currencyCode !== undefined && !/^[A-Z]{3}$/.test(data.metadata.currencyCode)) ||
      (Object.hasOwn(data, "rows") && !Array.isArray(data.rows)) ||
      (Object.hasOwn(data, "rowCount") && !Number.isSafeInteger(data.rowCount))) return false;
  const metrics = request.metrics.map(({ name }) => ({ name, type: "TYPE_INTEGER" }));
  return same(data.metricHeaders, metrics) && same(data.dimensionHeaders ?? [], request.dimensions) &&
    (data.rows ?? []).every(row => fieldsOnly(row, ["dimensionValues", "metricValues"]) &&
      (row.dimensionValues ?? []).every(field => fieldsOnly(field, ["value"]) && Object.hasOwn(field, "value")) &&
      row.metricValues.every(field => fieldsOnly(field, ["value"]) && Object.hasOwn(field, "value")));
}

function readSearch(data, start, end) {
  const expected = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const dates = new Set();
  let clicks = 0, impressions = 0, weighted = 0, visibleDays = 0;
  const summary = status => ({ status, expectedDays: expected, reportedDays: dates.size, timeZone: LA,
    clicks: null, impressions: null, ctr: null, averagePosition: null, visibleDays: null, serpRank: null });
  if (!Array.isArray(data?.rows) || data.responseAggregationType !== "byProperty") return summary("missing-or-invalid");
  for (const r of data.rows) {
    const date = r?.keys?.[0];
    if (!same(r?.keys, [date]) || !validDay(date) || date < start || date > end || dates.has(date) ||
        !count(r.clicks) || !count(r.impressions) || r.clicks > r.impressions ||
        (r.impressions && (!Number.isFinite(r.position) || r.position < 1))) return summary("invalid-row");
    dates.add(date);
    clicks += r.clicks;
    impressions += r.impressions;
    if (r.impressions) { weighted += r.position * r.impressions; visibleDays++; }
  }
  if (dates.size !== expected || data.metadata?.first_incomplete_date || data.metadata?.firstIncompleteDate)
    return summary("incomplete");
  if (!count(clicks) || !count(impressions) || !Number.isFinite(weighted)) return summary("invalid-count");
  return { ...summary("verified"), clicks, impressions, visibleDays, ctr: impressions ? clicks / impressions : null,
    averagePosition: impressions ? weighted / impressions : null };
}

function inspect(site, get, checkedAt) {
  const paths = sample(site);
  let reported = 0, passed = 0, selfCanonical = 0, unknownToGoogle = 0, preReleaseCrawls = 0;
  for (const i of paths.keys()) {
    const d = get("index" + i)?.data;
    if (!["PASS", "FAIL", "NEUTRAL", "PARTIAL"].includes(d?.verdict)) continue;
    reported++;
    if (d.verdict === "PASS") {
      passed++;
      if (d.canonicalMatch === true) selfCanonical++;
    }
    if (d.verdict === "NEUTRAL" && d.coverageState === "URL is unknown to Google") unknownToGoogle++;
    if (checkedAt && isoTime(d.lastCrawlTime) && Date.parse(d.lastCrawlTime) < Date.parse(checkedAt)) preReleaseCrawls++;
  }
  return { scope: "home-and-verified-link-pages", sampled: paths.length, reported, missing: paths.length - reported,
    passed: reported ? passed : null, selfCanonicalPasses: reported ? selfCanonical : null,
    unknownToGoogle: reported ? unknownToGoogle : null, crawledBeforeReadback: checkedAt && reported ? preReleaseCrawls : null,
    sitewideIndexed: null };
}

// Historical US targets with verified positions only. Pending targets and GSC averages
// do not participate in the denominator and this is not a live keyword lookup.
function rankedSample(snapshot, domain, start, end) {
  const rows = snapshot?.targets;
  if (!Array.isArray(rows) || !rows.length || !hash(snapshot.sha256) ||
      !same(snapshot.pagination, { page: 1, pageCount: 1, total: rows.length })) return null;
  const seen = new Set();
  const dates = new Set();
  let best = 100, top10 = 0, top50 = 0;
  for (const t of rows) {
    if (!t || t.site !== domain || t.country !== "US" || t.rankSource !== "serp" ||
        !isoTime(t.checkedAt) || typeof t.id !== "string" || !t.id || seen.has(t.id) ||
        !count(t.rank) || t.rank < 1 || t.rank > 100 || typeof t.rankUrl !== "string" ||
        !t.rankUrl.startsWith("https://" + domain + "/") || !Array.isArray(t.publishedUrls) ||
        !t.publishedUrls.includes(t.rankUrl)) return null;
    const date = day(t.checkedAt, BJ);
    if (date < start || date > end) return null;
    dates.add(date);
    seen.add(t.id);
    best = Math.min(best, t.rank);
    if (t.rank <= 10) top10++;
    if (t.rank <= 50) top50++;
  }
  if (dates.size !== 1) return null;
  return { market: "US", checkedDayBeijing: [...dates][0], rankedTargets: seen.size, top10, top50, best };
}

function release(site, input, asOf) {
  const { id, domain, source, paths } = site;
  const manifest = input.production;
  const s = manifest?.sites?.[id], receipt = input.deployments?.[id], ci = receipt?.ci;
  const checks = receipt?.checks;
  const invalid = { status: "unverified", checkedAt: null, links: null, pages: null, suppressedReferrers: null,
    contentTagged: null, customClickHandler: null, conditionalTag: null, createNoindex: null };
  if (manifest?.status !== "verified_live" || !isoTime(manifest.checkedAt) || day(manifest.checkedAt, BJ) > asOf ||
      s?.receipt !== id + "-production.json" || ci?.site !== id || ci.status !== "completed" || ci.result !== "success" ||
      ci.jobs?.["ecs-deploy"]?.status !== "success" || !/^[a-f0-9]{40}$/.test(ci.sha) || ci.sha !== s.deployed ||
      !ci.url || ci.url !== s.run || ci.branch !== s.branch || !Array.isArray(checks) ||
      checks.length !== s.productionChecks) return invalid;
  const expected = new Set(paths.map(path => "https://" + domain + path));
  if (id === "rackrate") expected.add("https://rackrate.org/logos/flatkey.svg");
  if (id === "rouge-cue") expected.add("https://rougecue.org/providers.js");
  let links = 0, suppressedReferrers = 0, contentTagged = 0;
  for (const row of checks) {
    if (!expected.delete(row?.url) || row.ok !== true || row.http !== "200" || !hash(row.sha256) ||
        !isoTime(row.checkedAt) || Date.parse(row.checkedAt) > Date.parse(manifest.checkedAt)) return invalid;
    if (!paths.includes(new URL(row.url).pathname)) continue;
    if (!Array.isArray(row.links) || !row.links.length) return invalid;
    for (const link of row.links) {
      let url;
      try { url = new URL(link?.url); } catch { return invalid; }
      const q = url.searchParams;
      const destination = referralLanding(id, q.get("utm_campaign"));
      if (url.username || url.password || url.hash || url.origin + url.pathname !== destination ||
          q.get("utm_source") !== source || q.get("utm_medium") !== "referral" ||
          [...q.keys()].some(k => !["utm_medium","utm_source","utm_campaign","utm_content","generate","model"].includes(k) ||
            q.getAll(k).length !== 1)) return invalid;
      links++;
      if (q.get("utm_content")) contentTagged++;
      if (typeof link.rel === "string" && link.rel.split(/\s+/).includes("noreferrer")) suppressedReferrers++;
    }
  }
  if (expected.size) return invalid;
  const audit = input.audits?.[id];
  const audited = audit?.verified === true && audit.site === id && audit.commit === ci.sha &&
    hash(audit.productionSha256) && input.hashes?.[id] === audit.productionSha256 &&
    isoTime(audit.observedAt) && day(audit.observedAt, BJ) <= asOf && Object.keys(audit.files ?? {}).length === 4 &&
    Object.values(audit.files).every(hash);
  const fact = key => audited && typeof audit[key] === "boolean" ? audit[key] : null;
  if (audit && !audited) return invalid;
  return { status: audited ? "verified" : "links-only", checkedAt: new Date(manifest.checkedAt).toISOString(),
    pages: paths.length, links, contentTagged, suppressedReferrers, conditionalTag: fact("conditionalTag"),
    customClickHandler: fact("customClickHandler"), createNoindex: id === "rouge-cue" ? fact("noindexCreate") : null };
}

function dimensions(record, property, asOf) {
  const valid = record?.status === 200 && record.property === property && isoTime(record.observedAt) &&
    day(record.observedAt, BJ) <= asOf && count(record.dimensions) && record.dimensions > 0 &&
    Array.isArray(record.checked) && Array.isArray(record.available);
  return fromNames(["customEvent:cta_id", "customEvent:target_host", "customEvent:source_site", "customEvent:source_page",
    "customEvent:visit_id", "customEvent:target_path", "sessionManualAdContent", "sessionSource", "linkDomain", "pageReferrer"],
    field => valid && record.checked.includes(field) ? record.available.includes(field) : null);
}

function buildClusterAttribution(input = {}) {
  const { start, end, cutoff, asOf } = input.window ?? {};
  // At the original 11:00 Beijing gate LA is still on the preceding calendar date.
  if (!validDay(asOf) || !validDay(cutoff) || cutoff > shift(asOf, -2) || !validDay(end) || end > cutoff)
    throw Error("invalid-cutoff");
  const defs = reportDefinitions(start, end);
  const reports = {};
  const coverage = {};
  for (const [key, def] of Object.entries(defs)) {
    const row = input.reports?.[key];
    const site = sites.find(s => s.property === def.property);
    const zone = site?.zone ?? LA;
    let status;
    if (!row) status = "missing";
    else if (row.kind !== def.kind || row.property !== def.property || !same(def.request, row.request)) status = "scope";
    else if (row.data?.kind==="ga4-browser-table" ?
        (def.kind!=="ga4" || row.status!=="browser-observed" || !/^[a-f0-9]{64}$/.test(row.sourceHash) ||
          !aggregateOnly(row.data,def.request)) : row.status !== 200) status = "unavailable";
    else if (!isoTime(row.observedAt) || day(row.observedAt, BJ) > asOf ||
        (def.kind !== "inspection" && day(row.observedAt, zone) <= end)) status = "date";
    if (status) { coverage[key] = status; continue; }
    if (def.kind === "ga4") {
      const ga = readGa(row.data, def.request, zone);
      coverage[key] = ga.status;
      reports[key] = ga.values;
    } else if (def.kind === "gsc") {
      reports[key] = readSearch(row.data, start, end);
      coverage[key] = reports[key].status;
    } else {
      if (["PASS", "FAIL", "PARTIAL", "NEUTRAL"].includes(row.data?.verdict)) {
        reports[key] = row;
        coverage[key] = "verified";
      } else coverage[key] = "invalid-verdict";
    }
  }
  const destination = reports.destination;
  const projected = sites.map(s => {
    const get = name => reports[s.id + "." + name] ?? null;
    const deployment = release(s, input, asOf);
    const firstFull = zone => deployment.checkedAt ? shift(day(deployment.checkedAt, zone), 1) : null;
    const localStart = firstFull(s.zone), destinationStart = firstFull(LA);
    const phase = !localStart ? "unknown" :
      end < shift(localStart, -1) && end < shift(destinationStart, -1) ? "before-readback" :
      start >= localStart && start >= destinationStart ? "after-readback" : "mixed";
    const behavior = get("behavior");
    const gaps = ["no-shared-click-id", "no-joined-conversion-cohort"];
    if (deployment.status !== "verified") gaps.push("technical-evidence");
    if (phase !== "after-readback") gaps.push("no-isolated-post-release-window");
    if (deployment.contentTagged < deployment.links) gaps.push("incomplete-utm-content");
    if (!get("traffic")) gaps.push("traffic");
    if (!get("organic")) gaps.push("organic");
    if (!get("activity")?.page_view) gaps.push("source-page-views");
    if (!get("onsite")) gaps.push(coverage[s.id + ".onsite"] === "no-row" ? "no-onsite-business-row" : "onsite-business-coverage");
    if (!get("utm") || !get("referral") || !get("referrer")) gaps.push("source-coverage");
    if (!get("registered") || !get("acquired") || !get("success")) gaps.push("registration-coverage");
    if (!get("purchase")) gaps.push("purchase-coverage");
    if (!behavior) gaps.push(coverage[s.id + ".behavior"] === "no-row" ? "no-matching-behavior-row" : "behavior-coverage");
    if (!get("link") || (s.id !== "rouge-cue" && !get("custom"))) gaps.push("click-coverage");
    else if (!get("link").eventCount && !get("custom")?.eventCount) gaps.push("no-positive-click-signal");
    const index = inspect(s, get, deployment.checkedAt);
    const search = get("search") ?? readSearch(null, start, end);
    const historicalSerp = rankedSample(input.rankings?.[s.id], s.domain, start, end);
    if (!historicalSerp) gaps.push("no-verified-serp-sample");
    if (index.missing) gaps.push("inspection");
    if (search.status !== "verified") gaps.push("search");
    return {
      domain: s.domain, source: s.source, medium: "referral", timezone: s.zone, phase,
      firstFullDayAfterReadback: { source: localStart, destination: destinationStart },
      deployment, dimensions: dimensions(input.metadata?.[s.id], s.property, asOf),
      baseline: { traffic: get("traffic"), organic: get("organic"), activity: get("activity"),
        onsiteBusinessEvents: get("onsite"), search, historicalSerp, index },
      // These overlap. Enhanced outbound clicks, bespoke clicks and GA4 sessions are separate measures.
      clicks: { linkDomain: get("link"), custom: get("custom") },
      flatkey: {
        tagged: get("utm"), byCampaign: get("campaign"), byHostNonAdditive: get("hosts"),
        domainReferral: get("referral"), referrerPageViews: get("referrer"),
        sessionSourceEvents: behavior, sessionRegistrationUsers: get("registered")?.totalUsers ?? null,
        sessionSignUpSuccessUsers: get("success")?.totalUsers ?? null,
        firstSourceRegistrationUsers: get("acquired")?.totalUsers ?? null,
        sessionPurchases: get("purchase"),
        joinedRegistrations: null, joinedPurchases: null, conversionRate: null,
      },
      gaps,
    };
  });
  return { version: 1, window: { start, end, cutoff, asOf }, coverage,
    destination: { timezone: LA, dimensions: dimensions(input.metadata?.destination, flatkey, asOf),
      // Only presence, never attribute all-site event totals to the satellites.
      observedEventNames: destination ? downstream.filter(key => destination[key]?.eventCount > 0) : null,
      unconfirmedBusinessEvents: conversionEvents.filter(key => !destination?.[key]?.eventCount),
      registrationEvents: [...registration], attribution: "source-and-referral-medium", hostScope: "production-hosts-v1" },
    sites: projected };
}

function readClusterEvidence(privateRoot) {
  const hashes = {};
  function load(folder, name, id) {
    try {
      const bytes = readFileSync(join(privateRoot, folder, name + ".json"));
      if (id) hashes[id] = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
      return JSON.parse(bytes);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      if (error instanceof SyntaxError) return {};
      throw error;
    }
  }
  const local = key => load("attribution", key);
  const window = local("window");
  const keys = Object.keys(reportDefinitions(window?.start, window?.end));
  const ids = sites.map(s => s.id);
  return { window, reports: fromNames(keys, local),
    metadata: fromNames([...ids, "destination"], id => local(id + ".metadata")),
    rankings: fromNames(ids, id => local(id + ".serp")),
    production: load("referrals", "production-receipt"),
    audits: fromNames(ids, id => local(id + ".audit")),
    deployments: fromNames(ids, id => load("referrals", id + "-production", id)), hashes };
}

function projectClusterAttribution(privateRoot) {
  return buildClusterAttribution(readClusterEvidence(privateRoot));
}

module.exports = { reportDefinitions, buildClusterAttribution, projectClusterAttribution, referralLanding, conversionEvents, businessHosts, aggregateOnly };
if (require.main === module) {
  if (process.argv.length !== 3) throw Error("Expected private evidence root");
  console.log(JSON.stringify(projectClusterAttribution(process.argv[2]), null, 2));
}
