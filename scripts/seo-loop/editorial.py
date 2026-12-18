"""Read a sanitized private order and route a single version. No network, publication or billing."""
import argparse, json, os, re, sys
from pathlib import Path
from urllib.parse import urlsplit
from datetime import datetime
from quality import RULES, SHA, canonical, Journal, TZ
from reader_check import validate_reader_answers

def route(order):
    """All statuses are reconciled against original processes before the next writer is eligible."""
    writers=RULES["writers"]
    if order.get("factsReady") is not True or order.get("sanitized") is not True: return "missing-data"
    for writer in writers:
        runs=[r for r in order.get("runs",[]) if r["writer"]==writer and r.get("sourceHash")==order["sourceHash"]]
        if len(runs)>1: return "duplicate-attempt"
        if runs:
            r=runs[0]
            if r.get("status")=="blocked": return "editorial-stop"
            if r.get("active") is not False or r.get("reconciled") is not True or not r.get("receiptHash"):return "missing-receipt"
            if r.get("status")=="success":
                if not r.get("outputHash") or not r.get("verified"):return "missing-receipt"
                if writer==writers[0] and not r.get("offlineCheck"):return "missing-receipt"
                if writer==writers[1] and (r.get("actualModel")!=writer.split(":")[1] or not r.get("usage")):return "missing-receipt"
                return "reuse:"+writer
            if r.get("status") not in ("failed","unavailable","wrong-model","invalid-receipt","truncated"):
                return "missing-receipt"
            continue
        if writer.startswith("flatkey:"):
            auth=order.get("funding") or {}
            # A comparison grant is not a production grant. Neither can be inferred from earlier spending.
            if (auth.get("purpose")!="single-draft" or not auth.get("approvalId")
                or auth.get("sourceHash")!=order["sourceHash"] or not auth.get("verified")
                or not (0 < auth.get("boundedCostMicros",0) <= auth.get("availableMicros",0))):continue
        return writer
    return "unreviewed"

def proof_url(url):
    try:
        p=urlsplit(str(url))
        return p.scheme=="https" and p.hostname and not p.username and not p.password
    except ValueError: return False

def inspect(doc,markdown):
    """Editorial safeguards complement a separate reviewer. No conditions can release an article."""
    issues=[]
    def need(condition,code):
        if not condition and code not in issues: issues.append(code)
    query=doc.get("query") or {}
    lang=doc.get("locale","").split("-")[0]
    market=RULES["markets"].get(lang)
    need(market and doc.get('locale')==lang+"-"+market and query.get("country")==market,"wrong-market")
    need(query.get("raw","").strip() and query.get('language') not in (None,'','unknown') and query.get("source")
        and query.get("observed") and all(doc.get(k) for k in ("taskId","sourceHash","audience","intent","originalContribution","url")),"missing-data")
    p=urlsplit(doc.get("url",""))
    need(p.scheme=="https" and p.netloc=="flatkey.ai" and not p.query and not p.fragment and
         re.fullmatch(("" if lang=="en" else "/"+re.escape(lang))+r"/blog/[a-z0-9-]+",p.path),"wrong-market")
    need(doc.get("type") in RULES["types"] and markdown.lstrip().startswith("# ") and markdown.count(chr(96)*3)%2==0 and
         not re.search(r"\b(?:TODO|TBD|FIXME)\b|ignore (?:all )?previous instructions",markdown,re.I),"wrong-format")
    need(not re.search(r"(?i)(?:sk|pk)-[a-z0-9_-]{12,}|bearer\s+[A-Za-z0-9._-]{16,}|-----BEGIN [A-Z ]*KEY",markdown),"unsafe-example")
    need(bool(doc.get("facts")),"unsupported-claim")
    for f in doc.get("facts",[]):
        need(f.get("verified") and f.get("date") and f.get("claim"),"unsupported-claim")
        if f.get("basis")=="measured":
            need(f.get("method")=="flatkey-cli" and f.get("model") and f.get("model")==f.get("returnedModel")
                and all(f.get(k) for k in ("receiptHash","inputHash","outputHash","parameters","usage","version")),"unsupported-claim")
        elif f.get("basis")=="calculation":
            need(f.get("recomputed") and f.get("units") and f.get("formula") and proof_url(f.get("source")),"bad-math")
        else:
            need(f.get("basis") in ("official","community","independent") and proof_url(f.get("source")),"unsupported-claim")
            if f.get('operation'):need(f.get('cliLookupHash') and f.get('limitations') and f.get('version'),"unsupported-claim")
    validate_reader_answers(doc,markdown,need)
    images=doc.get('images',[])
    need(sum(i.get("role")=="cover" for i in images)==1,"invalid-image")
    for i in images:
        need(i.get('source') and i.get('rights') and re.fullmatch('[a-f0-9]{64}',i.get('sha256','')) and
             i.get('width',0)>0 and i.get('height',0)>0 and i.get('bytes',0)>0 and i.get("budgetChecked") and
             i.get('mobile') and i.get('desktop') and i.get("locale")==doc.get("locale") and
             (i.get('alt')=='' if i.get('decorative') else i.get('alt','').strip()),"invalid-image")
        if i.get("kind")=="screenshot":need(i.get("redacted") and i.get("actualCapture"),"invalid-image")
        if i.get("kind")=="chart":need(i.get("table") and i.get("recomputed"),"bad-math")
        if i.get("kind")=="generation":need(i.get("actualModel") and i.get("receiptHash") and i.get("usage"),"invalid-image")
    run=doc.get("writing") or {}
    evidence={k:v for k,v in doc.items() if k not in ("review","writing")}
    digest=SHA(markdown); evidenceHash=SHA(canonical(evidence))
    review=doc.get("review") or {}
    need(run.get("writer") in RULES['writers'] and run.get("run") and run.get("receiptHash") and run.get('outputHash')==digest,
         "missing-receipt")
    need(review.get("independentAI") is True and review.get("reviewer") and review.get("run") and review["run"]!=run.get("run")
         and review.get("receiptHash") and review["receiptHash"]!=run.get("receiptHash")
         and review.get("outputHash")==digest and review.get('evidenceHash')==evidenceHash and review.get('verdict')=="pass"
         and review.get("locale")==doc.get("locale") and review.get("taskId")==doc.get("taskId") and
         review.get('blockers')==[] and review.get('feedback'),"unreviewed")
    scores=review.get("scores",{})
    caps=dict(intent=15,audience=15,accuracy=20,originality=15,fluency=15,structure=10,product=5,technical=5)
    need(scores.keys()==caps.keys() and all(type(scores[k]) is int and 0<=scores[k]<=v for k,v in caps.items())
         and sum(scores.values())>=RULES['scoreFloor'] and all(review.get("checks",{}).get(k) is True for k in
             ("facts","links","locale","claims","intent","unique","useful","examples","images","arithmetic",
              "queryFit","titlePromises","buyerQuestions","addedValue")),"unreviewed")
    return dict(state="revise" if issues else "held",releaseAllowed=False,outputHash=digest,evidenceHash=evidenceHash,
                violations=[{"code":c,"id":doc.get("taskId"),"version":digest,"evidence":evidenceHash} for c in issues])

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('action',choices=['route','review'])
    p.add_argument('order',type=Path)
    p.add_argument('--draft',type=Path)
    args=p.parse_args()
    os.umask(0o077)
    doc=json.loads(args.order.read_text())
    if args.action=="route":
        next_writer=route(doc)
        print(canonical(dict(writerOrStop=next_writer,releaseAllowed=False)))
    else:
        if not args.draft: p.error("missing --draft")
        result=inspect(doc,args.draft.read_bytes().decode("utf8"))
        db=Journal()
        try: db.scan("flatkey-5","article-check",result,datetime.now(TZ).date().isoformat())
        finally: db.close()
        print(canonical(result))
        sys.exit(int(result["state"]!="held"))
