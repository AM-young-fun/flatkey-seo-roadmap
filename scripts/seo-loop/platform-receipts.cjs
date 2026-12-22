"use strict";
// Private dashboard projection only. Do not write to the analytics or CMS tables.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { validMarketPages } = require("../lib/gsc-market-pages.cjs");
const { validRegistrations } = require("../lib/ga4-browser-registrations.cjs");
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const read = file => {
  if (!fs.lstatSync(file).isFile()) throw Error("invalid_source");
  return JSON.parse(fs.readFileSync(file, "utf8"));
};
function browserEvidence(file) {
  const doc = read(file);
  if (doc.schema !== "browser-gsc-cluster-v1" || doc.source !== "Google Search Console browser UI export" ||
    !Array.isArray(doc.observations) || !Array.isArray(doc.archives) || !doc.archives.length ||
    !/^\d{4}-\d\d-\d\d$/.test(doc.finalizedThrough) || !Number.isFinite(Date.parse(doc.generatedAt))) throw Error("invalid_browser_evidence");
  const byProperty = new Map();
  for (const a of doc.archives) {
    const zip = path.join(path.dirname(file),path.basename(a.archive));
    if (!fs.lstatSync(zip).isFile() || sha(fs.readFileSync(zip)) !== a.archiveSha256 || byProperty.has(a.property)) throw Error("invalid_archive");
    byProperty.set(a.property,a);
  }
  const keys = new Set();
  const observations = doc.observations.map(({kind,date,observedAt,source,complete,property,clicks,impressions,position})=>{
    const a = byProperty.get(property), key = property + "/" + date;
    if (!a || keys.has(key) || kind !== "gsc-site" || source !== "browser-export" ||
        date < a.start || date > a.end || observedAt !== a.observedAt || typeof complete !== "boolean" ||
        complete && (date > doc.finalizedThrough || date > a.finalizedThrough) ||
        ![clicks,impressions].every(n=>Number.isSafeInteger(n) && n>=0) ||
        position!==null && (!Number.isFinite(position) || position<0)) throw Error("invalid_browser_row");
    keys.add(key);
    return {kind,date,observedAt,source,complete,property,clicks,impressions,position};
  });
  return {schema:doc.schema,source:doc.source,generatedAt:doc.generatedAt,finalizedThrough:doc.finalizedThrough,observations};
}
function verifiedChecks(proof) {
  if (proof.source !== "https://flatkey.ai" || !Array.isArray(proof.retired)) throw Error("invalid_production_proof");
  const checks = new Map();
  for (const {path,checkedAt,http,robots,cache} of proof.retired) {
    if (!/^\/(?:[a-z]{2}\/)?(?:blog|tools)\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(path) ||
        !Number.isFinite(Date.parse(checkedAt)) || !Number.isInteger(http) || http<200 || http>599 ||
        (http === 410 && (!/\bnoindex\b/i.test(robots) || !/\bno-store\b/i.test(cache)))) throw Error("invalid_http_check");
    if (!checks.has(path) || Date.parse(checkedAt)>Date.parse(checks.get(path).checkedAt)) checks.set(path,{path,http,checkedAt});
  }
  return [...checks.values()];
}
function landingGaps(source, cutoff) {
  if (source?.status !== "partial" || !Array.isArray(source.gaps) || source.actual !== cutoff ||
      !Array.isArray(source.reasons) || source.reasons.length !== 1 || source.reasons[0] !== "unverified-landing-host") return [];
  const entries = new Map();
  for (const pair of source.gaps) {
    if (!Array.isArray(pair) || pair.length !== 2) throw Error("invalid_landing_gap");
    const [market,date] = pair;
    if (!["US","ES","BR","JP","all"].includes(market) || typeof date !== "string" ||
        !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date || date > cutoff ||
        Date.parse(cutoff) - Date.parse(date) > 6 * 86400000) throw Error("invalid_landing_gap");
    const dates = entries.get(market) || new Set();
    dates.add(date);
    entries.set(market,dates);
  }
  return Array.from(entries, ([market,dates]) => ({
    scope:"ga4-pages:" + market, status:"partial", dates:[...dates].sort(),
  }));
}

function enrichRegistrations(panel, root, day) {
  const source = panel.sourceDay;
  if (!/^\d{4}-\d\d-\d\d$/.test(source) || source > day || !/^\d{4}-\d\d-\d\d$/.test(panel.cutoff)) return;
  // Older snapshots predate the grouped landing attribution gaps. Use only
  // the matching, still partial rule, without changing any verified dates.
  const rule = panel.rules?.rules?.find(r => r.id === "ga4-page-registrations");
  const snapshot = path.join(root,source,"knowledge-snapshot.json");
  if (rule?.status === "partial" && rule.actual === panel.cutoff && Array.isArray(rule.gaps) &&
      !rule.gaps.length && fs.existsSync(snapshot)) {
    const k = read(snapshot);
    if (k.day === source && k.version === panel.version && k.cutoff === panel.cutoff && k.releaseAllowed === false)
      rule.gaps = landingGaps(k.sources?.[rule.id],panel.cutoff);
  }
  const directory = path.resolve(root,"../browser-ga4");
  if (!fs.existsSync(directory)) return;
  const files = fs.readdirSync(directory).filter(f => /^\d{4}-\d\d-\d\d-registration\.json$/.test(f) &&
    f.slice(0,10) <= day).sort().reverse();
  for (const file of files) {
    const doc = read(path.join(directory,file));
    if (!validRegistrations(doc) ||
        new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(doc.observedAt)) !== file.slice(0,10))
      throw Error("invalid_browser_registrations");
    if (doc.end > panel.cutoff) continue;
    const prior = panel.browserGa4;
    if (!prior || doc.end > prior.end || (doc.end === prior.end && Date.parse(doc.observedAt) > Date.parse(prior.observedAt)))
      panel.browserGa4 = doc;
    if (doc.end === panel.cutoff) break;
  }
}
function enrichMarketPages(panel, root, day) {
  const folder = path.resolve(root,"../browser-gsc-markets");
  if (!fs.existsSync(folder) || !/^\d{4}-\d\d-\d\d$/.test(panel.final)) return;
  const candidates = fs.readdirSync(folder).filter(s=>/^\d{4}-\d\d-\d\d$/.test(s) && s<=day).sort().reverse();
  for (const date of candidates) {
    const dir = path.join(folder,date), file = path.join(dir,"matches.json");
    const acceptance = path.join(dir,"accepted.json");
    if (!fs.existsSync(acceptance)) continue;
    const evidence = read(acceptance);
    const doc = read(file), captured = path.join(dir,"visible.json"), screen = read(captured);
    if (evidence.schema!=="browser-market-acceptance-v1" || evidence.approval!=="read-only" ||
        evidence.matchesSha256!==sha(fs.readFileSync(file)) || evidence.sourceSha256!==doc.screenHash ||
        evidence.archiveSha256!==doc.archiveHash || !/^[a-f0-9]{64}$/.test(doc.archiveHash) ||
        doc.schema!=="verified-browser-market-pages-v1" || doc.releaseAllowed!==false || screen.releaseAllowed!==false ||
        doc.screenHash!==sha(fs.readFileSync(captured)) || doc.listDigest!==screen.hashes?.rows ||
        !/^[a-f0-9]{64}$/.test(doc.listDigest) || doc.summaryDigest!==screen.hashes?.indicators ||
        !/^[a-f0-9]{64}$/.test(doc.summaryDigest) || doc.property!==screen.site || doc.source!==screen.source ||
        doc.start!==screen.start || doc.end!==screen.end || doc.matched!==28 || !Array.isArray(doc.records))
      throw Error("invalid_page_proof");
    const days = doc.records.map(({market,date,observedAt,visibleRows,site,pageView,officialByPage,rowsHash})=>{
      if (!/^[a-f0-9]{64}$/.test(rowsHash)) throw Error("invalid_page_row");
      return {market,date,observedAt,visibleRows,site,pageView,officialByPage};
    });
    const report = {schema:"browser-gsc-market-v1",property:doc.property,source:doc.source,type:screen.type,
      start:doc.start,end:doc.end,verifiedAt:doc.verifiedAt,days};
    if (!validMarketPages(report) || days.reduce((sum,r)=>sum+r.visibleRows,0)!==doc.siteRows ||
        new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(doc.verifiedAt))!==date)
      throw Error("invalid_page_report");
    if (doc.end>panel.final) continue;
    const old = panel.browserGscPages;
    if (!old || report.end>old.end || (report.end===old.end && report.verifiedAt>old.verifiedAt))
      panel.browserGscPages=report;
    if (doc.end===panel.final) break;
  }
}
function enrich(panels, root, day) {
  const directory=path.resolve(root,"../lifecycle/production");
  if (panels.retirements?.rows && fs.existsSync(directory)) {
    const latest = new Map();
    for (const file of fs.readdirSync(directory).filter(f=>/^\d{4}-\d\d-\d\d[-a-z0-9]*\.json$/.test(f)&&f.slice(0,10)<=day).sort()) {
      for (const check of verifiedChecks(read(path.join(directory,file)))) {
        if (!latest.has(check.path) || Date.parse(check.checkedAt)>Date.parse(latest.get(check.path).checkedAt)) latest.set(check.path,check);
      }
    }
    if (latest.size) panels.retirements.productionChecks=[...latest.values()];
  }
  if (panels.knowledge && panels.knowledge.status!=="absent" && fs.existsSync(root)) {
    enrichRegistrations(panels.knowledge,root,day);
    enrichMarketPages(panels.knowledge,root,day);
    const days=fs.readdirSync(root).filter(name=>/^\d{4}-\d\d-\d\d$/.test(name) && name<=day).sort().reverse();
    for (const source of days) {
      const file=path.join(root,source,"browser-gsc/overview/observations.json");
      if (fs.existsSync(file)) { panels.knowledge.browserGsc=browserEvidence(file); break; }
    }
  }
}
module.exports={browserEvidence,verifiedChecks,landingGaps,enrich};
