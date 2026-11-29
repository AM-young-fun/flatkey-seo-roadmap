const assert = require('node:assert/strict');
const { test } = require('node:test');
require('./register-ui-modules.cjs');
const { publishedTargetRegistrationSchema } = require('../src/lib/published-target-registration.ts');

function registration() {
  const serpResults = Array.from({ length: 10 }, (_, index) => `https://example.com/page-${index}`);
  const pageUrl = 'https://flatkey.ai/ja/blog/h100-gpu-price';
  return { kind: 'published-target-registration', action: 'preview', requestId: 'fixture-h100-original', rows: [{
    siteDomain: 'flatkey.ai', keyword: 'nvidia h100 値段', topicId: 'topic-flatkey-gpu', country: 'JP', language: 'ja', pageUrl,
    pageVerifiedAt: '2026-07-19T08:15:00Z', firstPublishedAt: '2026-06-02T20:15:03+08:00', cmsId: 'existing-cms-id',
    contentSha256: 'a'.repeat(64), evidence: [{ label: '日本での同一記事と確定した原稿', url: pageUrl }],
    serpResults, openedResults: serpResults.slice(0, 5),
  }] };
}

test('accepts a reviewed original page in its own locale and protects the apply step', () => {
  const command = registration();
  assert.equal(publishedTargetRegistrationSchema.safeParse(command).success, true);
  assert.equal(publishedTargetRegistrationSchema.safeParse({ ...command, action: 'apply' }).success, false);
  assert.equal(publishedTargetRegistrationSchema.safeParse({ ...command, action: 'apply', expectedStateHash: 'b'.repeat(64) }).success, true);
});

test('rejects a translation in the wrong market, a non-blog URL, or incomplete first-page evidence', () => {
  const rejects = [
    row => ({ ...row, country: 'US' }),
    row => ({ ...row, pageUrl: 'https://flatkey.ai/blog/h100-gpu-price' }),
    row => ({ ...row, pageUrl: 'https://flatkey.ai/admin/ja/blog/h100-gpu-price' }),
    row => ({ ...row, pageUrl: 'https://other-site.test/ja/blog/h100-gpu-price' }),
    row => ({ ...row, openedResults: row.serpResults.slice(1, 6) }),
    row => ({ ...row, evidence: [{ label: 'Other page', url: 'https://flatkey.ai/ja/blog/another-page' }] }),
  ];
  for (const change of rejects) {
    const command = registration();
    assert.equal(publishedTargetRegistrationSchema.safeParse({ ...command, rows: [change(command.rows[0])] }).success, false);
  }
});

test('rejects repeated original words despite case and width differences', () => {
  const command = registration();
  const row = command.rows[0];
  const pageUrl = 'https://flatkey.ai/ja/blog/h100-another';
  const duplicate = { ...row, keyword: 'ＮＶＩＤＩＡ H100 値段', pageUrl, evidence: [{ label: 'Other page', url: pageUrl }] };
  assert.equal(publishedTargetRegistrationSchema.safeParse({ ...command, rows: [row, duplicate] }).success, false);
});
