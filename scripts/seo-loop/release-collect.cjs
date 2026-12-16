// Read-only, finalized GSC Web evidence for pending post-publication checks.
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
const dayDirectory = path.join(__dirname,'data',today);
const loopDirectory = path.resolve(dayDirectory, '../..');
const localDirectory = path.dirname(loopDirectory);
const runtime = path.join(localDirectory, 'seo-local-collector-runtime');
const property = 'sc-domain:flatkey.ai';
const endpoint = 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(property) + '/searchAnalytics/query';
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

async function query(token, request) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(endpoint, { method: 'POST', redirect: 'error',
        signal: AbortSignal.timeout(20000), headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(request) });
      if (!response.ok) {
        await response.body?.cancel();
        if (attempt < 2 && [429, 500, 502, 503, 504].includes(response.status)) {
          await sleep(800 * 2 ** attempt);
          continue;
        }
        return { request, status: 'http-error', code: response.status };
      }
      const result = await response.json();
      return { request, status: 'ok', result };
    } catch (error) {
      const code = error.cause?.code ?? error.name;
      if (attempt === 2) return { request, status: 'transport-error', code };
      await sleep(800 * 2 ** attempt);
    }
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
  const receipt = { schemaVersion: 1, property, source: 'Google Search Console Search Analytics',
    day: gapReport.day, checkedAt, timeZone: 'America/Los_Angeles', cutoff: gapReport.cutoff, status: 'started', targets: [] };
  try {
    if (targets.length) {
      process.env.SEO_GOOGLE_SERVICE_ACCOUNT_JSON = fs.readFileSync(path.join(localDirectory, 'google/flatkey-seo-reader.json'), 'utf8');
      require(path.join(runtime, 'scripts/server-seo-report-scalars.cjs')).bootstrap();
      const { getGoogleReadAccessToken } = require(path.join(runtime, 'src/lib/google-read-auth.ts'));
      const token = await getGoogleReadAccessToken('https://www.googleapis.com/auth/webmasters.readonly');
      const startDate = targets.map(target => target.start).sort()[0];
      const endDate = targets.map(target => target.end).sort().at(-1);
      receipt.coverage = await query(token, { startDate, endDate, dimensions: ['date'], rowLimit: 1000,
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
            read[name] = { daily: await query(token, requestFor(target, from, to, true)),
              aggregate: await query(token, requestFor(target, from, to, false)) };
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
  save(receipt);
  console.log(JSON.stringify({ status: receipt.status, code: receipt.code, targets: receipt.targets.length, checkedAt }));
  if (receipt.status !== 'read') process.exitCode = 1;
}

module.exports={select,requestFor,shift};
if(require.main===module)main().catch(error => { console.error(error.code ?? error.name); process.exitCode = 1; });
