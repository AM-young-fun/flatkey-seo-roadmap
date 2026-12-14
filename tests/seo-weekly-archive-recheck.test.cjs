const assert = require("node:assert/strict");
const test = require("node:test");
const { recheckWeeklyTrend } = require("../scripts/server-seo-acquisition-periods.cjs");

const siteDomains = ["flatkey.ai", "modelfit.cc", "rackrate.org", "mochichatbot.com", "jev-llm.com", "rougecue.org"];
const weeks = Array.from({ length: 8 }, (_, index) => {
  const start = new Date(Date.UTC(2026, 9, 18 + index * 7)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(2026, 9, 24 + index * 7)).toISOString().slice(0, 10);
  return { start, end, sessions: index === 3 ? 0 : 1790 };
});

test("the original job reuses the already complete eight weeks, including a real zero", async () => {
  const unexpected = () => assert.fail("complete weeks should not trigger detail reads or fresh collection");
  assert.deepEqual(await recheckWeeklyTrend({
    readTrend: async () => ({ weeks }), siteDomains,
    readPeriod: unexpected, attempted: unexpected, collect: unexpected,
  }), { status: "complete", weeks });
});

test("an old gap is backfilled for missing sites only and then read back", async () => {
  const { start, end } = weeks[1];
  const initial = weeks.map(week => week.end === end ? { ...week, sessions: null } : week);
  const collected = [];
  let reads = 0;
  const result = await recheckWeeklyTrend({
    readTrend: async () => ({ weeks: reads++ ? weeks : initial }), siteDomains,
    readPeriod: async window => {
      assert.deepEqual(window, { start, end });
      return { missingSites: ["modelfit.cc", "flatkey.ai"] };
    },
    attempted: (_window, site) => site === "flatkey.ai",
    collect: async (window, site) => collected.push({ ...window, site }),
  });
  assert.deepEqual(collected, [{ start, end, site: "modelfit.cc" }]);
  assert.deepEqual(result, { status: "complete", weeks });
  assert.equal(reads, 2);
});

test("unavailable site evidence leaves a visible gap for the next scheduled run", async () => {
  const incomplete = weeks.map((week, index) => index === 7 ? { ...week, sessions: null } : week);
  let attempts = 0;
  const result = await recheckWeeklyTrend({
    readTrend: async () => ({ weeks: incomplete }), siteDomains,
    readPeriod: async () => ({ missingSites: ["jev-llm.com"] }), attempted: () => false,
    collect: async () => { attempts++; },
  });
  assert.equal(attempts, 1);
  assert.deepEqual(result, { status: "partial", weeks: incomplete });
});
