const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register-ui-modules.cjs");
const {
  parsePublishedTargetRegistration,
  PublishedTargetRegistrationError,
  submitPublishedTargetRegistration,
} = require("../src/lib/published-target-registration-client.ts");

const kind = "published-target-registration";
const requestId = "published-target-fixture";
const beforeHash = "b".repeat(64);
const afterHash = "a".repeat(64);
const target = {
  siteDomain: "flatkey.ai", keyword: "vllm 同時接続 スループット", country: "JP", language: "ja",
  pageUrl: "https://flatkey.ai/ja/blog/vllm-continuous-batching", topicId: "original-topic", cmsId: "original-cms",
};
const serpResults = Array.from({ length: 10 }, (_, position) => `https://docs.example.com/reference-${position + 1}`);
const row = {
  ...target, firstPublishedAt: "2025-01-01T00:00:00Z", pageVerifiedAt: "2025-02-01T00:00:00Z", contentSha256: "1".repeat(64),
  evidence: [{ label: "Japanese live page verified", url: target.pageUrl }],
  serpResults, openedResults: serpResults.slice(0, 5),
};
const batch = parsePublishedTargetRegistration({ kind, requestId, rows: [row], action: "apply", expectedStateHash: "f".repeat(64) });
const preview = {
  status: "PREVIEW", requestId, stateHash: beforeHash, readbackVerified: false,
  targets: [{ ...target, keywordId: null }],
  changes: [{ keyword: target.keyword, keywordId: null, country: target.country, language: target.language,
    pageUrl: target.pageUrl, topicId: target.topicId, action: "create_keyword" }],
};
const applied = { ...preview, status: "APPLIED", stateHash: afterHash, readbackVerified: true,
  targets: [{ ...target, keywordId: "actual-keyword-id" }] };

test("forces initial preview then sends unchanged evidence, original request ID and returned state hash via same origin", async () => {
  const calls = [];
  const send = async (url, init) => {
    assert.equal(url, "/api/keywords/published-target-registration");
    assert.equal(init.method, "POST");
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    calls.push(JSON.parse(init.body));
    return Response.json(calls.length === 1 ? preview : applied);
  };
  const plan = await submitPublishedTargetRegistration(batch, null, send);
  const receipt = await submitPublishedTargetRegistration(batch, plan, send);
  assert.deepEqual(calls, [
    { kind, requestId, rows: [row], action: "preview" },
    { kind, requestId, rows: [row], action: "apply", expectedStateHash: beforeHash },
  ]);
  assert.equal(receipt.targets[0].keywordId, "actual-keyword-id");
  assert.equal(receipt.readbackVerified, true);
});

test("rejects an incomplete or mismatched readback and never applies a preview from another target batch", async () => {
  const mismatches = [
    { readbackVerified: false }, { requestId: "other" }, { targets: [] }, { changes: [] },
    { targets: [{ ...target, keywordId: null }] },
    { targets: [{ ...target, keywordId: "some-id", pageUrl: "https://flatkey.ai/blog/vllm-continuous-batching" }] },
    { targets: [{ ...target, keywordId: "some-id", cmsId: "different-cms" }] },
  ];
  for (const mismatch of mismatches) {
    await assert.rejects(submitPublishedTargetRegistration(batch, preview,
      async () => Response.json({ ...applied, ...mismatch })), /未取得完整读回回执/);
  }
  await assert.rejects(submitPublishedTargetRegistration(batch, { ...preview, requestId: "other" },
    async () => assert.fail("must not post another batch")), /预览与当前文件不一致/);
});

test("reuses the same serialized confirmation after a lost response and exposes an explicit stale preview", async () => {
  const bodies = [];
  const send = async (_url, init) => {
    bodies.push(init.body);
    if (bodies.length === 1) throw new TypeError("response lost");
    return Response.json({ ...applied, replay: true });
  };
  await assert.rejects(submitPublishedTargetRegistration(batch, preview, send), /response lost/);
  const receipt = await submitPublishedTargetRegistration(batch, preview, send);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(receipt.replay, true);
  await assert.rejects(
    submitPublishedTargetRegistration(batch, preview,
      async () => Response.json({ code: "state_changed", message: "请重新预览" }, { status: 409 })),
    error => error instanceof PublishedTargetRegistrationError && error.code === "state_changed",
  );
});
