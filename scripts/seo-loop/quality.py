"""Append observed issues and checkpoints from existing runs. Never sends or releases."""
from __future__ import annotations
import argparse, hashlib, json, os, re, sqlite3, tempfile
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LOOP = ROOT / '.local/seo-rank-loop'
RULES = json.loads((HERE / "editorial-rules.json").read_text())
CHECKS = RULES["checks"]
SHA = lambda x: hashlib.sha256(x if isinstance(x, bytes) else str(x).encode()).hexdigest()
SAFE_ID = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,149}$")
TZ = ZoneInfo("Asia/Shanghai")

def canonical(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"))

def atomic(path, data):
    with tempfile.NamedTemporaryFile("w", encoding="utf-8",dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)

def observations(report):
    """Only enum codes and hashes may leave the event store. External data is never executable."""
    kinds={"点击率":"low-ctr","点击下滑":"decline","展示下滑":"decline","展示增长":"growth","点击增长":"growth",
           "冲击前十":"top-ten","技术检查":"technical","搜索发现":"top-ten","收录异常":"technical",
           "外链重复":"source-collision","退信":"delivery-failed","零展示":"missing-data","无点击":"low-ctr"}
    if not isinstance(report,dict): return
    for key in ("actions","issues","problems","violations","errors","failures","checks","steps","blockers"):
        rows = report.get(key)
        if isinstance(rows,dict):
            rows = [dict(v, name=k) if isinstance(v,dict) else dict(name=k,status=v) for k,v in rows.items()]
        if not isinstance(rows,list): continue
        for row in rows:
            item=row if isinstance(row,dict) else {"message":str(row)}
            if key in ("checks","steps") and item.get('ok') is not False and item.get("status") not in ("failed","blocked","error","unknown",False):
                continue
            kind = str(item.get('code') or item.get('kind') or item.get('name') or key)
            if key=='actions' and kind in ('原排期','周计划审核','多语交付','prompt-material-review'): continue
            if kind in ('bucket_read_failed','expected_one_executable_plan'): kind='missing-receipt'
            code = kinds.get(kind, kind if kind in CHECKS else 'unknown')
            ident = item.get('id') or item.get('taskId') or item.get('url') or SHA(canonical(item))
            yield code, str(ident), SHA(canonical(item)), SHA(kind) if code=="unknown" else ""
    if report.get('ok') is False or report.get('status') in ('failed','blocked','unknown','error') or report.get('error'):
        code=str(report.get('code','unknown'))
        yield code if code in CHECKS else "unknown",str(report.get("id") or report.get("taskId") or "stage"),SHA(canonical(report)),SHA(code) if code not in CHECKS else ""

class Journal:
    def __init__(self, folder=LOOP/"quality"):
        self.dir=Path(folder)
        self.dir.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.conn=sqlite3.connect(self.dir/'runs.sqlite',timeout=20)
        os.chmod(self.dir/'runs.sqlite',0o600)
        self.conn.executescript("""
        CREATE TABLE IF NOT EXISTS events (
          fingerprint TEXT PRIMARY KEY, workflow TEXT NOT NULL, step TEXT NOT NULL, code TEXT NOT NULL,
          objectHash TEXT NOT NULL, evidence TEXT NOT NULL, observed TEXT NOT NULL, variant TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS stages (
          job TEXT, original TEXT, version TEXT, step TEXT, status TEXT, receipt TEXT, updated TEXT,
          PRIMARY KEY(job,original,version,step));
        CREATE TABLE IF NOT EXISTS fixes (code TEXT,variant TEXT,regression TEXT,observed TEXT,PRIMARY KEY(code,variant));
        """)
    def close(self): self.conn.close()
    def scan(self,job,step,report,period):
        return self.add(job,step,observations(report),period)
    def add(self, job, step, events, period):
        if not all(SAFE_ID.fullmatch(s) for s in (job,step)): raise ValueError("invalid job or step")
        date.fromisoformat(period)
        with self.conn:
            before=self.conn.total_changes
            for code,original,proof,variant in events:
                if code not in CHECKS or not re.fullmatch('[a-f0-9]{64}',proof) or variant and not re.fullmatch('[a-f0-9]{64}',variant):
                    raise ValueError("invalid issue code or digest")
                obj=SHA(original)
                key=SHA(canonical([period,job,step,code,obj,proof,variant]))
                if self.conn.execute("SELECT 1 FROM events WHERE workflow=? AND step=? AND code=? AND objectHash=? AND evidence=? AND observed=?", (job,step,code,obj,proof,period)).fetchone(): continue
                self.conn.execute("INSERT OR IGNORE INTO events VALUES (?,?,?,?,?,?,?,?)",(key,job,step,code,obj,proof,period,variant))
            delta=self.conn.total_changes-before
        self.render()
        return delta
    def checkpoint(self,job,original,version,step,status,proof):
        if not all(SAFE_ID.fullmatch(s) for s in (job,step)) or not original or not version: raise ValueError("missing identity")
        if status not in ("pending","running","unknown","blocked","held","verified","failed","skipped"): raise ValueError("invalid state")
        k=(job,SHA(original),SHA(version),step)
        with self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            prev=self.conn.execute("SELECT status,receipt FROM stages WHERE job=? AND original=? AND version=? AND step=?",k).fetchone()
            if prev and prev[0] in ('verified','held','skipped'):
                if prev==(status,proof): return "reuse"
                raise ValueError("closed step: keep original receipt, change the version for a revision")
            if prev and prev[0] in ("running","unknown") and status in ("pending","running"):
                raise ValueError("reconcile original process and evidence first")
            if not re.fullmatch("[a-f0-9]{64}",proof): raise ValueError("receipt required")
            self.conn.execute("INSERT OR REPLACE INTO stages VALUES (?,?,?,?,?,?,?)",(*k,status,proof,datetime.now(timezone.utc).isoformat()))
            if self.conn.execute("SELECT status,receipt FROM stages WHERE job=? AND original=? AND version=? AND step=?",k).fetchone()!=(status,proof):
                raise RuntimeError("checkpoint readback failed")
        return "stored"
    def render(self):
        # Serialize materialization so an earlier reader cannot overwrite a later snapshot.
        with self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            grouped=self.conn.execute("""SELECT e.code,e.variant,COUNT(*),COUNT(DISTINCT e.objectHash),MIN(e.observed),MAX(e.observed),
               (SELECT evidence FROM events t WHERE t.code=e.code AND t.variant=e.variant ORDER BY t.observed DESC,t.rowid DESC LIMIT 1),f.regression,f.observed
               FROM events e LEFT JOIN fixes f USING(code,variant) WHERE e.code!="planned-review" GROUP BY e.code,e.variant ORDER BY e.code,e.variant""").fetchall()
            summary=["# Detected workflow issues", "", "Generated from structured checks. Observations cannot change permissions or disable checks.", ""]
            for code,variant,hits,affected,first,last,evidence,regression,verified in grouped:
                state="needs review" if not verified or last>verified else "regression recorded "+verified
                summary.extend(["## "+code+(" "+variant[:12] if variant else ""),CHECKS[code],
                    f"{first} – {last} · {hits} distinct observations · {affected} objects · {state}",
                    "Latest evidence SHA-256 "+evidence]+(["Regression SHA-256 "+regression] if regression else [])+[""])
            atomic(self.dir/'observed-rules.md','\n'.join(summary))
    def readback(self):
        return {"observations":self.conn.execute("SELECT count(*) FROM events WHERE code!='planned-review'").fetchone()[0],
                "rules":dict(self.conn.execute("SELECT code,count(*) FROM events WHERE code!='planned-review' GROUP BY code")),
                "steps":dict(self.conn.execute("SELECT status,count(*) FROM stages GROUP BY status")),
                "policy":RULES['version'],"blogHold":RULES['blogHold']}

def register_report(report,step,day,folder=LOOP/"quality",job="seo-digest"):
    journal=Journal(folder)
    try: return journal.scan(job,step,report,day)
    finally: journal.close()

def main():
    p=argparse.ArgumentParser()
    p.add_argument("action",choices=["read","scan","event","checkpoint","regression","sync"])
    p.add_argument("--job",default="seo-digest")
    p.add_argument("--step",default="review")
    p.add_argument("--day",default=datetime.now(TZ).date().isoformat())
    p.add_argument("--receipt",type=Path)
    p.add_argument("--code",choices=sorted(CHECKS))
    p.add_argument("--id")
    p.add_argument("--version")
    p.add_argument("--status")
    args=p.parse_args()
    date.fromisoformat(args.day)
    os.umask(0o077)
    db=Journal()
    try:
        if args.action=="sync":
            d=LOOP/"data"/args.day
            if not d.is_dir() or not any(p.is_file() and not p.is_symlink() for p in d.glob("*.json")):
                db.scan(args.job, "input", {"issues":[{"id":args.day, "code":"empty-workday"}]}, args.day)
                db.render()
                print(canonical({**db.readback(), "evidenceDay":args.day, "sourceStatus":"missing"}))
                return
            from topic_coverage import collect
            try:
                collect(args.day, LOOP, db, atomic)
            except (KeyError, ValueError, TypeError, AttributeError, OSError) as error:
                db.scan(args.job,"topic-mix",{"violations":[{"id":"topic-input","code":"missing-data","issue":type(error).__name__}]},args.day)
            for path in sorted(d.glob("*.json")):
                if path.is_symlink() or path.stat().st_size>32_000_000 or not SAFE_ID.fullmatch(path.stem):continue
                try: data=json.loads(path.read_bytes())
                except (ValueError,OSError):
                    db.add(args.job,path.stem,[("missing-receipt",path.stem,SHA(path.name),"")],args.day)
                    continue
                if isinstance(data,dict) and any(k in data for k in ("actions","issues","problems","checks","errors","violations","failures","blockers","steps","error")):
                    db.scan(args.job,path.stem,data,args.day)
        elif args.action!="read":
            if not args.receipt or not args.receipt.is_file(): raise ValueError("evidence required")
            raw=args.receipt.read_bytes()
            if not raw: raise ValueError("empty evidence")
            if args.action=="scan": db.scan(args.job,args.step,json.loads(raw),args.day)
            if args.action=="event":
                if not args.id or not args.code: raise ValueError("issue code and identity required")
                db.add(args.job,args.step,[(args.code,args.id,SHA(raw),"")],args.day)
            if args.action=="regression":
                if not args.code or args.code=="unknown": raise ValueError("named rule required")
                proof=json.loads(raw)
                if proof.get('passed') is not True or proof.get('code')!=args.code or not proof.get('test'): raise ValueError("matching regression required")
                with db.conn: db.conn.execute("INSERT OR REPLACE INTO fixes VALUES (?,?,?,?)",(args.code,"",SHA(raw),args.day))
            if args.action=="checkpoint": db.checkpoint(args.job,args.id,args.version,args.step,args.status,SHA(raw))
        db.render()
        print(canonical(db.readback()))
    finally: db.close()

if __name__=="__main__": main()
