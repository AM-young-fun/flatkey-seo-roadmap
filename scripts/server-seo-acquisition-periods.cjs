const fs = require("node:fs/promises");
const path = require("node:path");
const { bootstrap } = require("./server-seo-report-scalars.cjs");
async function main() {
  bootstrap();
  const { fetchGa4AcquisitionPeriod } = require("../src/lib/services/ga4-organic.ts");
  const { seoAcquisitionSites } = require("../src/lib/seo-earned-acquisition.ts");
  const { acquisitionPeriodSchema } = require("../src/lib/seo-acquisition-period.ts");
  const { latestClosedLa7DayRange, rollingAcquisitionRanges } = require("../src/lib/seo-date-range.ts");
  const option = key => process.argv.find(arg => arg.startsWith("--" + key + "="))?.slice(key.length + 3);
  const now = new Date(option("as-of") ?? Date.now()), end = latestClosedLa7DayRange(now).end;
  const ranges = rollingAcquisitionRanges(end), windows = [ranges.week.current, ranges.week.previous, ranges.month.current, ranges.month.previous];
  const output = path.resolve(option("out") ?? ".local/seo-acquisition-periods/" + end + ".json");
  process.env.SEO_ACQUISITION_SOURCE_DIR = output.replace(/\.json$/, "") + "-raw";
  const endpoint = process.env.SEO_ACQUISITION_API ?? "https://flatkey-seo-roadmap.vercel.app/api/seo/acquisition-period";
  const token = process.env.SEO_IMPORT_TOKEN;
  const importing = process.argv.includes("--import");
  if (importing && !token) throw Error("missing_import_credential");
  let prior = { results: [] }; try { prior = JSON.parse(await fs.readFile(process.env.SEO_ACQUISITION_PERIOD_CACHE ?? output, "utf8")); } catch {}
  const results = [];
  await fs.mkdir(path.dirname(output), { recursive: true });
  const save = () => fs.writeFile(output, JSON.stringify({ asOf: now.toISOString(), end, scope: "six-site-seo-earned-rolling7-30", results }, null, 2) + "\n", { mode: 0o600 });
  for (const window of windows) for (const site of seoAcquisitionSites) {
    const base = { site: site.domain, ...window };
    try {
      const cached = prior.results.find(row => row.site === site.domain && row.start === window.start && row.end === window.end && row.evidence);
      const evidence = cached?.evidence.registrationScope === "property-distinct-first-user-v1" && (!process.argv.includes("--refresh-daily") || cached.evidence.daily) ? acquisitionPeriodSchema.parse(cached.evidence) : acquisitionPeriodSchema.parse(await fetchGa4AcquisitionPeriod(site, window, now, cached?.evidence));
      if (importing) {
        const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
        const stored = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(evidence), signal: AbortSignal.timeout(45000) });
        if (!stored.ok) throw Error("import_" + stored.status);
        const read = await fetch(endpoint + "?" + new URLSearchParams(window), { headers, signal: AbortSignal.timeout(30000) });
        const body = await read.json();
        if (!read.ok || !body.sites?.some(row => row.site === site.domain && row.observedAt >= evidence.observedAt && row.organic === evidence.organic && row.external === evidence.external && row.owned === evidence.owned)) throw Error("readback_mismatch");
      }
      results.push({ ...base, status: importing ? "read_back" : "collected", reused: Boolean(cached), evidence });
    } catch (error) { results.push({ ...base, status: "failed", reason: error.code ?? error.message }); }
    await save();
  }
  console.log(JSON.stringify({ output, asOf: now.toISOString(), complete: results.every(row => row.evidence), results: results.map(({ evidence, ...row }) => ({ ...row, organic: evidence?.organic, external: evidence?.external, owned: evidence?.owned })) }));
  if (results.some(row => row.status === "failed")) process.exitCode = 1;
}
main().catch(error => { console.error(error.code ?? error.message); process.exitCode = 1; });
