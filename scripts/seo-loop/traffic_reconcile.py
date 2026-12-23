"""Keep the daily dashboard and the GA4 overview under the same collector lock."""
import argparse, fcntl, json, os, shutil, subprocess, sys
from pathlib import Path
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

ROOT=Path(__file__).resolve().parents[2]
LOCAL=ROOT/'.local'
RUNTIME=LOCAL/'seo-local-collector-runtime'
BJ=ZoneInfo('Asia/Shanghai')
LA=ZoneInfo('America/Los_Angeles')

def operation_id(day,market,source):
    """Same key as platform-sync.cjs. No command is constructed for execution."""
    from quality import SHA,canonical
    scope=f'flatkey.ai/{market}/{source}'
    return SHA(canonical(['analytics',day,['analytics','--start',day,'--end',day,'--scopes',scope]]))

def checked_collection(folder,market,source,day,source_day):
    """Verify the collector's saved payload, acknowledgement and coverage independently."""
    from quality import SHA,canonical
    def read(name):
        file=folder/(name+'.json')
        if file.is_symlink() or file.stat().st_size>32_000_000:raise ValueError('unsafe_receipt')
        return file.read_bytes()
    def require(condition):
        if not condition:raise ValueError('unconfirmed_collection')
    raw=read('receipt-readback')
    saved=json.loads(raw)
    verification=json.loads(read('receipt-verification'))
    prepared=json.loads(read('receipt-prepared'))
    request=json.loads(read('receipt-request'))
    steps=json.loads(read('steps'))
    result=json.loads(read('analytics'))
    coverage=prepared['coverage']
    view=json.loads(read('production-coverage-readback'))
    kinds=['ga4-site','ga4-pages'] if source=='GA4' else ['gsc-site','gsc-pages','gsc-page-queries']
    expected={kind+':'+market for kind in kinds}
    scope=dict(site='flatkey.ai',country=market,source=source,status='checked')
    stamp=datetime.strptime(folder.name,'%Y%m%dT%H%M%S%fZ-analytics').replace(tzinfo=ZoneInfo('UTC'))
    require(stamp.astimezone(BJ).date().isoformat()==day and saved['startedAt']==stamp.isoformat(timespec='milliseconds').replace('+00:00','Z'))
    require(saved['id']==verification['id']=='local-seo-collection-'+folder.name and saved['stage']=='SERVER_COLLECTION' and
            saved['costMicros']==verification['paidRequests']==verification['notifications']==0 and
            verification['status']==saved['status'] in ('partial','completed') and
            verification['version']==saved['version']==request['expectedVersion']+1 and
            request['action']=='record_run' and verification['readbackSha256']==SHA(raw) and
            verification['canonicalRecordSha256']==SHA(canonical(saved)))
    require(request['record']==prepared['record']=={k:v for k,v in saved.items() if k not in ('recordedAt','updatedAt','version')})
    require(steps=={'analytics':0,'receipt':0} and all(type(x) is int for x in steps.values())
            and result['reportingDate']==day and result['scopes']==[scope])
    require(saved['inputVersion']=='local-collector-receipt-v2:'+SHA(canonical(dict(
        result=result,coverage=coverage,steps={'analytics':0},registrationProof=None))))
    require([w[source.lower()] for w in result['windows'] if w['site']=='flatkey.ai']==[dict(start=source_day,end=source_day)])
    require(coverage['perScope']==[dict(scope,start=source_day,end=source_day,days=1,
            requestedStart=source_day,requestedEnd=source_day)] and coverage['missing']==[])
    require(result['failures']==result['missing']==result['unavailable']==0 and
            saved['completedItems']==saved['checkedItems']==coverage['available']==coverage['expected']==
            result['imported']==result['expected']==len(expected))
    rows=[r for r in view['rows'] if r['date']==source_day and r['kind'] in expected]
    require(len(rows)==len(expected) and {r['kind'] for r in rows}==expected)
    require(all(stamp<=datetime.fromisoformat(r['observedAt'])<=datetime.fromisoformat(view['fetchedAt'])
                <=datetime.fromisoformat(saved['recordedAt']) for r in rows))
    return dict(run=folder.name,receipt=SHA(raw),status=saved['status'],rows=len(rows),
                completeRows=sum(r['complete'] is True for r in rows),observedAt={r['kind']:r['observedAt'] for r in rows})

def lock_history(loop,day):
    """Only an immutable, original-day history establishes a prior lock rejection."""
    from quality import SHA
    folder=loop/'data'/day
    history=[]
    if folder.is_symlink():return history
    for file in folder.glob('platform-history-*.json'):
        if file.is_symlink():continue
        try:
            r=json.loads(file.read_bytes())
            if (r['day']==day and r['write'] is True and r['sendAllowed'] is False and r['releaseAllowed'] is False
                and isinstance(r.get('steps'),dict)
                and SHA(canonical_for_history(r))[:16]==file.stem.split('-')[-1]):
                history.append(r)
        except (OSError,ValueError,TypeError,KeyError):continue
    return history

def reconcile_operations(loop,day,markets):
    """Keep unresolved operations visible across days, never clear or retry here."""
    from quality import SHA
    path=loop/'quality/collector-operations.json'
    if not path.is_file() or path.is_symlink():return []
    ledger=json.loads(path.read_bytes())
    unresolved=[]
    histories={}
    for key,item in ledger.items():
        if not isinstance(item,dict) or item.get('kind')!='analytics' or item.get('state') not in ('locked','pending','unknown'):continue
        source_day,dispatch=item.get('key'),item.get('day')
        invalid=dict(operation=SHA(key),date='unknown',market='unknown',source='unknown',
                     ledger=item['state'],retryAllowed=False,disposition='invalid-operation')
        try:
            if date.fromisoformat(dispatch).isoformat()!=dispatch or date.fromisoformat(source_day).isoformat()!=source_day:
                raise ValueError('invalid_source_day')
        except (TypeError,ValueError):
            unresolved.append(invalid)
            continue
        if dispatch>day:continue
        matches=[(m,s) for m in markets for s in ('GA4','GSC') if operation_id(source_day,m,s)==key]
        if len(matches)!=1:
            unresolved.append(invalid)
            continue
        market,source=matches[0]
        step=f'analytics-{source_day}-{market}-{source}'
        if dispatch not in histories:histories[dispatch]=lock_history(loop,dispatch)
        history=histories[dispatch]
        locked=any(isinstance(record,dict) and record.get('issue')=='existing_lock'
                   for record in (h['steps'].get(step) for h in history))
        result=dict(operation=key,date=source_day,dispatchDay=dispatch,market=market,source=source,ledger=item['state'],
                    priorLockRejection=locked,retryAllowed=False,disposition='unconfirmed')
        candidates=[]
        # UTC folder dates overlap two Beijing calendar dates.
        for offset in (-1,0):
            prefix=(date.fromisoformat(dispatch)+timedelta(days=offset)).strftime('%Y%m%d')
            for run in loop.parent.glob('seo-local-collector-runs/'+prefix+'T*Z-analytics'):
                if run.is_symlink():continue
                try:
                    candidates.append(checked_collection(run,market,source,dispatch,source_day))
                except (ValueError,KeyError,TypeError,OSError,AttributeError,IndexError):continue
        if len(candidates)==1:
            result.update(disposition='readback-found',evidence=candidates[0])
        elif candidates:result.update(disposition='ambiguous')
        elif locked and item['state']=='locked':result.update(disposition='lock-rejected-no-receipt')
        unresolved.append(result)
    return unresolved

def canonical_for_history(value):
    # The platform history filename hashes JSON.stringify, preserving insertion order.
    return json.dumps(value,ensure_ascii=False,separators=(',',':'))

def source_cutoff(now):
    # Match the platform's original 11:00 Beijing snapshot across LA midnight.
    anchor=now.astimezone(BJ).replace(hour=11,minute=0,second=0,microsecond=0)
    return anchor.astimezone(LA).date()-timedelta(days=1)

def run(days,periods,window_end=None,rolling=False,dashboard=None,manual=False):
    os.umask(0o077)
    now=datetime.now(BJ)
    if now.hour<11: return 4
    cutoff=source_cutoff(now)
    earliest=now.astimezone(LA).date()-timedelta(days=2)
    if window_end and not earliest<=window_end<=cutoff: raise ValueError("invalid reference date")
    cutoff=window_end or cutoff
    if any(d>cutoff or d<cutoff-timedelta(days=27) for d in days):raise ValueError("invalid source day")
    stamp=now.strftime('%Y%m%dT%H%M%S%f')
    output=LOCAL/'seo-rank-loop/data'/now.date().isoformat()/'traffic-reconcile'/stamp
    if dashboard:
        output=LOCAL/'seo-rank-loop/data'/now.date().isoformat()/('dashboard-manual' if manual else 'dashboard-daily')/stamp
    output.mkdir(parents=True,mode=0o700)
    with (LOCAL/'seo-local-collector-runs/collector.lock').open('a') as lock:
        try: fcntl.flock(lock, fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError: print('collector_active');return 75
        settings=dict(line.split('=',1) for line in (LOCAL/'seo-analytics-sync.env').read_text().splitlines() if '=' in line and not line.lstrip().startswith('#'))
        env={k:v for k,v in os.environ.items() if not k.startswith(('SEO_','GITHUB_'))}
        env.update(SEO_IMPORT_TOKEN=settings['SEO_PREVIEW_UPSTREAM_TOKEN'].strip().strip('"').strip("'"),
          SEO_GOOGLE_SERVICE_ACCOUNT_JSON=(LOCAL/'google/flatkey-seo-reader.json').read_text())
        if dashboard:
            cmd=[shutil.which('node'),'--require',str(RUNTIME/'local-read-retry.cjs'),str(ROOT/'scripts/seo-loop/dashboard-daily.cjs'),cutoff.isoformat(),str(output),dashboard]
            result=subprocess.run(cmd,env=env,cwd=RUNTIME)
            print(output/'progress.json',flush=True)
            return result.returncode
        command=[shutil.which('node'),'--require',str(RUNTIME/'local-read-retry.cjs'),str(RUNTIME/'scripts/server-seo-traffic-summary.cjs'),'--import']
        jobs={d.isoformat():['--date='+d.isoformat()] for d in sorted(set(days))}
        if periods: jobs['periods']=['--periods-only','--date='+cutoff.isoformat()]
        if rolling:jobs['rolling']=[]
        steps={}
        for name,args in jobs.items():
            with (output/(name+'.log')).open('x') as log:
                cmd=command+args+['--out='+str(output/name)]
                if name=='rolling':
                    cmd=command[:3]+[str(RUNTIME/'scripts/server-seo-rolling-traffic.cjs'),'--recheck','--out='+str(output/'rolling.json')]
                steps[name]=subprocess.run(cmd,env=env,cwd=RUNTIME,stdout=log,stderr=subprocess.STDOUT).returncode
            print(name,steps[name],flush=True)
            (output/'steps.json').write_text(json.dumps(steps))
        return int(any(steps.values()))
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('day',nargs='*',type=date.fromisoformat)
    ap.add_argument('--periods',action='store_true')
    ap.add_argument('--window-end',type=date.fromisoformat)
    ap.add_argument('--rolling',action='store_true')
    ap.add_argument('--dashboard',choices=['sync','verify'])
    ap.add_argument('--manual',action='store_true')
    a=ap.parse_args()
    sys.exit(run(a.day,a.periods,a.window_end,a.rolling,a.dashboard,a.manual))
