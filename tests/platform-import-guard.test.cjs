"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { prepare, reconcile } = require("../scripts/seo-loop/platform-import.cjs");

const sha = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const endpoint = "/api/seo/platform/snapshots";

// A real local bundle and a purely in-memory revision history. No credentials,
// project receipts, collector or HTTP client participate in this test.
function fixture(t, action = "import") {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "snapshot-guard-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const state = path.join(folder, "state");
  const pending = path.join(state, "pending.json");
  const day = "2026-01-02";
  const manifest = { version: "platform-v3", releaseAllowed: false, day, failures: [], panels: {} };
  for (const kind of ["competitors", "knowledge", "retirements"]) {
    const fields = { version: "fixture", status: "partial", sourceDay: day, checkedAt: day + "T03:00:00Z" };
    const panel = { kind, releaseAllowed: false, ...fields };
    manifest.panels[kind] = { ...fields, hash: sha(panel) };
    fs.writeFileSync(path.join(folder, kind + ".json"), JSON.stringify(panel));
  }
  fs.writeFileSync(path.join(folder, "manifest.json"), JSON.stringify(manifest));
  const bundle = prepare(folder);
  const older = "2026-01-01";
  let current = { releaseAllowed: false, revision: 2, panels: manifest.panels, day: older,
    digest: sha([older, ...Object.values(manifest.panels).map(panel => panel.hash)]),
    previous: action === "rollback" ? bundle.digest : sha("previous fixture") };
  const attempts = [];
  const reads = [];
  const api = async (route, command) => {
    if (!command) {
      reads.push(route);
      if (route === endpoint + "?recovery=1") return { releaseAllowed: false, verified: false, pointer: current };
      assert.equal(route, endpoint);
      return current;
    }
    attempts.push({ route, command, pending: fs.existsSync(pending) });
    current = { ...current, previous: current.digest, digest: bundle.digest, day, revision: 3,
      operationId: command.operationId, action: command.action };
  };
  const options = { action, folder, state, api, expected: 2, target: bundle.digest };
  return { options, pending, reads, attempts, bundle };
}

for (const action of ["import", "rollback"]) {
  test(action + " blocks invalid or denied guards before intent and mutation", async t => {
    const { options, attempts, pending } = fixture(t, action);
    const failed = new Error("owner changed");
    const invalid = /invalid_before_write/;
    const denied = /write_guard_denied/;
    for (const [beforeWrite, reason] of [
      [null, invalid], [false, invalid], [undefined, invalid], ["yes", invalid], [{}, invalid],
      [() => false, denied], [() => { throw failed; }, failed], [async () => false, denied],
      [async () => { throw failed; }, failed], [() => null, denied], [async () => "approved", denied],
    ]) {
      await assert.rejects(reconcile({ ...options, beforeWrite }), reason);
      assert.equal(attempts.length, 0);
      assert.equal(fs.existsSync(pending), false);
      assert.equal(fs.existsSync(options.state), false);
    }
  });

  test(action + " waits for the guard and reconciles a committed version exactly once", async t => {
    const { options, attempts, reads, pending, bundle } = fixture(t, action);
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    const result = reconcile({ ...options, beforeWrite() { started.resolve(); return gate.promise; } });
    await started.promise;
    assert.equal(attempts.length, 0);
    assert.equal(fs.existsSync(pending), false);
    gate.resolve(true);
    const receipt = await result;
    assert.equal(receipt.status, "verified");
    assert.equal(receipt.write, true);
    assert.equal(receipt.releaseAllowed, false);
    assert.equal(receipt.digest, bundle.digest);
    assert.equal(receipt.revision, 3);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].route, endpoint);
    assert.equal(attempts[0].pending, true);
    assert.equal(attempts[0].command.action, action);
    assert.equal(attempts[0].command.expected, 2);
    assert.equal(attempts[0].command.operationId, receipt.operationId);
    if (action === "rollback") assert.equal(attempts[0].command.target, bundle.digest);
    else assert.equal(attempts[0].command.archive, bundle.archive);
    assert.equal(fs.existsSync(pending), false);
    assert.equal(reads.length, 2);
    const replay = await reconcile({ ...options, beforeWrite: () => assert.fail("no second gate") });
    assert.equal(replay.write, false);
    assert.equal(replay.status, "verified");
    assert.equal(attempts.length, 1);
  });
}

test("verify, conflict and unresolved intent never invoke the mutation guard", async t => {
  const { options, attempts, pending } = fixture(t);
  const beforeWrite = () => assert.fail("guard ran without a writable revision");
  const verify = await reconcile({ ...options, action: "verify", beforeWrite });
  assert.equal(verify.write, false);
  assert.equal(verify.status, "different");
  await assert.rejects(reconcile({ ...options, expected: 1, beforeWrite }), /version_conflict/);
  fs.writeFileSync(pending, "prior intent");
  await assert.rejects(reconcile({ ...options, beforeWrite }), /unreconciled_write/);
  assert.equal(fs.readFileSync(pending, "utf8"), "prior intent");
  assert.equal(attempts.length, 0);
});

test("an omitted guard, synchronous void and fulfilled void guards preserve import semantics", async t => {
  for (const gate of [{}, { beforeWrite() {} }, { async beforeWrite() {} }]) {
    const { options, attempts } = fixture(t);
    const receipt = await reconcile({ ...options, ...gate });
    assert.equal(receipt.status, "verified");
    assert.equal(attempts.length, 1);
  }
});

test("an intent created during an asynchronous gate cannot be overwritten", async t => {
  const { options, attempts, pending } = fixture(t);
  const beforeWrite = async () => {
    fs.mkdirSync(options.state);
    fs.writeFileSync(pending, "another intent");
  };
  await assert.rejects(reconcile({ ...options, beforeWrite }), { code: "EEXIST" });
  assert.equal(attempts.length, 0);
  assert.equal(fs.readFileSync(pending, "utf8"), "another intent");
});

test("an unknown result keeps its intent and cannot start a second mutation", async t => {
  const { options, pending } = fixture(t);
  let attempts = 0;
  const api = (route, command) => {
    if (!command) return options.api(route);
    attempts++;
    throw Error("synthetic unknown response");
  };
  await assert.rejects(reconcile({ ...options, api, beforeWrite() {} }), /write_unconfirmed/);
  assert.ok(fs.existsSync(pending));
  await assert.rejects(reconcile({ ...options, api, beforeWrite() {} }), /unreconciled_write/);
  assert.equal(attempts, 1);
});
