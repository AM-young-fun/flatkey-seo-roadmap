const fs = require("node:fs/promises");
const path = require("node:path");
async function recheckWeeklyTrend({ readTrend, readPeriod, siteDomains, attempted, collect }) {
  const readWeeks = async () => {
    const { weeks } = await readTrend();
    if (!Array.isArray(weeks) || weeks.length !== 8 || weeks.some(week =>
      !week || typeof week.start !== "string" || typeof week.end !== "string"
      || (week.sessions !== null && (!Number.isSafeInteger(week.sessions) || week.sessions < 0)))) {
      throw Error("weekly_trend_invalid_readback");
    }
    return weeks;
  };
  let weeks = await readWeeks();
  const gaps = weeks.filter(week => week.sessions === null);
  for (const { start, end } of gaps) {
    const window = { start, end };
    const { missingSites } = await readPeriod(window);
    if (!Array.isArray(missingSites) || missingSites.some(site => !siteDomains.includes(site))) {
      throw Error("weekly_trend_invalid_missing_sites");
    }
    for (const site of siteDomains) {
      if (missingSites.includes(site) && !attempted(window, site)) await collect(window, site);
    }
  }
  if (gaps.length) weeks = await readWeeks();
  return { status: weeks.some(week => week.sessions === null) ? "partial" : "complete", weeks };
}
async function main() {
  require("./server-seo-report-scalars.cjs").bootstrap();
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
  let prior = { results: [] }; try { prior = JSON.parse(await fs.readFile(process.env.SEO_ACQUISITION_PERIOD_CACHE ?? output, "utf8")); } catch { /* An absent or unreadable cache leaves the initial empty result. */ }
  const results = [];
  const acquisitionDayCache = new Map();
  const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
  const weeklyOnly = process.argv.includes("--weekly-trend-only");
  if (weeklyOnly && !importing) throw Error("weekly_trend_check_requires_archive_access");
  let weeklyTrend;
  await fs.mkdir(path.dirname(output), { recursive: true });
  const save = () => fs.writeFile(output, JSON.stringify({
    asOf: now.toISOString(), end, scope: "six-site-seo-earned-rolling7-30", results, ...(weeklyTrend ? { weeklyTrend } : {}),
  }, null, 2) + "\n", { mode: 0o600 });
  const readArchive = async params => {
    const response = await fetch(endpoint + "?" + new URLSearchParams(params), { headers, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error("archive_read_" + response.status);
    return response.json();
  };
  async function collect(window, site) {
    const base = { site: site.domain, ...window };
    try {
      const cached = prior.results.find(row => row.site === site.domain && row.start === window.start && row.end === window.end && row.evidence);
      const modelfit = site.domain === "modelfit.cc";
      const needsDaily = modelfit || process.argv.includes("--refresh-daily");
      const evidence = cached?.evidence.registrationScope === "property-distinct-first-user-v1" && (!needsDaily || cached.evidence.daily)
        ? acquisitionPeriodSchema.parse(cached.evidence)
        : acquisitionPeriodSchema.parse(await fetchGa4AcquisitionPeriod(site, window, now, cached?.evidence, acquisitionDayCache));
      if (importing) {
        if (modelfit && !evidence.daily) {
          const archived = (await readArchive(window)).sites?.find(row => row.site === site.domain && row.daily);
          if (archived) {
            results.push({ ...base, status: "read_back", dailyStatus: "retained_verified_archive", evidence: acquisitionPeriodSchema.parse(archived) });
            await save();
            return;
          }
        }
        const stored = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(evidence), signal: AbortSignal.timeout(45000) });
        if (!stored.ok) throw Error("import_" + stored.status);
        const body = await readArchive(window);
        if (!body.sites?.some(row => row.site === site.domain && row.observedAt >= evidence.observedAt &&
          row.organic === evidence.organic && row.external === evidence.external && row.owned === evidence.owned &&
          (!evidence.daily || JSON.stringify(row.daily) === JSON.stringify(evidence.daily)))) throw Error("readback_mismatch");
      }
      results.push({ ...base, status: importing ? "read_back" : "collected", reused: Boolean(cached),
        ...(modelfit ? { dailyStatus: evidence.daily ? "complete" : "source_incomplete" } : {}), evidence });
    } catch (error) { results.push({ ...base, status: "failed", reason: error.code ?? error.message }); }
    await save();
  }
  if (!weeklyOnly) {
    for (const window of windows) for (const site of seoAcquisitionSites) await collect(window, site);
  }
  if (importing) {
    try {
      weeklyTrend = await recheckWeeklyTrend({
        readTrend: () => readArchive({ view: "weekly-trend", end }),
        readPeriod: readArchive,
        siteDomains: seoAcquisitionSites.map(site => site.domain),
        attempted: (window, site) => results.some(row => row.site === site && row.start === window.start && row.end === window.end),
        collect: (window, site) => collect(window, seoAcquisitionSites.find(item => item.domain === site)),
      });
    } catch (error) {
      weeklyTrend = { status: "failed", reason: error.code ?? error.message };
    }
    await save();
  }
  const complete = results.every(row => row.evidence && row.dailyStatus !== "source_incomplete") && (!weeklyTrend || weeklyTrend.status === "complete");
  console.log(JSON.stringify({ output, asOf: now.toISOString(), complete, weeklyTrend, results: results.map(({ evidence, ...row }) => ({ ...row, organic: evidence?.organic, external: evidence?.external, owned: evidence?.owned })) }));
  if (!complete) process.exitCode = 1;
}
module.exports = { recheckWeeklyTrend };
if (require.main === module) main().catch(error => { console.error(error.code ?? error.message); process.exitCode = 1; });
