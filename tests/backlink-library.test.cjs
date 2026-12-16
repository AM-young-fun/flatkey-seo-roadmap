const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");

const script = join(__dirname, "../scripts/backlink-library.mjs");
function site(domain, fields = {}) {
  return { site: domain, entry_url: "https://" + domain + "/submit", verdict: "免费类", source: "人工复核",
    group: "直接提交", industry: "AI产品工具", site_type: "导航与产品发布类", scope: "整站", ...fields };
}
function run(t, { usable = [], unavailable = [], user, publishers = [], prior = [], args = [] }) {
  const home = mkdtempSync(join(tmpdir(), "backlink-library-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".codex/skills/seo-ai-link/assets/library");
  const paths = [];
  function save(file, content) {
    writeFileSync(file, content);
    paths.push([file, content]);
  }
  function library(path, good, bad) {
    mkdirSync(path, { recursive: true });
    const lines = rows => rows.map(row => JSON.stringify(row)).join("\n");
    save(join(path, "usable_sites.jsonl"), lines(good));
    save(join(path, "unusable_sites.jsonl"), lines(bad));
  }
  library(dir, usable, unavailable);
  save(join(home, "queue.json"), JSON.stringify({ version: 4, publishers, due: [{ note: "secret sentinel" }] }));
  save(join(home, "prior.json"), JSON.stringify(prior));
  if (user) library(join(home, "user"), user.good ?? [], user.bad ?? []);
  const before = readdirSync(home, { recursive: true });
  const result = spawnSync(process.execPath, ["--permission", "--allow-fs-read=*", script,
    "queue.json", "prior.json", ...(user ? ["--user-library", "user"] : []), ...args], {
    env: { HOME: home, USERPROFILE: home }, cwd: home, encoding: "utf8",
  });
  assert.deepEqual(readdirSync(home, { recursive: true }), before);
  for (const [file, text] of paths) assert.equal(readFileSync(file, "utf8"), text);
  return result;
}
function success(t, args) {
  const result = run(t, args);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /secret sentinel/);
  const data = JSON.parse(result.stdout);
  assert.equal(data.mode, "local-review-only");
  assert.ok(!data.items && !data.review);
  assert.equal(data.stats.eligible + Object.values(data.stats.excluded).reduce((a, b) => a + b, 0), data.stats.unique);
  return data;
}

test("deduplicates publisher keys and only the target brand in raw directory records", t => {
  const raw = (brand, url) => ({ neAxLXE: { name: brand }, Xi2MZKv: url, "01ZM8y7": "secret sentinel" });
  const data = success(t, {
    publishers: ["one.example", "github.com/org/repo"],
    prior: [{ imkmNPk: false }, raw("Flatkey", "https://www.two.example./a"), raw("Other", "https://three.example/")],
    usable: [site("www.ONE.example"), site("two.example"), site("three.example", { how: "secret sentinel" }),
      site("github.com/Org/Repo"), site("github.com/org/different")],
  });
  assert.deepEqual(data.leads.map(r => r.publisher), ["github.com/org/different", "three.example"]);
  assert.equal(data.stats.platformKeys, 2);
  assert.equal(data.stats.historicalKeys, 1);
  assert.equal(data.stats.excluded.platform, 2);
  assert.equal(data.stats.excluded.historical, 1);
});

test("user exclusions win over bundled positives and keep original IDs on corrections", t => {
  const data = success(t, {
    usable: [site("skip.example"), site("update.example", { ccg_id: "ccg-0001" })],
    unavailable: [site("blocked.example")],
    user: { good: [site("update.example", { entry_url: "https://update.example/new" })], bad: [site("skip.example")] },
  });
  assert.equal(data.stats.replaced, 2);
  assert.equal(data.leads.length, 1);
  assert.equal(data.leads[0].originalId, "ccg-0001");
  assert.equal(data.leads[0].status, "待人工核实");
  assert.equal(data.leads[0].entryUrl, "https://update.example/new");
  assert.equal(data.leads[0].origin, "user");
});

test("keeps risky, non-free, unknown and unrelated records off the local shortlist", t => {
  const cases = [{ paid_option: "premium" }, { verdict: "付费类" }, { check: "需先点赞" }, { reason: "挂回链" },
    { site_type: "要挂回链或徽章" }, { how: "mandatory badge" }, { noindex: true }, { scope: "页面" },
    { industry: "艺术与娱乐" }, { entry_url: null }, { group: null }, { entry_url: "https://other.example/submit" },
    { entry_url: "file:///private" }, { entry_url: "https://bad:login@case13.example/" },
    { entry_url: "https://case14.example/submit?token=private" }];
  const data = success(t, { usable: cases.map((fields, i) => site("case" + i + ".example", fields)) });
  assert.equal(data.stats.eligible, 0);
  assert.deepEqual(data.leads, []);
});

test("returns the full queue by default and limits only explicit previews", t => {
  const rows = [site("directory.example", { industry: "综合导航站" }),
    site("tech.example", { industry: "计算机、电子与科技" }), site("tools.example")];
  const data = success(t, { usable: rows, args: ["--limit", "2"] });
  assert.deepEqual(data.leads.map(r => r.publisher), ["tools.example", "tech.example"]);
  assert.equal(data.stats.eligible, 3);
  assert.equal(data.groups[2].shown, 0);
  assert.equal(data.groups[2].eligible, 1);
  const usable = Array.from({ length: 26 }, (_, i) => site(i + ".example"));
  const full = success(t, { usable });
  assert.equal(full.stats.shown, usable.length);
  const all = success(t, { usable, args: ["--limit", "all"] });
  assert.deepEqual(full.leads, all.leads);
  assert.equal(all.limit, "all");
  assert.equal(all.stats.shown, 26);
  assert.equal(all.leads.length, all.stats.eligible);
});

test("fails closed on unknown prior format or an excessive limit", t => {
  for (const args of [{ prior: [{ source: "example.org" }] }, { args: ["--limit", "26"] }]) {
    const result = run(t, args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
  }
});
