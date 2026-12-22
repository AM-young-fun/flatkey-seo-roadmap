"use strict";

// Offline proposal. A slot is a budget for revalidation, never a claim or an execution date.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const { sitePolicies, projectClusterWorkflow, exactPage } = require("./cluster-workflow.cjs");

const domains = Object.keys(sitePolicies).filter(d => sitePolicies[d].mode === "content");
const holds = { claimAllowed: false, releaseAllowed: false, sendAllowed: false, scheduleAllowed: false,
  writeAllowed: false, paidAllowed: false };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const safeId = x => typeof x === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,199}$/.test(x) &&
  !/\bsk-[\w-]{12,}/i.test(x);
const stamp = x => typeof x === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(x)
  && Number.isFinite(Date.parse(x));
const day = x => typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x);
const lang = x => typeof x === "string" && /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(x) ? x : "unknown";
const market = x => typeof x === "string" && /^[A-Z]{2}$/.test(x) ? x : null;
const statuses = new Set(["drafting", "review_pending", "approved", "in_progress", "held", "published",
  "verified", "observing", "completed", "ready", "planned", "researching", "research", "claimed",
  "running", "leased", "reviewing", "in_review", "blocked", "paused", "cancelled", "failed"]);
const kinds = new Set(["blog", "landing", "cluster", "optimization", "tool", "guide", "comparison"]);
const normalized = q => typeof q === "string" ? q.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase() : "";
const validVersion = n => Number.isSafeInteger(n) && n > 0;
const gapCodes = new Set(["query-language", "difficulty", "volume", "organic", "first-five", "body-evidence",
  "intent", "market", "target", "topic", "query", "safety-review"]);
const structuredChecks = {
  "rackrate.org": ["provider-region", "gpu-configuration", "dated-price-units", "availability-terms", "primary-source"],
  "modelfit.cc": ["model-hardware", "precision-context-concurrency", "memory-assumptions", "runtime-support", "verification"],
  "rougecue.org": ["text-only", "adult-only", "consent", "rights-privacy", "safety-review"],
};

function safePage(value, domain) {
  return exactPage(value, domain) && /^\/[A-Za-z0-9_./~-]+$/.test(new URL(value).pathname) &&
    !/\bsk-[\w-]{12,}|\/Users\/|\.local\//i.test(value) ? value : null;
}

function conflict(a, b) {
  if (a.pageUrl && a.pageUrl === b.pageUrl) return "same-url";
  if (a.keywordId && a.keywordId === b.keywordId) return "same-keyword-id";
  if (normalized(a.keyword) && normalized(a.keyword) === normalized(b.keyword) &&
      (!a.country || !b.country || a.country === b.country) &&
      (a.queryLanguage === "unknown" || b.queryLanguage === "unknown" || a.queryLanguage === b.queryLanguage)) {
    return "same-query-market";
  }
  if (a.intent && a.intent === b.intent && a.topicId && a.topicId === b.topicId &&
      a.country === b.country && a.pageLanguage === b.pageLanguage) return "same-intent";
  return null;
}

function inspect(task, projected, evidence) {
  const checks = new Set(projected.checks);
  const matches = evidence.filter(x => x.id === task.id);
  const record = matches[0];
  const bound = matches.length === 1 && record.version === task.version &&
    record.keywordId === task.keywordId && record.topicId === task.topicId && record.query === task.keyword &&
    record.pageUrl === task.pageUrl && record.pageLanguage === task.language &&
    record.pageType === task.pageType && record.country === task.country &&
    (record.contentVersion == null || record.contentVersion === task.contentVersion);
  const pageUrl = safePage(task.pageUrl, task.siteDomain);
  if (!pageUrl) checks.add("target");
  if (!market(task.country)) checks.add("market");
  if (lang(task.language) === "unknown") checks.add("page-language");
  if (!task.keywordId) checks.add("keyword-id");
  let queryLanguage = lang(task.wordLanguage);
  let mismatch = false;
  if (!bound) {
    mismatch = matches.length > 0;
    checks.add(mismatch ? "research-conflict" : "research-missing");
  } else {
    const language = lang(record.queryLanguage);
    if (Array.isArray(record.languageEvidence) && record.languageEvidence.length > 1) {
      checks.add("language-conflict");
      mismatch = true;
      queryLanguage = "unknown";
    } else if (language !== "unknown" && record.languageEvidence?.length === 1 && record.languageEvidence[0] === language) {
      if (queryLanguage !== "unknown" && queryLanguage !== language) {
        checks.add("language-conflict");
        mismatch = true;
        queryLanguage = "unknown";
      } else {
        queryLanguage = language;
        checks.delete("query-language");
      }
    }
    for (const gap of record.gaps ?? []) checks.add(gapCodes.has(gap) ? gap : "research-gap");
    if (record.historical !== false) checks.add("refresh-search");
    if (!record.intent) checks.add("intent");
    if (!Number.isFinite(record.volume)) checks.add("volume");
    if (!Number.isFinite(record.difficulty)) checks.add("difficulty");
    if (!record.review?.engine) checks.add("search-source");
    if (record.review?.organic?.length !== 10) checks.add("organic");
    if (record.review?.firstFive?.length !== 5) checks.add("first-five");
    if (record.inSitemap) checks.add("existing-page");
    if (record.conflicts?.length || record.exclusions?.length || record.priority === "excluded") {
      checks.add("research-conflict");
      mismatch = true;
    }
  }
  if (queryLanguage === "unknown") checks.add("query-language");
  if (task.dependencies?.length) checks.add("dependencies");
  if (task.pageFollowUp) checks.add("follow-up");
  if (task.siteDomain === "rackrate.org" && task.kind === "blog") checks.add("unit-scope");
  const locked = ["preserve", "complete"].includes(projected.carryover) ||
    ["claimed", "running", "leased", "reviewing", "in_review"].includes(task.status) ||
    Boolean(task.contentVersion || task.claimedAt || task.claimedBy || task.runId || task.lease || task.leaseUntil ||
      task.leaseExpiresAt || task.leaseOwner || task.lockedAt || task.lockedBy || task.sessionId ||
      task.ownerId || task.locked || task.lock || task.claim || task.claimToken || task.codexSessionId);
  const conflicts = [];
  const addConflict = (code, other) => {
    const id = safeId(other) ? other : null;
    if (!conflicts.some(c => c.code === code && c.id === id)) conflicts.push({ code, id });
  };
  const key = { ...task, pageUrl, queryLanguage, pageLanguage: task.language, intent: bound ? record.intent : null };
  for (const other of evidence) {
    if (other.id === task.id) continue;
    const code = conflict(key, { ...other, keyword: other.query, queryLanguage: lang(other.queryLanguage) });
    if (code) addConflict(code, other.id);
    if (other.overlap?.id === task.id && other.overlap.decision !== "separate") addConflict("intent-review", other.id);
  }
  if (bound && record.overlap && record.overlap.decision !== "separate") addConflict("intent-review", record.overlap.id);
  const item = {
    id: task.id, version: task.version, contentVersion: task.contentVersion ?? null, sourceHash: hash(JSON.stringify(task)),
    weekStart: day(task.weekStart) ? task.weekStart : null, dueAt: task.dueAt, date: projected.date,
    kind: kinds.has(task.kind) ? task.kind : null, status: statuses.has(task.status) ? task.status : null,
    pageUrl, country: market(task.country), pageLanguage: lang(task.language), queryLanguage,
    queryHash: typeof task.keyword === "string" ? hash(task.keyword) : null,
    evidence: bound ? { hash: hash(JSON.stringify(record)), version: validVersion(record.researchVersion) ? record.researchVersion : null,
      observedAt: stamp(record.observedAt) || day(record.observedAt) ? record.observedAt : null } : null,
    locked, conflicts, checks: [...checks], action: null, slot: null, overCapacity: false,
    revalidation: "required", safetyReview: sitePolicies[task.siteDomain].safetyReview ? "required" : null,
    lockReadback: locked ? "protected" : "unconfirmed",
    projection: projected.action, carryover: projected.carryover, claimAllowed: false,
  };
  return { item, key, mismatch };
}

function allocate(site, rows, asOf) {
  const { daily, weekly, safetyReview = false } = sitePolicies[site.siteDomain];
  // Weekly units have no invented weekday. Passed daily vacancies are closed to new work.
  const slots = (weekly ? [null] : site.days.map(d => d.date)).flatMap(date =>
    Array.from({ length: date === null ? site.target : daily }, (_, i) =>
      ({ date, index: i + 1, id: null, state: date && date < asOf ? "closed" : "vacant", safetyReview })));
  const assign = (item, slot, state) => {
    slot.id = item.id;
    slot.state = state;
    item.slot = { date: slot.date, index: slot.index };
  };
  const tasks = rows.map(r => r.item);
  const pending = [];
  const ordered = rows.slice().sort((a, b) => Date.parse(a.item.dueAt) - Date.parse(b.item.dueAt) ||
    a.item.id.localeCompare(b.item.id));
  for (const { item, mismatch } of ordered) {
    if (item.conflicts.length) item.checks.push("deduplicate");
    if (item.locked) {
      item.action = item.carryover === "complete" ? "complete" : "preserve";
      if (item.projection === "excluded") continue;
      const slot = slots.find(s => !s.id && (weekly || s.date === item.date));
      if (slot) assign(item, slot, "locked");
      else item.overCapacity = true;
    } else if (item.projection === "excluded") item.action = "excluded";
    else if (item.carryover !== "reverify") item.action = item.carryover;
    else if (item.conflicts.length || mismatch || !item.pageUrl || item.checks.some(c =>
      ["dependencies", "follow-up", "unit-scope", "existing-page", "market", "query", "page-language",
        "research-missing", "keyword-id", "topic"].includes(c))) {
      item.action = "reconcile";
    } else pending.push(item);
  }
  // Keep each eligible original day first. Overflow can only use a later verified
  // workday in the same site and plan, without changing the original dueAt.
  for (const item of pending) {
    const slot = slots.find(s => s.state === "vacant" && (weekly || s.date === item.date));
    if (slot) {
      assign(item, slot, "conditional");
      item.action = "revalidate";
    }
  }
  for (const item of pending.filter(t => !t.slot)) {
    const slot = slots.find(s => s.state === "vacant" && s.date > item.date);
    if (slot) {
      assign(item, slot, "conditional");
      item.action = "revalidate-later";
    } else {
      item.overCapacity = true;
      item.action = "waitlist";
    }
  }
  const count = state => slots.filter(s => s.state === state).length;
  const totals = {
    target: site.target, originals: tasks.length, locked: tasks.filter(t => t.locked).length,
    lockedWithinTarget: count("locked"), lockedExcess: tasks.filter(t => t.locked && t.overCapacity).length,
    conditional: count("conditional"), vacant: count("vacant"), closed: count("closed"),
    waitlist: tasks.filter(t => t.action === "waitlist").length,
    conflicts: tasks.filter(t => t.conflicts.length).length, matched: tasks.filter(t => t.evidence).length,
    unknownLanguage: tasks.filter(t => t.queryLanguage === "unknown").length,
  };
  return { totals, slots, tasks };
}

function proposeClusterMigration(plan, research, now, agenda) {
  const projection = projectClusterWorkflow(plan, now);
  const issues = [...projection.issues];
  const blocked = () => ({ schemaVersion: 1, mode: "proposal", status: "blocked", issues, sites: [], ...holds });
  if (projection.status !== "verified") return blocked();
  if (new Set(plan.weeks.map(w => w.planId)).size !== 2) issues.push("plan-id-conflict");
  for (const w of plan.weeks) {
    if (!safeId(w.planId) || w.missingTaskIds?.length || (w.counts && (w.counts.total !== w.tasks.length ||
        w.counts.declared !== w.tasks.length || w.counts.missing !== 0))) issues.push("plan-incomplete");
    if (plan.buckets) {
      const buckets = plan.buckets.filter(b => b.weekStart === w.weekStart);
      const bucket = buckets[0];
      if (buckets.length !== 1 || bucket.planId !== w.planId || bucket.version !== w.version ||
          bucket.error || bucket.range?.start !== w.start || bucket.range.end !== w.end ||
          !w.weekKeys?.every(key => plan.buckets.filter(b => b.weekStart === key && !b.error).length === 1)) {
        issues.push("bucket-drift");
      }
    }
    for (const t of w.tasks.filter(t => domains.includes(t.siteDomain))) {
      if (!safeId(t.id) || !validVersion(t.version) || !stamp(t.dueAt) ||
          (t.contentVersion != null && !safeId(t.contentVersion)) ||
          (w.weekKeys && !w.weekKeys.includes(t.weekStart))) issues.push("source-invalid");
    }
  }
  if (agenda && (agenda.storage !== "database" || agenda.day !== projection.day || agenda.status !== "verified" ||
      agenda.claimAllowed !== false || agenda.releaseAllowed !== false || agenda.sendAllowed !== false ||
      agenda.issues?.length || !Array.isArray(agenda.weeks) || agenda.weeks.length !== 2 ||
      !plan.weeks.every(w => w.flatkeyPlan?.policy === "flatkey-editorial-v2" &&
        w.flatkeyPlan.releaseAllowed === false && isDeepStrictEqual(w.flatkeyPlan.planIds,[w.planId]) &&
        validVersion(w.flatkeyPlan.agendaVersion) && agenda.weeks.some(a =>
          a?.start === w.start && a.planId === w.planId && a.version === w.version &&
          a.agendaVersion === w.flatkeyPlan.agendaVersion)) ||
      agenda.clusterWorkflow?.planStatus !== "verified" || !isDeepStrictEqual(agenda.clusterWorkflow.weeks, projection.weeks))) {
    issues.push("readback-drift");
  }
  for (const domain of domains) {
    const data = research?.[domain];
    if (data?.siteDomain !== domain || data.asOf !== projection.day || !Array.isArray(data.items) ||
        data.releaseAllowed !== false || data.claimAllowed !== false) issues.push("research-invalid:" + domain);
  }
  if (issues.length) return blocked();
  const sites = domains.map(siteDomain => {
    const policy = sitePolicies[siteDomain];
    const weeks = projection.weeks.map(w => {
      const site = w.sites.find(s => s.siteDomain === siteDomain);
      const originals = new Map(plan.weeks.find(p => p.start === w.start).tasks.map(t => [t.id, t]));
      const rows = site.tasks.map(t => inspect(originals.get(t.id), t, research[siteDomain].items));
      return { start: w.start, end: w.end, planId: w.planId, version: w.version, workdays: w.workdays, rows, site };
    });
    const all = weeks.flatMap(w => w.rows);
    for (const row of all) for (const other of all) {
      if (other === row) continue;
      const code = conflict(row.key, other.key);
      if (code && !row.item.conflicts.some(c => c.id === other.item.id && c.code === code)) {
        row.item.conflicts.push({ code, id: other.item.id });
      }
    }
    const result = weeks.map(({ rows, site, ...source }) => ({ ...source, ...allocate(site, rows, projection.day) }));
    const totals = Object.fromEntries(Object.keys(result[0].totals).map(k => [k, result[0].totals[k] + result[1].totals[k]]));
    return { siteDomain, daily: policy.daily, weekly: policy.weekly, safetyReview: !!policy.safetyReview, links: policy.links,
      requiredChecks: ["original-lock-readback", "source-version", "current-demand", "independent-intent",
        "canonical-inventory", "structured-unit", ...structuredChecks[siteDomain], "independent-review"],
      totals, weeks: result, ...holds };
  });
  return { schemaVersion: 1, mode: "proposal", status: "proposed", asOf: projection.day, timeZone: plan.timeZone,
    planObservedAt: stamp(plan.observedAt) ? plan.observedAt : null, readbackAt: stamp(agenda?.checkedAt) ? agenda.checkedAt : null,
    plans: projection.weeks.map(({ start, end, planId, version }) => ({ start, end, planId, version })),
    sites, issues, ...holds };
}

// Read fixed filenames only. The captured manifest never supplies executable paths.
function replay(directory) {
  const inputs = JSON.parse(fs.readFileSync(path.join(directory, "inputs.json")));
  const sourceHashes = {};
  function read(name) {
    const bytes = fs.readFileSync(path.join(directory, name));
    sourceHashes[name] = hash(bytes);
    if (inputs.sources[name]?.sha256 !== sourceHashes[name]) throw Error("snapshot-hash");
    return JSON.parse(bytes);
  }
  const plan = read("plans.json"), agenda = read("agenda-readback.json"), checks = read("checks.json");
  if (plan.schemaVersion !== 2 || !Array.isArray(plan.buckets) || !stamp(plan.observedAt) || !stamp(agenda.checkedAt) ||
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date(plan.observedAt)) !== plan.asOf ||
      checks.steps.verification !== "success") throw Error("unverified-source");
  const research = {};
  for (const domain of domains) {
    const name = domain + ".json";
    research[domain] = read(name);
    if (checks.hashes[name] !== sourceHashes[name]) throw Error("research-hash");
  }
  const result = proposeClusterMigration(plan, research, new Date(agenda.checkedAt), agenda);
  return { ...result, sourceHashes };
}

module.exports = { proposeClusterMigration, replay };
if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw Error("snapshot-directory-required");
    const result = replay(process.argv[2]);
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.status !== "proposed") process.exitCode = 2;
  } catch (error) {
    const code = ["snapshot-hash", "unverified-source", "research-hash", "snapshot-directory-required"].includes(error.message)
      ? error.message : "snapshot-unreadable";
    process.stderr.write(JSON.stringify({ status: "blocked", issues: [code], ...holds }) + "\n");
    process.exitCode = 2;
  }
}
