"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { weekTemplate } = require("../scripts/lib/flatkey-weekly.cjs");
const { proposeClusterMigration, replay } = require("../scripts/seo-loop/cluster-migration.cjs");

const rack = "rackrate.org", model = "modelfit.cc", rouge = "rougecue.org";
const day = "2026-12-21", next = "2026-12-25";
const task = (id, siteDomain = rack, date = day, attrs = {}) => ({
  id, siteDomain, version: 1, status: "ready", kind: "landing", pageType: "landing",
  keyword: "Á " + id, country: "US", language: "en", topicId: "topic", keywordId: "word-" + id,
  pageUrl: "https://" + siteDomain + "/" + id, dueAt: date + "T10:30:00+08:00", ...attrs,
});
function week(start, tasks) {
  const { end, dates } = weekTemplate(start);
  return { start, end, workdays: dates, planId: "plan-" + start, version: 5, planStatus: "scheduled",
    status: "completed", taskIds: tasks.map(t => t.id), tasks };
}
function fixture(tasks, future = [task("monitor", "jev-llm.com", next)]) {
  const plan = { asOf: day, timeZone: "Asia/Shanghai", status: "completed",
    weeks: [week("2026-12-18", tasks), week(next, future)] };
  const research = {};
  for (const siteDomain of [rack, model, rouge]) {
    const items = [...tasks, ...future].filter(t => t.siteDomain === siteDomain).map(t => ({
      ...t, query: t.keyword, pageLanguage: t.language, languageEvidence: ["en"], queryLanguage: "en",
      intent: "intent-" + t.id, researchVersion: 1, historical: true, volume: 0, difficulty: 0,
    }));
    research[siteDomain] = { siteDomain, asOf: day, items, claimAllowed: false, releaseAllowed: false };
  }
  const run = () => proposeClusterMigration(plan, research, new Date(plan.asOf + "T11:00:00+08:00"));
  return { plan, research, run };
}
const rows = site => site.weeks.flatMap(w => w.tasks);
const get = (site, id) => rows(site).find(t => t.id === id);

function account(result) {
  assert.equal(result.status, "proposed");
  assert.deepEqual(result.sites.map(s => s.siteDomain), [rack, model, rouge]);
  for (const site of result.sites) {
    for (const o of [result, site]) for (const key of ["claim", "release", "send", "schedule", "write", "paid"]) {
      assert.equal(o[key + "Allowed"], false);
    }
    assert.equal(site.links, 0);
    for (const { workdays, slots, tasks, totals } of site.weeks) {
      assert.equal(slots.length, totals.target);
      assert.equal(totals.target, totals.lockedWithinTarget + totals.conditional + totals.closed + totals.vacant);
      assert.equal(totals.originals, tasks.length);
      if (site.daily) {
        for (const date of workdays) assert.equal(slots.filter(s => s.date === date).length, 3);
      } else {
        assert.equal(slots.length, 2);
        assert.ok(slots.every(s => s.date === null && s.safetyReview));
      }
      for (const s of slots.filter(s => s.id)) {
        const t = tasks.find(t => t.id === s.id);
        assert.deepEqual(t.slot, { date: s.date, index: s.index });
        if (t.locked && site.daily) assert.equal(t.date, s.date);
        if (s.date) assert.ok(s.date >= t.date);
      }
      for (const t of tasks) {
        assert.equal(slots.filter(s => s.id === t.id).length, t.slot ? 1 : 0);
        assert.equal(t.claimAllowed, false);
        assert.ok(t.action);
      }
    }
  }
}

test("protect leases, drafts and completions ahead of ordinary work, including excess and closed days", () => {
  const f = fixture([task("a"), ...["drafting", "review_pending", "published", "held"].map(status =>
    task(status, rack, day, { status })), task("lease", rack, day, { leaseUntil: "unknown" }),
    task("saved", rack, day, { contentVersion: "v2" }), task("expired", model, day, { story: { kind: "rapid_hotspot" } })]);
  const before = structuredClone(f.plan);
  const result = f.run();
  account(result);
  assert.deepEqual(f.plan, before);
  const [site, other] = result.sites;
  assert.equal(site.totals.locked, 6);
  assert.equal(site.totals.lockedExcess, 3);
  assert.equal(site.totals.closed, 3);
  assert.equal(get(site, "published").action, "complete");
  assert.equal(get(site, "lease").action, "preserve");
  assert.equal(get(site, "a").slot.date, "2026-12-22");
  assert.equal(get(other, "expired").action, "expire");
  assert.deepEqual(result, f.run());
});

test("fill only later same-site vacancies after retaining original days, never spill into next week", () => {
  const f = fixture(["a", "b", "c", "d", "e"].map(id => task(id, model, "2026-12-23"))
    .concat(["x", "y"].map(id => task(id, model, "2026-12-24"))));
  const result = f.run();
  account(result);
  const site = result.sites[1];
  assert.equal(get(site, "d").slot.date, "2026-12-24");
  assert.equal(get(site, "d").action, "revalidate-later");
  assert.equal(get(site, "e").action, "waitlist");
  assert.equal(get(site, "e").slot, null);
  assert.equal(site.weeks[1].totals.vacant, 15);
});

test("detect URL, raw-query equivalent and intent conflicts across weeks and the wider research inventory", () => {
  const f = fixture([task("p", rack, day, { status: "drafting" }), task("q"), task("r")],
    [task("p2", rack, next, { pageUrl: "https://rackrate.org/p" }),
      task("q2", rack, next, { keyword: "  á   Q  " }), task("other", model, next, { keyword: "Á q" })]);
  const evidence = f.research[rack].items;
  evidence.push({ ...evidence[2], id: "historical", keywordId: "other", pageUrl: "https://rackrate.org/old", query: "other" });
  const result = f.run();
  account(result);
  const [site, other] = result.sites;
  assert.equal(get(site, "p").action, "preserve");
  for (const id of ["p2", "q", "q2", "r"]) assert.equal(get(site, id).action, "reconcile");
  assert.equal(get(site, "q2").conflicts[0].code, "same-query-market");
  assert.deepEqual(get(site, "r").conflicts, [{ id: "historical", code: "same-intent" }]);
  assert.equal(get(other, "other").action, "revalidate");
});

test("reject stale item evidence, missing IDs, unverified pages, scope changes and unresolved dependencies independently", () => {
  const f = fixture([task("v"), task("url"), task("missing"), task("dep", rack, day, { dependencies: ["x"] }),
    task("blog", rack, day, { kind: "blog" }), task("unknown"), task("ok"), task("carried", rack, day, { carryHash: "abc" })]);
  const e = f.research[rack].items;
  e[0].version++;
  e[1].pageUrl += "/";
  e[5].languageEvidence = [];
  e.splice(2, 1);
  const site = f.run().sites[0];
  for (const id of ["v", "url", "missing", "dep", "blog"]) assert.equal(get(site, id).action, "reconcile");
  assert.equal(get(site, "v").evidence, null);
  assert.equal(get(site, "unknown").queryLanguage, "unknown");
  assert.equal(get(site, "ok").action, "revalidate");
  assert.ok(!get(site, "ok").checks.includes("difficulty"));
  assert.equal(get(site, "carried").action, "already-carried");
});

test("RougeCue requires safety review on every weekly slot, candidate and original, including overflow", () => {
  const f = fixture(["a", "b", "c"].map(id => task(id, rouge)));
  const result = f.run();
  account(result);
  const site = result.sites[2];
  assert.equal(site.totals.waitlist, 1);
  assert.ok(site.requiredChecks.includes("adult-only"));
  assert.ok(rows(site).every(t => t.safetyReview === "required" && t.checks.includes("safety-review")));
  assert.equal(site.weeks[1].totals.vacant, 2);
});

test("use the existing Beijing holiday calendar, reject stale dates, duplicates and inconsistent versions", () => {
  const f = fixture([task("one", rack, "2027-01-04")], [task("other", model, "2027-01-08")]);
  f.plan.asOf = "2027-01-01";
  for (const r of Object.values(f.research)) r.asOf = f.plan.asOf;
  f.plan.weeks = [week(f.plan.asOf, f.plan.weeks[0].tasks), week("2027-01-08", f.plan.weeks[1].tasks)];
  account(f.run());
  assert.equal(f.run().sites[0].weeks[0].totals.target, 12);
  f.plan.weeks[0].workdays.unshift(f.plan.asOf);
  assert.deepEqual(f.run().sites, []);
  const a = fixture([task("one")], [task("one", model, next)]);
  assert.ok(a.run().issues.includes("duplicate-id"));
  const b = fixture([task("one")]);
  b.plan.buckets = [];
  assert.ok(b.run().issues.includes("bucket-drift"));
  delete b.plan.buckets;
  b.research[model].asOf = next;
  assert.equal(b.run().status, "blocked");
});

test("no notes, raw queries, unsafe links, owner fields or untrusted check labels reach the dashboard", () => {
  const f = fixture([task("safe", model, day, { title: "private", keyword: "private@example.com", owner: "private" }),
    task("unsafe", model, day, { pageUrl: "https://modelfit.cc/page?token=private" })]);
  f.research[model].items[0].gaps = ["private"];
  const result = f.run();
  assert.doesNotMatch(JSON.stringify(result), /private|token=|@/);
  assert.equal(get(result.sites[1], "unsafe").pageUrl, null);
  assert.equal(get(result.sites[1], "unsafe").action, "reconcile");
});

// Explicit opt-in so public CI needs no private data. A requested replay must never skip on a missing file.
const directory = process.env.CLUSTER_MIGRATION_SNAPSHOT;
test("offline acceptance: both observed plans, independent readback, all 64 exact originals, reproducible CLI", {
  skip: directory ? false : "set CLUSTER_MIGRATION_SNAPSHOT for the private 2026-12-21 replay",
}, () => {
  const result = replay(directory);
  account(result);
  const read = name => JSON.parse(fs.readFileSync(path.join(directory, name)));
  const plan = read("plans.json");
  const agenda = read("agenda-readback.json");
  assert.deepEqual(plan.weeks.map(w => [w.planId, w.version]), [
    ["next-week-plan-20261221", 55], ["next-week-plan-20261228", 43],
  ]);
  const all = result.sites.flatMap(rows);
  const originals = plan.weeks.flatMap(w => w.tasks.filter(t => t.siteDomain !== "flatkey.ai"));
  assert.equal(all.length, 64);
  assert.deepEqual(all.map(t => t.id).sort(), originals.map(t => t.id).sort());
  assert.equal(new Set(all.map(t => t.id)).size, 64);
  const sha = x => createHash("sha256").update(x).digest("hex");
  for (const t of originals) {
    const row = get(result.sites.find(s => s.siteDomain === t.siteDomain), t.id);
    for (const k of ["version", "contentVersion", "dueAt", "weekStart", "pageUrl", "status", "kind", "country"]) {
      assert.equal(row[k], t[k]);
    }
    assert.equal(row.queryHash, sha(t.keyword));
    assert.equal(row.sourceHash, sha(JSON.stringify(t)));
    assert.ok(row.evidence?.hash && row.evidence.observedAt);
    assert.equal(row.locked, t.status === "drafting");
    assert.ok(row.checks.includes("refresh-search"));
  }
  assert.deepEqual(result.sites.map(s => s.weeks.map(({ totals: t }) =>
    [t.originals, t.locked, t.lockedExcess, t.conditional, t.waitlist, t.vacant])), [
    [[7, 7, 4, 0, 0, 12], [3, 0, 0, 3, 0, 12]],
    [[25, 5, 2, 12, 8, 0], [29, 0, 0, 15, 14, 0]],
    [[0, 0, 0, 0, 0, 2], [0, 0, 0, 0, 0, 2]],
  ]);
  assert.equal(all.filter(t => t.queryLanguage === "unknown").length, 24);
  assert.equal(all.filter(t => t.conflicts.length).length, 1);
  assert.doesNotMatch(JSON.stringify(result), /@|\.local\/|\/Users\/|\bsk-[\w-]{12,}|Bearer\s/i);
  const script = require.resolve("../scripts/seo-loop/cluster-migration.cjs");
  assert.equal(execFileSync(process.execPath, [script, directory], { encoding: "utf8" }), JSON.stringify(result) + "\n");
  const evidence = Object.fromEntries([rack, model, rouge].map(d => [d, read(d + ".json")]));
  const missingBucket = { ...plan, buckets: plan.buckets.slice(1) };
  assert.ok(proposeClusterMigration(missingBucket, evidence, new Date(agenda.checkedAt), agenda).issues.includes("bucket-drift"));
  agenda.clusterWorkflow.weeks[0].version++;
  assert.ok(proposeClusterMigration(plan, evidence, new Date(agenda.checkedAt), agenda).issues.includes("readback-drift"));
});
