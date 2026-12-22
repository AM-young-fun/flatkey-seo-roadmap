const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./register-ui-modules.cjs");

test("browser GSC evidence is validated and takes precedence for the exact site-day", async () => {
  const { readBrowserGscEvidence, mergeBrowserGscEvidence } = require("../src/lib/browser-gsc-evidence.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "browser-gsc-"));
  const row = { kind:"gsc-site", date:"2026-12-20", observedAt:"2026-12-22T13:00:00Z", source:"browser-export", complete:true,
    property:"sc-domain:jev-llm.com", clicks:18, impressions:420, position:5.8 };
  const file = path.join(dir, "snapshot.json");
  fs.writeFileSync(file, JSON.stringify({ schema:"browser-gsc-cluster-v1", source:"Google Search Console browser UI export",
    generatedAt:"2026-12-22T13:00:00Z", finalizedThrough:"2026-12-20", archives:[], observations:[row] }));
  const prior = process.env.SEO_BROWSER_GSC_SNAPSHOT;
  process.env.SEO_BROWSER_GSC_SNAPSHOT = file;
  try {
    const browser = await readBrowserGscEvidence();
    assert.equal(browser.length, 1);
    const merged = mergeBrowserGscEvidence([{...row, clicks:1, source:"google-api"}], browser);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].clicks, 18);
    assert.equal(merged[0].source, "browser-export");
  } finally {
    if (prior === undefined) delete process.env.SEO_BROWSER_GSC_SNAPSHOT; else process.env.SEO_BROWSER_GSC_SNAPSHOT = prior;
    fs.rmSync(dir, {recursive:true, force:true});
  }
});

test("invalid browser snapshots fail closed", async () => {
  const { readBrowserGscEvidence } = require("../src/lib/browser-gsc-evidence.ts");
  const prior = process.env.SEO_BROWSER_GSC_SNAPSHOT;
  process.env.SEO_BROWSER_GSC_SNAPSHOT = "/tmp/does-not-exist-browser-gsc.json";
  try { assert.deepEqual(await readBrowserGscEvidence(), []); }
  finally { if (prior === undefined) delete process.env.SEO_BROWSER_GSC_SNAPSHOT; else process.env.SEO_BROWSER_GSC_SNAPSHOT = prior; }
});
