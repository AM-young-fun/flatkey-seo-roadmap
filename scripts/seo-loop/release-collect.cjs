// Read-only, finalized GSC Web evidence for pending post-publication checks.
const fs = require('node:fs');
const path = require('node:path');
const browser = require('../../scripts/seo-loop/browser-source.cjs');
const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
const dayDirectory = path.resolve(__dirname,'../../.local/seo-rank-loop/data',today);
const property = 'sc-domain:flatkey.ai';
const markets = { US: 'usa', ES: 'esp' };
const output = path.join(dayDirectory, 'foundation', 'growth', 'release-gsc-targeted.json');

function shift(day, offset) {
  const value = new Date(day + 'T00:00:00Z');
  if (value.toISOString().slice(0, 10) !== day) throw Error('invalid_date');
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function select(gapReport) {
  const targets = gapReport.pendingRequests.map(entry => ({
    ...entry, start:entry.windows.before.start, beforeEnd:entry.windows.before.end,
    afterStart:entry.windows.after.start, end:entry.windows.after.end, releaseDay:shift(entry.windows.before.end,1)
  }));
  for (const entry of targets) {
    const url = new URL(entry.url);
    if (url.origin !== 'https://flatkey.ai' || url.username || url.password || url.search || url.hash ||
        !Object.hasOwn(markets, entry.market) || ![7, 14, 28].includes(entry.days) ||
        entry.start !== shift(entry.releaseDay, -entry.days) || entry.beforeEnd !== shift(entry.releaseDay, -1) ||
        entry.afterStart !== shift(entry.releaseDay, 1) || entry.end !== shift(entry.releaseDay, entry.days) ||
        entry.end > gapReport.cutoff || !entry.references?.length ||
        !['query-page-market','page-market'].includes(entry.scope) ||
        (entry.scope === 'query-page-market' ? !entry.keyword : entry.keyword !== null)) {
      throw Error('invalid_target');
    }
  }
  return targets;
}

async function query(request) {
  try {
    return {request,status:'ok',result:browser.gsc(property,request)};
  } catch(error) {
    return {request,status:'unavailable',code:error.message==='missing_browser_export'?error.message:'browser_scope_unverified'};
  }
}

function filtersFor(target) {
  const filters = [ ['page', target.url], ['country', markets[target.market]] ];
  if (target.scope === 'query-page-market') filters.push(['query', target.keyword]);
  return [{ groupType: 'and', filters: filters.map(([dimension, expression]) => ({ dimension, operator: 'equals', expression })) }];
}

function requestFor(target, startDate, endDate, daily) {
  return { startDate, endDate, type: 'web', dataState: 'final', aggregationType: 'byPage',
    dimensions: daily ? ['date'] : [], rowLimit: 1000, dimensionFilterGroups: filtersFor(target) };
}

function save(receipt) {
  fs.mkdirSync(path.dirname(output),{recursive:true,mode:0o700});
  const pending = output + '.' + process.pid + '.tmp';
  fs.writeFileSync(pending, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  if(fs.existsSync(output)){
    const prior = output.replace('.json','-'+Date.now()+'-'+process.pid+'.json');
    fs.copyFileSync(output,prior,fs.constants.COPYFILE_EXCL);
  }
  fs.renameSync(pending, output);
}

async function main() {
  if(!require('./workday.cjs').canRun())return;
  const read = name => JSON.parse(fs.readFileSync(path.join(dayDirectory,name+'.json'),'utf8'));
  const {end,cutoff,property:site,gaps} = read('gsc');
  const gapReport = {...read('release-windows'),cutoff:end};
  if(gapReport.day!==today||gapReport.finalThrough!==end)throw Error('stale_release_request');
  if(!gapReport.pendingRequests.length)return;
  const la = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
  if(gaps.length||site!==property||end>cutoff||cutoff>shift(la,-1)||cutoff<shift(la,-2))throw Error('invalid_gsc_dates');
  const targets = select(gapReport);
  const checkedAt = new Date().toISOString();
  const receipt = { schemaVersion: 1, property, source: 'Google Search Console Search Analytics', collection:'browser-export',
    day: gapReport.day, checkedAt, timeZone: 'America/Los_Angeles', cutoff: gapReport.cutoff, status: 'started', targets: [] };
  try {
    if (targets.length) {
      const startDate = targets.map(target => target.start).sort()[0];
      const endDate = targets.map(target => target.end).sort().at(-1);
      receipt.coverage = await query({ startDate, endDate, dimensions: ['date'], rowLimit: 1000,
        type: 'web', dataState: 'final', aggregationType: 'byProperty' });
      const jobs = new Map();
      for (const target of targets) {
        const key = JSON.stringify([target.scope, target.market, target.keyword, target.url, target.start, target.end]);
        if (!jobs.has(key)) jobs.set(key, { target, references: [] });
        jobs.get(key).references.push(...target.references);
      }
      const work = [...jobs.values()];
      const readings = Array(work.length);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, work.length) }, async () => {
        while (next < work.length) {
          const index = next++;
          const { target, references } = work[index];
          const { scope, market, keyword, url, days, start, beforeEnd, afterStart, end } = target;
          const read = { scope, market, keyword, url, days, references };
          for (const [name, from, to] of [['before', start, beforeEnd], ['after', afterStart, end]]) {
            read[name] = { daily: await query(requestFor(target, from, to, true)),
              aggregate: await query(requestFor(target, from, to, false)) };
          }
          readings[index] = read;
        }
      }));
      receipt.targets = readings;
    }
    receipt.status = receipt.coverage && (receipt.coverage.status !== 'ok' ||
      receipt.targets.some(row => ['before', 'after'].some(side => Object.values(row[side]).some(request => request.status !== 'ok'))))
      ? 'partial' : 'read';
  } catch (error) {
    receipt.status = 'unavailable';
    receipt.code = error.code ?? error.name;
  }
  if(receipt.status!=='read' && fs.existsSync(output) &&
      JSON.parse(fs.readFileSync(output)).status==='read') {
    const hash=require('node:crypto').createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
    fs.writeFileSync(output.replace('.json','-partial-'+hash+'.json'),JSON.stringify(receipt),{flag:'wx',mode:0o600});
  } else save(receipt);
  console.log(JSON.stringify({ status: receipt.status, code: receipt.code, targets: receipt.targets.length, checkedAt }));
  if (receipt.status !== 'read') process.exitCode = 1;
}

module.exports={select,requestFor,shift};
if(require.main===module)main().catch(error => { console.error(error.code ?? error.name); process.exitCode = 1; });
