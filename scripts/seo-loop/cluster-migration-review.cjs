"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { isDeepStrictEqual: equal } = require("node:util");
const { proposeClusterMigration, replay } = require("./cluster-migration.cjs");
const { sitePolicies } = require("./cluster-workflow.cjs");

const sites = Object.keys(sitePolicies).filter(site => sitePolicies[site].mode === "content");
const holds = Object.freeze({ claimAllowed: false, draftAllowed: false, releaseAllowed: false,
  sendAllowed: false, scheduleAllowed: false, writeAllowed: false, paidAllowed: false });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hash = object => sha(JSON.stringify(object));
const digest = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const beijing = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
const requireCheck = (condition, code) => { if (!condition) throw Error(code); };

function byId(rows) {
  const index = new Map(rows.map(row => [row.id, row]));
  requireCheck(index.size === rows.length, "duplicate-evidence-id");
  return index;
}

function originals(plan) {
  return byId(plan.weeks.flatMap(week => week.tasks.filter(task => sites.includes(task.siteDomain)).map(task => ({
    id: task.id, task, assignment: { start: week.start, end: week.end, planId: week.planId,
      planVersion: week.version, agendaVersion: week.flatkeyPlan?.agendaVersion, sourceBucket: task.weekStart },
  }))));
}

function proposals(proposal) {
  return byId(proposal.sites.flatMap(site => site.weeks.flatMap(week => week.tasks)));
}

function compareAssignment(expected, observed) {
  requireCheck(observed.size === expected.size, "original-membership-drift");
  for (const [id, row] of expected) {
    requireCheck(observed.has(id), "original-membership-drift");
    requireCheck(equal(row.assignment, observed.get(id).assignment), "assignment-drift");
    requireCheck(equal(row.task, observed.get(id).task), "original-version-drift");
  }
}

function rerun(plan, agenda, research) {
  requireCheck(Date.parse(plan.observedAt) <= Date.parse(agenda.checkedAt) &&
    beijing.format(new Date(plan.observedAt)) === plan.asOf, "observation-order");
  const result = proposeClusterMigration(plan, research, new Date(agenda.checkedAt), agenda);
  requireCheck(result.status === "proposed", "plan-readback-drift");
  return result;
}

function review({ historical, morning, latest, acknowledgements, research, prior }) {
  const snapshot = originals(latest.plan);
  const baseline = originals(historical.plan);
  compareAssignment(baseline, snapshot);
  compareAssignment(baseline, originals(morning.plan));
  compareAssignment(baseline, originals(acknowledgements.plan));
  requireCheck(Date.parse(morning.agenda.checkedAt) <= Date.parse(latest.plan.observedAt), "observation-order");

  const morningResult = rerun(morning.plan, morning.agenda, research);
  requireCheck(equal(morningResult, morning.proposal), "proposal-replay-drift");
  const currentResult = rerun(latest.plan, latest.agenda, research);
  requireCheck(equal(morningResult.sites, currentResult.sites), "allocation-view-drift");

  // The Flatkey queues identify exclusions from this scope. They have no
  // authority to clear a satellite site's owner or lease.
  const activeAssignments = new Set([
    ...latest.plan.weeks.flatMap(week => week.scheduledFlatkeyTasks.map(t => t.id)),
    ...latest.agenda.queue.flatMap(row => [row.taskId, row.order?.taskId]),
    ...latest.agenda.clusterWorkflow.queue.rows.flatMap(row => [row.taskId, ...(row.sourceTaskIds ?? [])]),
  ]);
  const old = proposals(historical.proposal);
  const current = proposals(currentResult);
  const verified = byId(prior.rows.tasks);
  const locks = byId(acknowledgements.locks);
  const count = prior.result.items["44"];
  requireCheck(snapshot.size === verified.size && snapshot.size === old.size && snapshot.size === count.originals &&
    locks.size === count.observedRecords, "review-coverage-drift");

  const overlap = count.priorDistinctIntentPair;
  const archived = locks.get(overlap.originalWindows);
  requireCheck(!snapshot.has(overlap.originalWindows) && archived?.status === "verified" &&
    overlap.independentContentReview === false && overlap.sourceEdits === 0, "archive-overlap-drift");

  const rows = [];
  for (const [id, { task, assignment }] of snapshot) {
    const row = current.get(id);
    const archivedReview = old.get(id);
    const seen = locks.get(id);
    const checked = verified.get(id);
    requireCheck(!activeAssignments.has(id), "out-of-scope-active-assignment");
    requireCheck(seen?.site === task.siteDomain && digest(seen.taskHash) && seen.taskHash === checked?.taskHash &&
      seen.status === task.status && seen.dueAt === task.dueAt && seen.version === task.version, "status-readback-drift");
    requireCheck(row?.sourceHash === hash(task) && row.sourceHash === archivedReview?.sourceHash &&
      row.sourceHash === checked.sourceHash && row.locked === archivedReview.locked && row.locked === checked.locked &&
      row.action === checked.action && equal(row.slot, checked.slot) && equal(row.conflicts, checked.conflicts) &&
      row.evidence?.hash === checked.evidenceHash && checked.eligible === false, "prior-review-drift");
    const record = research[task.siteDomain].items.find(item => item.id === id);
    requireCheck(record?.historical === true && hash(record) === row.evidence?.hash, "historical-research-binding");
    const originalRecord = historical.research[task.siteDomain].items.find(item => item.id === id);
    requireCheck(originalRecord?.historical === true && hash(originalRecord) === archivedReview.evidence?.hash,
      "historical-research-drift");
    const { matchingExports = [], ...originalFields } = originalRecord;
    requireCheck(equal(originalFields, record), "historical-research-drift");
    const languageEvidence = matchingExports.map(({ sha256, metricDate, language, row }) =>
      ({ sha256, metricDate, language, row }));
    requireCheck(row.queryLanguage === "unknown" || languageEvidence.some(source =>
      source.language === row.queryLanguage && digest(source.sha256)), "query-language-provenance");

    const blockers = [...new Set([...row.checks, ...checked.gaps, "current-owner-and-lease-unverified",
      "current-independent-research-check-missing", ...(row.locked ? ["protected-original"] : [])])].sort();
    const relatedHistory = id === overlap.originalLinux
      ? { ...overlap, counterpart: { id: archived.id, status: archived.status, version: archived.version,
        dueAt: archived.dueAt, recordSha256: archived.taskHash } }
      : null;
    rows.push({
      id, siteDomain: task.siteDomain, version: task.version, contentVersion: task.contentVersion,
      dueAt: task.dueAt, dueDate: row.date, status: task.status, assignment,
      keywordId: task.keywordId, topicId: task.topicId, query: task.keyword, queryLanguage: row.queryLanguage,
      country: task.country, pageLanguage: task.language, pageUrl: task.pageUrl,
      originalSha256: row.sourceHash, statusReadback: { at: acknowledgements.receipt.end,
        recordSha256: seen.taskHash, explicitMarkerCount: seen.evidence.length },
      ownership: { owner: "unknown", lease: "unknown", protected: row.locked },
      research: { ...row.evidence, temporalScope: "historical", originalReview: archivedReview.evidence,
        languageEvidence, searchArtifactSha256: originalRecord.review?.artifactHash ?? null },
      duplicateReview: { matches: row.conflicts, relatedHistory, freshInventoryVerified: false },
      previousProposal: { action: archivedReview.action, slot: archivedReview.slot },
      observedProposal: row.action, agendaAction: row.projection,
      disposition: row.locked ? "preserve" : "blocked",
      productionSlot: null, eligibleForChange: false, blockers,
    });
  }
  const protectedCount = rows.filter(row => row.ownership.protected).length;
  requireCheck(protectedCount === count.protected, "protected-set-drift");
  const verifiedHistory = [...locks.values()].filter(row => !snapshot.has(row.id));
  requireCheck(verifiedHistory.length === count.verifiedHistoryOutside &&
    verifiedHistory.every(row => row.status === "verified"), "archived-status-drift");

  return {
    schemaVersion: 1, item: 44, mode: "offline-reconciliation", status: "reconciled-local", day: currentResult.asOf,
    observations: { original: historical.plan.observedAt, morningPlan: morning.plan.observedAt,
      morningAgenda: morning.agenda.checkedAt, latestPlan: latest.plan.observedAt, latestAgenda: latest.agenda.checkedAt },
    totals: { originals: rows.length, protected: protectedCount, blocked: rows.length - protectedCount,
      eligibleForChange: 0, verifiedHistoryOutside: verifiedHistory.length,
      duplicateCandidates: rows.filter(row => row.duplicateReview.matches.length).length },
    productionActions: { reads: 0, claims: 0, writes: 0, scheduleChanges: 0, paidRequests: 0 },
    rollback: { production: "no-mutation", local: "discard-derived-result",
      originalBaseline: historical.proposal.sourceHashes },
    rows, ...holds,
  };
}

function replayReview(packetFile, workspace = process.cwd()) {
  const root = fs.realpathSync(workspace);
  const privateRoot = path.join(root, ".local") + path.sep;
  function privateBytes(file) {
    requireCheck(file.startsWith(privateRoot) && fs.realpathSync(file) === file, "private-file-required");
    const stat = fs.statSync(file);
    requireCheck(stat.isFile() && stat.size < 16 * 1024 * 1024, "invalid-evidence-file");
    return fs.readFileSync(file);
  }
  function readFile(file) {
    const bytes = privateBytes(file);
    return { data: JSON.parse(bytes), sha256: sha(bytes) };
  }
  const packet = readFile(path.resolve(root, packetFile));
  requireCheck(packet.data.schemaVersion === 1, "review-packet-version");
  const evidence = {};
  function read(role, boundHash) {
    const reference = packet.data.sources[role];
    requireCheck(digest(reference?.sha256), "evidence-digest-missing:" + role);
    const file = path.resolve(root, reference.path);
    const source = readFile(file);
    requireCheck(source.sha256 === reference.sha256 &&
      (boundHash === undefined || source.sha256 === boundHash), "evidence-digest-mismatch:" + role);
    evidence[role] = { path: path.relative(root, file), sha256: source.sha256 };
    return source.data;
  }
  const acceptance = read("historicalAcceptance");
  const historicalDir = path.dirname(path.resolve(root, evidence.historicalAcceptance.path));
  const inputManifest = read("historicalInputs", acceptance.sourceManifestHash);
  const historical = { plan: read("historicalPlan", acceptance.sourceHashes["plans.json"]),
    proposal: read("historicalProposal", acceptance.artifacts["migration.json"]) };
  requireCheck(acceptance.status === "verified" && equal(historical.proposal, replay(historicalDir)) &&
    equal(historical.proposal.sourceHashes, acceptance.sourceHashes), "historical-replay-drift");
  historical.research = Object.fromEntries(sites.map(site => [site,
    read("historical:" + site, acceptance.sourceHashes[site + ".json"])]));
  for (const [name, sha256] of Object.entries(acceptance.sourceHashes)) {
    requireCheck(inputManifest.sources[name]?.sha256 === sha256, "historical-manifest-drift");
    evidence["original/" + name] = { path: path.relative(root, path.join(historicalDir, name)),
      sha256, originalPath: inputManifest.sources[name].path };
  }

  const parent = read("parentResult");
  const item = parent.orderedItems.find(result => result.id === "44");
  const reform = read("reformCheck", item?.evidence["runtime/reform-check.json"]);
  requireCheck(item?.evidence["runtime/reform-check.json"] === evidence.reformCheck.sha256, "parent-item-drift");
  const migration = reform.migration;
  requireCheck(migration.independentlyVerified === false && migration.authorization === false &&
    migration.newSerpEvidence === false, "reform-scope-drift");
  function pinned(role) {
    const expected = migration.privateFiles[packet.data.sources[role]?.path];
    requireCheck(digest(expected), "reform-reference-missing:" + role);
    return read(role, expected);
  }
  const morning = { plan: pinned("morningPlan"), agenda: pinned("morningAgenda"), proposal: pinned("morningProposal") };
  const sourceManifest = pinned("researchSourceManifest");
  const research = Object.fromEntries(sites.map(site => [site, pinned(site)]));
  for (const site of sites) {
    requireCheck(research[site].sources.find(source => source.name === "plan")?.sha256 === evidence.morningPlan.sha256,
      "derived-plan-drift");
  }
  const priorResult = read("priorReview");
  const prior = { result: priorResult, rows: read("priorRows", priorResult.rowsSha256) };
  requireCheck(priorResult.day === reform.day && priorResult.writeAllowed === false &&
    priorResult.scheduleAllowed === false && priorResult.claimAllowed === false &&
    priorResult.items["44"]?.eligibleForChange === 0, "prior-review-scope-drift");
  const provenance = role => priorResult.sources[packet.data.sources[role]?.path];
  const overlap = read("priorOverlap", provenance("priorOverlap"));
  requireCheck(provenance("priorOverlap") === evidence.priorOverlap.sha256 &&
    equal(overlap.overlapCheck, priorResult.items["44"].priorDistinctIntentPair), "overlap-review-drift");
  const receipt = read("databaseReceipt", provenance("databaseReceipt"));
  const databasePlan = read("databasePlan", receipt.files.plans);
  const locks = read("databaseStatuses", receipt.files.locks);
  requireCheck(provenance("databaseReceipt") === evidence.databaseReceipt.sha256 &&
    provenance("databasePlan") === evidence.databasePlan.sha256 &&
    provenance("databaseStatuses") === evidence.databaseStatuses.sha256 &&
    receipt.status === "completed" && receipt.day === reform.day && databasePlan.asOf === reform.day &&
    receipt.writes === 0 && receipt.newClaims === 0 && receipt.paidRequests === 0 &&
    receipt.scheduled === false && receipt.releaseAllowed === false &&
    receipt.productionReads.length === morning.plan.buckets.length &&
    morning.plan.buckets.every(bucket => receipt.productionReads.some(row =>
      row.weekStart === bucket.weekStart && row.storage === "database" && row.status === "read" && digest(row.sha256))),
  "database-readback-scope");
  const latest = { plan: read("latestPlan"), agenda: read("latestAgenda") };
  requireCheck(latest.plan.asOf === reform.day && morning.plan.asOf === reform.day &&
    Date.parse(databasePlan.observedAt) <= Date.parse(receipt.end) &&
    Date.parse(receipt.end) <= Date.parse(morning.plan.observedAt), "observation-order");

  const result = review({ historical, morning, latest, acknowledgements: { receipt, locks, plan: databasePlan }, research, prior });
  const pathsByHash = new Map(Object.entries(sourceManifest).map(([name, sha256]) => [sha256, path.join(".local", name)]));
  const researchArtifacts = {};
  for (const row of result.rows) {
    const hashes = [row.research.searchArtifactSha256, ...row.research.languageEvidence.map(source => source.sha256)];
    for (const sha256 of hashes.filter(Boolean)) {
      if (Object.hasOwn(researchArtifacts, sha256)) continue;
      const name = pathsByHash.get(sha256);
      requireCheck(name && sha(privateBytes(path.resolve(root, name))) === sha256, "research-artifact-drift");
      researchArtifacts[sha256] = name;
    }
  }
  return { ...result, packetSha256: packet.sha256, evidence, researchArtifacts };
}

module.exports = { replayReview, review };
if (require.main === module) {
  try {
    requireCheck(process.argv.length === 3, "review-packet-required");
    process.stdout.write(JSON.stringify(replayReview(process.argv[2]), null, 2) + "\n");
  } catch (error) {
    const issue = /^[a-z-]+(?::[a-z.]+)?$/.test(error.message) ? error.message : "unreadable-review-evidence";
    process.stderr.write(JSON.stringify({ status: "blocked", issues: [issue], ...holds }) + "\n");
    process.exitCode = 2;
  }
}
