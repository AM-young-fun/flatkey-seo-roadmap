"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { isDeepStrictEqual: equal, parseEnv } = require("node:util");

const workflow = "/api/seo/workflow";
const scopedSites = ["rackrate.org", "modelfit.cc"];
const safeId = value => typeof value === "string" && /^[a-zA-Z0-9_.:-]{1,160}$/.test(value);
const version = value => Number.isSafeInteger(value) && value > 0;
const stamp = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const digest = data => sha(JSON.stringify(data));
const check = (pass, reason) => { if (!pass) throw Error(reason); };
const done = new Set(["published", "verified", "observing", "completed"]);
const terminalHold = new Set(["archived", "cancelled", "superseded", "retired", "held"]);

function sameOriginal(row, task) {
  return task?.id === row.id && task.siteDomain === row.siteDomain && task.pageUrl === row.pageUrl &&
    task.country === row.country && task.language === row.pageLanguage && task.keyword === row.query &&
    task.keywordId === row.keywordId && (task.topicId ?? null) === row.topicId &&
    task.weekStart === row.assignment.sourceBucket && task.dueAt === row.dueAt;
}

function taskView(row, task) {
  check(task?.id === row.id && task.siteDomain === row.siteDomain && version(task.version), "task-identity");
  return {
    version: task.version, status: task.status, dueAt: task.dueAt, updatedAt: task.updatedAt,
    sameOriginal: sameOriginal(row, task), contentVersion: task.contentVersion ?? null,
    deleted: stamp(task.deletedAt), ownerRecorded: typeof task.owner === "string" && Boolean(task.owner.trim()),
    source: ["automation", "human", "sheet"].includes(task.source) ? task.source : null,
    draftStarted: stamp(task.draftStartedAt), progressCount: task.progress?.length ?? 0,
    taskEvidenceCount: task.evidence?.length ?? 0, sha256: digest(task),
  };
}

function summarizeDetail(row, payload) {
  check(payload?.storage === "database", "not-database");
  check(["approvals", "publications", "optimizations", "dependencies"].every(key => Array.isArray(payload[key])),
    "incomplete-detail");
  const task = taskView(row, payload.task);
  const related = record => record?.taskId === row.id && record.siteDomain === row.siteDomain &&
    record.pageUrl === row.pageUrl && record.language === row.pageLanguage &&
    (record.country ?? null) === row.country && safeId(record.id) && !record.deletedAt;
  const publications = payload.publications.filter(related).map(record => ({
    id: record.id, version: record.version, status: record.status, contentVersion: record.contentVersion,
    publishedAt: record.publishedAt, verifiedAt: record.verifiedAt ?? null, sha256: digest(record),
  }));
  const optimizations = payload.optimizations.filter(record => related(record) && record.keyword === row.query).map(record => ({
    id: record.id, version: record.version, status: record.status, changes: record.changes?.length ?? 0,
    evidenceCount: record.evidence?.length ?? 0, sha256: digest(record),
  }));
  const approvals = payload.approvals.flatMap(record => {
    const items = record.items?.filter(item => item.taskId === row.id && item.pageUrl === row.pageUrl &&
      item.language === row.pageLanguage) ?? [];
    return items.length && safeId(record.id) ? [{
      id: record.id, version: record.version, status: record.status, sha256: digest(record),
      replacementIds: payload.approvals.filter(other => other.id !== record.id && safeId(other.id) &&
        other.status !== "draft" && other.supersedesApprovalIds?.includes(record.id) &&
        other.items?.some(item => item.pageUrl === row.pageUrl && item.language === row.pageLanguage)).map(other => other.id),
    }] : [];
  });
  const r = payload.task.researchReview;
  const researchReview = r?.keyword === row.query && r.country === row.country ? {
    queryLanguage: r.language, reviewedAt: r.reviewedAt, duplicateCheckedAt: r.duplicateCheckedAt,
    duplicateTaskIds: r.duplicateTaskIds?.filter(safeId) ?? [], serpCount: r.serpResults?.length ?? 0,
    openedCount: r.openedResults?.length ?? 0, sha256: digest(r),
  } : null;
  return { task, approvals, publications, optimizations, researchReview,
    otherLinkedPublicationCount: payload.publications.length - publications.length, responseSha256: digest(payload) };
}

function summarizeHistory(row, payload) {
  check(Array.isArray(payload?.records), "invalid-history");
  const versions = payload.records.map(record => taskView(row, record));
  check(versions.every((record, index) => index === 0 || record.version > versions[index - 1].version),
    "history-version-order");
  return { versions, responseSha256: digest(payload) };
}

function disposition(row, detail, history) {
  const task = detail?.task;
  const newest = history?.versions.at(-1);
  if (!task) {
    // A 404 means absent from task detail. Only an explicit event establishes a deletion.
    return newest?.deleted && newest.sameOriginal ? "retain-deletion-history" : "task-detail-unresolved";
  }
  if (!task.sameOriginal || task.version < row.version || task.version === row.version &&
      (task.status !== row.status || task.contentVersion !== row.contentVersion)) return "preserve-conflicting-task";
  if (!newest || !equal(newest, task)) return "task-history-unresolved";
  if (task.deleted || terminalHold.has(task.status)) return "retain-terminal-original";
  if (done.has(task.status) || detail.publications.some(p =>
    ["verified", "published"].includes(p.status) && stamp(p.publishedAt) && p.contentVersion) ||
    detail.optimizations.some(o => o.status === "verified" && o.changes > 0 && o.evidenceCount > 0)) {
    return "retain-completed-original";
  }
  if (task.draftStarted || task.contentVersion || task.progressCount > 0 || !["ready", "planned"].includes(task.status)) {
    return "retain-started-or-nonready";
  }
  if (detail.approvals.some(a => a.status === "superseded" || a.replacementIds.length)) return "retain-approval-history";
  if (history.versions.slice(0, -1).some(entry => entry.deleted || done.has(entry.status) || entry.contentVersion || entry.draftStarted)) {
    return "retain-prior-work-history";
  }
  return task.ownerRecorded ? "retain-ready-assigned" : "recorded-owner-missing";
}

async function collectRow(api, row, before, save) {
  const audit = { id: row.id, originalVersion: row.version, task: null, history: null,
    operationalLease: "no-read-only-projection", claimAllowed: false, requests: [] };
  const calls = [
    ["task", workflow + "?" + new URLSearchParams({ taskId: row.id }), summarizeDetail],
    ["history", workflow + "/history?" + new URLSearchParams({ kind: "task", id: row.id }), summarizeHistory],
  ];
  for (const [name, route, summarize] of calls) {
    if (!before(name)) break;
    const receipt = { kind: name, startedAt: new Date().toISOString(), status: "unknown" };
    audit.requests.push(receipt);
    save(name + "-started", receipt);
    try {
      audit[name] = summarize(row, await api(route));
      receipt.status = "verified";
    } catch (error) {
      const http = /^(\d{3})\b/.exec(error.message);
      receipt.status = http ? "http-" + http[1] : "unverified-response";
      receipt.error = http ? null : (/^[a-z-]+$/.test(error.message) ? error.message : "transport-or-payload");
    }
    receipt.finishedAt = new Date().toISOString();
    save(name + "-read", { ...receipt, result: audit[name] });
    if (["http-401", "http-403", "http-429"].includes(receipt.status)) break;
  }
  audit.disposition = disposition(row, audit.task, audit.history);
  return audit;
}

function legacyWorkflowReader() {
  // This is the same private collector credential and origin as check-originals.cjs.
  // Managed tokens update lastUsedAt on GET. Use the existing legacy read path.
  const config = path.resolve(process.cwd(), ".local/seo-analytics-sync.env");
  const stat = fs.lstatSync(config);
  check(stat.isFile() && stat.uid === process.getuid() && !(stat.mode & 0o077), "credential-permissions");
  const token = parseEnv(fs.readFileSync(config, "utf8")).SEO_PREVIEW_UPSTREAM_TOKEN?.trim();
  check(token && !token.startsWith("seo_import_"), "legacy-reader-unavailable");
  return async route => {
    const response = await fetch("https://flatkey-seo-roadmap.vercel.app" + route, {
      method: "GET", redirect: "error", headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(35000),
    });
    if (!response.ok) throw Error(String(response.status));
    return response.json();
  };
}

async function run(reportFile, expected) {
  const directory = path.dirname(path.resolve(reportFile));
  check(directory.endsWith("/.local/cluster-reform-20261221/continue/dispatch22/44") &&
    fs.realpathSync(directory) === directory, "private-item-directory");
  const bytes = fs.readFileSync(reportFile);
  check(sha(bytes) === expected, "original-report-digest");
  const report = JSON.parse(bytes);
  check(report.item === 44 && report.status === "reconciled-local" && report.claimAllowed === false, "original-report");
  const rows = report.rows.filter(row => row.disposition === "blocked");
  check(rows.length === report.totals.blocked && new Set(rows.map(row => row.id)).size === rows.length &&
    rows.every(row => safeId(row.id) && scopedSites.includes(row.siteDomain) && row.status === "ready" &&
      row.ownership.protected === false && row.eligibleForChange === false), "original-task-scope");
  const api = legacyWorkflowReader();
  const target = path.join(directory, "task-detail");
  if (!fs.existsSync(target)) fs.mkdirSync(target, { mode: 0o700 });
  check(fs.realpathSync(target) === target && !(fs.statSync(target).mode & 0o077), "private-output");
  const nameFor = file => path.join(target, file + ".json");
  function save(file, value) {
    check(value !== undefined, "invalid-receipt");
    const encoded = JSON.stringify(value, null, 2) + "\n";
    const name = nameFor(file);
    fs.writeFileSync(name, encoded, { mode: 0o600, flag: "wx" });
    check(fs.readFileSync(name, "utf8") === encoded, "private-readback");
    return sha(encoded);
  }
  const read = file => JSON.parse(fs.readFileSync(nameFor(file), "utf8"));
  const ids = rows.map(row => row.id);
  check(!fs.existsSync(nameFor("result")), "terminal-receipt-exists");
  const fresh = !fs.existsSync(nameFor("start"));
  if (fresh) save("start", { startedAt: new Date().toISOString(), originalSha256: expected, ids, method: "GET" });
  const start = read("start");
  check(start.originalSha256 === expected && equal(start.ids, ids) && start.method === "GET", "original-attempt-drift");
  const results = new Array(rows.length);
  const pending = [], unresolved = [];
  let stopped = false;
  for (const [index, row] of rows.entries()) {
    const resultName = row.id + ".result";
    if (fs.existsSync(nameFor(resultName))) {
      const existing = read(resultName);
      check(existing.id === row.id && existing.originalVersion === row.version && existing.requests.length > 0 &&
        existing.requests.every(request => {
          if (!["task", "history"].includes(request.kind)) return false;
          const receipt = read(row.id + "." + request.kind + "-read");
          const { result, ...metadata } = receipt;
          return equal(metadata, request) && equal(result, existing[request.kind]);
        }) && existing.disposition === disposition(row, existing.task, existing.history), "existing-readback-drift");
      results[index] = { ...existing, receiptSha256: sha(fs.readFileSync(nameFor(resultName))) };
      if (existing.requests.some(r => ["http-401", "http-403", "http-429"].includes(r.status))) stopped = true;
    } else if (["task", "history"].some(kind => fs.existsSync(nameFor(row.id + "." + kind + "-started")))) {
      unresolved.push(row.id);
    } else pending.push(index);
  }
  let cursor = 0;
  async function worker() {
    while (!stopped && cursor < pending.length) {
      const index = pending[cursor++], row = rows[index];
      const audit = await collectRow(async route => {
        try {
          return await api(route);
        } catch (error) {
          if (/^(401|403|429)\b/.test(error.message)) stopped = true;
          throw error;
        }
      }, row, () => !stopped, (name, value) => save(row.id + "." + name, value));
      results[index] = { ...audit, receiptSha256: save(row.id + ".result", audit) };
    }
  }
  // Authenticate one complete exact-ID read before opening parallel requests.
  if (!stopped && !results.some(Boolean) && pending.length) {
    const index = pending[cursor++], first = rows[index];
    const audit = await collectRow(api, first, () => true, (name, value) => save(first.id + "." + name, value));
    results[index] = { ...audit, receiptSha256: save(first.id + ".result", audit) };
    stopped = audit.requests.some(r => ["http-401", "http-403", "http-429"].includes(r.status)) ||
      audit.requests.every(r => r.status !== "verified" && r.status !== "http-404");
  }
  await Promise.all([worker(), worker(), worker()]);
  const receipts = results.filter(Boolean);
  const reads = receipts.reduce((n, row) => n + row.requests.length, 0);
  const unattempted = rows.filter((row, index) => !results[index] && !unresolved.includes(row.id)).map(row => row.id);
  const complete = !stopped && receipts.length === rows.length &&
    receipts.every(row => row.requests.every(request => request.status === "verified"));
  const output = { item: 44, state: complete ? "read-complete" : "partial", startedAt: start.startedAt,
    finishedAt: new Date().toISOString(), originalSha256: expected, reads, writes: 0, claims: 0, unattempted, unresolved,
    rows: results.filter(Boolean) };
  const sha256 = save("result", output);
  return { sha256, reads, exactDetails: output.rows.filter(r => r.task).length,
    histories: output.rows.filter(r => r.history).length, unattempted: output.unattempted.length };
}

module.exports = { summarizeDetail, summarizeHistory, disposition, collectRow };
if (require.main === module) {
  run(process.argv[2], process.argv[3]).then(result => process.stdout.write(JSON.stringify(result) + "\n")).catch(() => {
    process.stderr.write("Task read stopped before a verified terminal receipt. Reconcile existing private attempts before repeating.\n");
    process.exitCode = 2;
  });
}
