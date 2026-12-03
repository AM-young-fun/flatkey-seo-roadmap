// Run on the authorized local GA4 collector. Use --import after the API is deployed.
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const priorLoad = Module._load;
Module._load = function (name, ...args) {
  return name === "server-only" ? {} : priorLoad.call(this, name, ...args);
};
require.extensions[".ts"] = (module, file) => {
  if (!file.startsWith(path.join(root, "src") + path.sep)) throw new Error("Unexpected TypeScript module");
  const result = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: file,
  });
  module._compile(result.outputText, file);
};

const { fetchGa4SeoAcquisition } = require("../src/lib/services/ga4-organic.ts");
const { seoAcquisitionSites } = require("../src/lib/seo-earned-acquisition.ts");
const { collectionDateRange } = require("../src/lib/seo-date-range.ts");
const api = "https://flatkey-seo-roadmap.vercel.app/api/seo/earned-acquisition";

async function archive(site, range, days, token) {
  const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
  let attemptedError;
  try {
    const saved = await fetch(api, {
      method: "POST", headers, signal: AbortSignal.timeout(45_000), redirect: "error",
      body: JSON.stringify({ site: site.domain, days }),
    });
    if (!saved.ok) attemptedError = new Error("production_" + saved.status);
  } catch (error) { attemptedError = error; }
  const readback = await fetch(api + "?" + new URLSearchParams({ site: site.domain, ...range }), {
    headers, signal: AbortSignal.timeout(30_000), redirect: "error",
  });
  if (!readback.ok) throw new Error("readback_" + readback.status);
  const stored = (await readback.json()).sites?.[0]?.daily;
  if (!Array.isArray(stored) || days.some(day => !stored.some(row =>
    row.date === day.date && (row.observedAt > day.observedAt || row.observedAt === day.observedAt &&
      row.organic === day.organic && row.external === day.external && row.owned === day.owned &&
      (!day.organicRegistration || (row.organicRegistration?.visitors === day.organicRegistration.visitors &&
        row.organicRegistration?.registered === day.organicRegistration.registered)))))) {
    throw attemptedError ?? new Error("readback_mismatch");
  }
}

async function main() {
  const options = process.argv.slice(2);
  const shouldImport = options.includes("--import");
  const token = process.env.SEO_IMPORT_TOKEN;
  if (shouldImport && !token) throw new Error("missing_import_credential");
  const length = Number(options.find(arg => arg.startsWith("--days="))?.slice(7) ?? 7);
  if (!Number.isInteger(length) || length < 1 || length > 90) throw new Error("invalid_day_count");
  const out = options.find(arg => arg.startsWith("--out="))?.slice(6);
  const from = new Date();
  const results = await Promise.all(seoAcquisitionSites.map(async site => {
    const range = collectionDateRange(length, from, site.ga4TimeZone);
    const base = { site: site.domain, property: site.ga4, timezone: site.ga4TimeZone, ...range };
    let days = [];
    try {
      days = await fetchGa4SeoAcquisition(site, range);
      if (!days.length) return { ...base, status: "no_coverage", days };
      if (shouldImport) await archive(site, range, days, token);
      return { ...base, status: shouldImport ? "read_back" : "collected", days };
    } catch (error) {
      return { ...base, status: "failed", reason: error.code ?? error.message, days };
    }
  }));
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 2) + "\n", { mode: 0o600 });
  for (const { days, ...status } of results) console.log(JSON.stringify({
    ...status, measuredDays: days.length, organicRegistrationDays: days.filter(row => row.organicRegistration).length, totals: days.length ? days.reduce((total, row) => ({
      organic: total.organic + row.organic, external: total.external + row.external, owned: total.owned + row.owned,
    }), { organic: 0, external: 0, owned: 0 }) : null,
  }));
  if (results.some(row => row.status === "failed")) process.exitCode = 1;
}
main().catch(error => { console.error(error.code ?? error.message); process.exitCode = 1; });
