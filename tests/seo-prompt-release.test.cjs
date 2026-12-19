const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os"), crypto = require("node:crypto");
const ts = require("typescript"), syncfs = require("node:fs");
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(syncfs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file);
const { releasePrompt, validateInput, LANGUAGES, PROTOCOL } = require("../scripts/seo-prompt-release.cjs");
const { prepareWorkflowMutation, workflowSnapshot } = require("../src/lib/seo-workflow-state.ts");
const { workflowPublicationSchema } = require("../src/lib/seo-workflow.ts");
const SEO = "https://flatkey-seo-roadmap.vercel.app", CONSOLE = "https://console.flatkey.ai";
// Preserve regression coverage for the historical create-only protocol.
const time = new Date("2026-12-16T02:45:00.500Z"), approvedAt = new Date(time.getTime() - 60000).toISOString(), createdAt = Math.floor(time.getTime() / 1000);
const secret = "fixture-seo-secret-7481", promptSecret = "fixture-prompt-secret-8713";
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });
const evidence = [{ label: "Reviewed evidence", url: "https://example.com/proof", observedAt: approvedAt }];
function fixture() {
  const localized = prefix => Object.fromEntries(Object.keys(LANGUAGES).map(l => [l, `${prefix} ${l}`]));
  const item = { slug: "blue-cup", category: "image", model: "gpt-image-2", prompt: "파란 컵", source_language: "ko", prompt_localizations: localized("Prompt"), instructions: localized("Instructions"), title: localized("Fixture"), summary: localized("Summary"), tags: ["cup"], output: { ratio: "1:1" }, artifact: { kind: "image", url: "https://example.com/cup.jpg" }, source: { platform: "Independent archive", label: "Author", url: "https://example.com/prompt-source", captured_at: approvedAt }, _seo_review: { catalogUrl: "https://example.com/catalog", revision: "snapshot-2026-12-17", originalSourceUrl: "https://example.com/prompt-source", author: "Author", license: "CC BY 4.0", reviewer: "Fixture reviewer", checkedAt: approvedAt, artifactSha256: "b".repeat(64), originalAuthorAndLicense: true, fullMediaReview: true, publicCdnVerified: true, duplicateCheck: true, generationModelVerified: true, evidence } };
  const approvedItemJSON = JSON.stringify(item), contentVersion = "sha256:" + crypto.createHash("sha256").update(approvedItemJSON).digest("hex");
  const day = time.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" }), date = new Date(day + "T00:00:00Z"); date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  const weekStart = date.toISOString().slice(0, 10);
  return { version: 1, taskId: "prompt-task", weekStart, approvedItemJSON, contentVersion };
}
async function harness(t, input = fixture()) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "prompt-release-test-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "input.json"), JSON.stringify(input));
  let rows = [], stored = null, postCount = 0, credentialReads = 0, completed = false, leased = false, tokenCounter = 0;
  const flags = { capability: true, backend: true, denied: false, mismatchApproval: false, postThrows: false, acceptBeforeThrow: true, denyAfterChecks: false };
  const parsed = validateInput(input);
  function mutate(record, action, actor = "collector", expectedVersion = 0, at = time) {
    const prepared = prepareWorkflowMutation({ requestId: crypto.randomUUID(), action, record, expectedVersion }, rows, actor, at);
    rows = rows.filter(row => !(row.kind === prepared.kind && row.record.id === prepared.record.id)); rows.push({ kind: prepared.kind, record: prepared.record });
    return prepared;
  }
  mutate({ id: "prompt-task", weekStart: input.weekStart, title: "官网提示词素材入库测试", brief: require("./fixtures/chinese-task-brief.cjs")(evidence), siteDomain: "flatkey.ai", kind: "technical", country: null, language: null, business: "API", pageType: "other", keyword: null, pageUrl: null, owner: "AI", dueAt: time.toISOString(), status: "ready", dependencies: [], evidence, nextAction: "核对素材与准确版本", contentVersion: input.contentVersion, acceptanceCriteria: ["核对内容和精确版本"], source: "automation" }, "save_task");
  const publicRow = () => { const copy = { ...parsed.item }; delete copy._seo_review; return { ...copy, contentVersion: input.contentVersion, createdAt, importCreatedAt: time.toISOString() }; };
  let checkCount = 0;
  const fetchImpl = async (url, opts) => {
    assert.equal(opts.redirect, "error"); assert.equal(opts.cache, "no-store");
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (url.startsWith(SEO)) assert.equal(opts.headers.authorization, "Bearer " + secret);
    if (url.startsWith(SEO + "/api/seo/workflow?")) return json({ ...workflowSnapshot(rows, { week: input.weekStart, allHistory: true }, "database", time), ...(flags.capability ? { capabilities: { automaticPublicationPolicy: 1 } } : {}) });
    if (url === SEO + "/api/seo/workflow/approval-check") { checkCount++; throw new Error("Prompt must not request human approval"); }
    if (url === SEO + "/api/seo/workflow/claims") {
      if (body.action === "claim") { if (completed || leased) return json({ acquired: false, reason: completed ? "completed" : "leased" }); leased = true; return json({ acquired: true, fencingToken: ++tokenCounter }); }
      if (body.action === "complete") { leased = false; completed = body.status === "completed"; return json({ acquired: false, status: body.status }); }
      throw new Error("unexpected claim");
    }
    if (url === SEO + "/api/seo/workflow") {
      assert.ok(body.claim?.fencingToken); const prepared = mutate(body.record, body.action, "collector", body.expectedVersion);
      return json({ stored: true, replay: false, kind: prepared.kind, record: prepared.record, storage: "database" });
    }
    if (url === CONSOLE + "/api/prompt-library/blue-cup") {
      assert.equal(opts.headers.authorization, undefined);
      return json(stored ? { success: true, data: { item: stored } } : { success: false }, stored ? 200 : 404, flags.backend ? { "x-prompt-import-protocol": PROTOCOL } : {});
    }
    if (url === CONSOLE + "/api/prompt-library/import") {
      postCount++; assert.equal(opts.headers.authorization, "Bearer " + promptSecret); assert.equal(body.items, undefined); assert.equal(body.create_only, true); assert.equal(body.approved_item_json, input.approvedItemJSON);
      assert.ok(rows.some(r => r.kind === "run"), "durable attempt marker must exist before POST");
      if (!flags.postThrows || flags.acceptBeforeThrow) stored = publicRow();
      if (flags.postThrows) throw new Error("lost response " + promptSecret);
      return json({ success: true, data: { protocol: PROTOCOL, created: true, content_version: input.contentVersion, created_at: createdAt, item: stored } });
    }
    throw new Error("unexpected URL " + url);
  };
  const config = { cwd: dir, env: { SEO_IMPORT_TOKEN: secret }, fetchImpl, now: () => time, credentialLoader: async () => { credentialReads++; return promptSecret; } };
  const run = execute => releasePrompt({ ...config, argv: ["--input=input.json", ...(execute ? ["--execute"] : [])] });
  return { input, dir, flags, run, config, get rows() { return rows; }, counts: () => ({ postCount, credentialReads, checkCount }), setStored(value) { stored = value; }, publicRow };
}

test("read-only preflight derives ten exact pages without human approval, never reads production credential or mutates", async t => {
  const h = await harness(t), result = await h.run(false); assert.equal(result.exitCode, 0); assert.equal(result.code, "preflight_passed_no_write"); assert.deepEqual(h.counts(), { postCount: 0, credentialReads: 0, checkCount: 0 }); assert.equal(h.rows.length, 1);
  assert.equal((await fs.stat(result.receipt)).mode & 0o777, 0o600);
});
test("production import writes one Prompt and ten published page receipts, never ten blogs or unverified success", async t => {
  const h = await harness(t), result = await h.run(true);
  assert.equal(result.exitCode, 0, JSON.stringify(result)); assert.equal(result.importedNew, 1); assert.equal(result.publishedPages, 10); assert.equal(result.verifiedPages, 0); assert.equal(result.code, "imported_pages_need_live_verification");
  assert.equal(h.counts().postCount, 1); assert.equal(h.counts().credentialReads, 1); assert.equal(h.counts().checkCount, 0);
  const pubs = h.rows.filter(r => r.kind === "publication"); assert.equal(pubs.length, 10); assert.ok(pubs.every(r => r.record.kind === "prompt" && r.record.status === "published" && r.record.verifiedAt === null));
  const snapshot = workflowSnapshot(h.rows, { week: h.input.weekStart }, "database", time); assert.equal(snapshot.summary.verifiedSourceBlogs, 0); assert.equal(snapshot.summary.verifiedTranslations, 0);
  assert.equal(h.rows.find(r => r.kind === "run").record.status, "partial");
  const again = await h.run(true); assert.equal(again.exitCode, 0, JSON.stringify(again)); assert.equal(h.counts().postCount, 1); assert.equal(again.importedNew, 0); assert.equal(h.rows.filter(r => r.kind === "publication").length, 10);
});
test("lost POST response is reconciled by exact public content without another POST", async t => {
  const h = await harness(t); h.flags.postThrows = true;
  const first = await h.run(true); assert.equal(first.exitCode, 1); assert.equal(first.outcome, "unknown_requires_readback");
  const second = await h.run(true); assert.equal(second.exitCode, 0, JSON.stringify(second)); assert.equal(second.importedNew, 0); assert.equal(second.publishedPages, 10); assert.equal(h.counts().postCount, 1);
  assert.ok(!(await fs.readFile(first.receipt, "utf8")).includes(promptSecret));
});
test("credential failure before POST leaves no permanent attempted marker and can resume", async t => {
  const h = await harness(t);
  const result = await releasePrompt({ ...h.config, argv: ["--input=input.json", "--execute"], credentialLoader: async () => { throw new Error("keychain unavailable"); } });
  assert.equal(result.exitCode, 1); assert.equal(result.productionPostAttempted, false); assert.equal(h.rows.filter(r => r.kind === "run").length, 0); assert.equal(h.counts().postCount, 0);
  const recovered = await h.run(true); assert.equal(recovered.exitCode, 0, JSON.stringify(recovered)); assert.equal(h.counts().postCount, 1);
});
test("import uses stored precise creation time, not truncated Unix seconds", async t => {
  const h = await harness(t); const second = Math.floor(time.getTime() / 1000) * 1000;
  const preciseImport = new Date(second + 2).toISOString();
  h.setStored({ ...h.publicRow(), importCreatedAt: preciseImport });
  const result = await h.run(true); assert.equal(result.exitCode, 0, JSON.stringify(result)); assert.equal(result.publishedAt, preciseImport); assert.equal(h.counts().postCount, 0);
  assert.ok(h.rows.filter(r => r.kind === "publication").every(r => r.record.publishedAt === preciseImport));
});
test("an attempted import with no exact row remains blocked and cannot blindly retry", async t => {
  const h = await harness(t); h.flags.postThrows = true; h.flags.acceptBeforeThrow = false;
  assert.equal((await h.run(true)).exitCode, 1); const again = await h.run(true); assert.equal(again.code, "previous_attempt_unknown_readback_missing"); assert.equal(h.counts().postCount, 1);
});
test("concurrent release executors produce one POST with the durable claim", async t => {
  const h = await harness(t); const results = await Promise.all([h.run(true), h.run(true)]); assert.equal(results.filter(x => x.exitCode === 0).length, 1); assert.equal(h.counts().postCount, 1);
});
test("legacy backend/platform fail closed before production writes", async t => {
  for (const flag of ["capability", "backend"]) await t.test(flag, async t => {
    const h = await harness(t); h.flags[flag] = false;
    assert.equal((await h.run(true)).exitCode, 1); assert.equal(h.counts().postCount, 0); assert.equal(h.counts().credentialReads, 0);
    assert.ok(h.rows.filter(r => r.kind === "run").every(r => !r.record.evidence.some(e => e.label === "PROMPT_POST_ATTEMPT_V1")));
  });
});
test("unversioned or edited existing slug is never overwritten", async t => {
  const h = await harness(t); h.setStored({ ...h.publicRow(), prompt: "Changed after old import" }); const result = await h.run(true); assert.equal(result.code, "existing_slug_content_conflict"); assert.equal(h.counts().postCount, 0);
});
test("prepool, incomplete locale copy, missing reviews and unsafe source URLs cannot become approved input", () => {
  const base = fixture();
  for (const mutate of [x => x.approvals = [], x => x.contentVersion = "sha256:" + "c".repeat(64)]) { const input = structuredClone(base); mutate(input); assert.throws(() => validateInput(input)); }
  for (const mutate of [x => delete x._seo_review, x => x._seo_review.fullMediaReview = false, x => x._seo_review.catalogUrl = "http://example.com/catalog", x => x.artifact.url = "http://example.com/asset", x => delete x.title.ja, x => delete x.prompt_localizations.fr, x => delete x.instructions.vi]) { const input = structuredClone(base), item = JSON.parse(input.approvedItemJSON); mutate(item); input.approvedItemJSON = JSON.stringify(item); input.contentVersion = "sha256:" + crypto.createHash("sha256").update(input.approvedItemJSON).digest("hex"); assert.throws(() => validateInput(input)); }
});
test("prompt publication schema is narrowly scoped to actual Prompt detail URLs", () => {
  const base = { id: "pub", taskId: "task", approvalId: "a", approvalItemId: "i", weekStart: "2026-11-09", runId: "r", siteDomain: "flatkey.ai", pageUrl: "https://flatkey.ai/prompts/image/cup", country: null, language: "en", keyword: null, contentVersion: "v1", title: "Cup", kind: "prompt", sourcePublicationId: null, publishedAt: approvedAt, verifiedAt: null, status: "published", liveCheck: null, evidence, failureReason: null };
  assert.equal(workflowPublicationSchema.safeParse(base).success, true);
  for (const pageUrl of ["https://flatkey.ai/blog/cup", "https://flatkey.ai/prompts/image/cup?x=1", "https://flatkey.ai.evil/prompts/image/cup", "https://www.flatkey.ai/prompts/image/cup", "https://flatkey.ai/prompts/image/%2e%2e"]) assert.equal(workflowPublicationSchema.safeParse({ ...base, pageUrl }).success, false);
});

test("post-cutover automatic Prompt production stops before any claim, credential or POST", async t => {
  const h=await harness(t);
  const result=await releasePrompt({...h.config, now:()=>new Date("2026-12-19T01:00:00Z"), argv:["--input=input.json","--execute"]});
  assert.equal(result.code,"official_stage_required");
  assert.deepEqual(h.counts(),{postCount:0,credentialReads:0,checkCount:0});
  assert.equal(h.rows.length,1);
});
