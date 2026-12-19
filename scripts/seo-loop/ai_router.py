"""Resolve the next AI step. No credentials, model invocation or release decisions."""
import re
from quality import RULES

CODEX = "Codex"
CLAUDE = "claude-opus-5"
NEON = "flatkey:gemini-4-neon"
PURPOSES = {"draft":"single-draft", "review":"independent-review", "revision":"single-revision",
            "localization":"single-localization", "analysis":"single-analysis", "copy":"single-copy"}
HASH = re.compile("[0-9a-f]{64}")
def digest(value):
    return isinstance(value,str) and HASH.fullmatch(value) is not None

def funded(order):
    grant = order.get("funding") or {}
    if not isinstance(grant,dict): return False
    ceiling,available=grant.get("boundedCostMicros"),grant.get("availableMicros")
    return (grant.get("purpose")==PURPOSES[order.get("stage","draft")] and isinstance(grant.get("approvalId"), str) and bool(grant["approvalId"].strip())
            and grant.get("sourceHash")==order.get("sourceHash") and grant.get("verified") is True
            and type(ceiling) is int and type(available) is int and 0<ceiling<=available
            and isinstance(order.get("taskId"),str) and bool(order["taskId"].strip()) and grant.get("taskId")==order["taskId"]
            and grant.get("model")==NEON.split(":")[1])

def route(order):
    """Reconcile every prior provider before applying today's order to a new attempt."""
    if order.get("factsReady") is not True or order.get("sanitized") is not True or not digest(order.get("sourceHash")):
        return "missing-data"
    stage=order.get("stage","draft")
    if stage not in PURPOSES or order.get("startAt",CODEX) not in (CODEX,CLAUDE):
        return "invalid-route"
    if stage=="review" and (not order.get("writingRun") or not digest(order.get("outputHash"))
                            or not digest(order.get("evidenceHash"))):
        return "missing-data"
    providers=RULES["writers"]
    assert providers==[CODEX,CLAUDE,NEON]
    runs={}
    if not isinstance(order.get("runs",[]),list):return "missing-receipt"
    for r in order.get("runs",[]):
        if not isinstance(r,dict) or not digest(r.get("sourceHash")): return "missing-receipt"
        if r.get("sourceHash")!=order["sourceHash"] or r.get("stage","draft")!=stage:
            continue
        if order.get("taskId") and r.get("taskId")!=order["taskId"]:
            return "missing-receipt"
        writer=r.get("writer")
        if writer not in providers: return "missing-receipt"
        if writer in runs: return "duplicate-attempt"
        runs[writer]=r
    accepted=[]
    for writer,r in runs.items():
        status=r.get("status")
        if status=="blocked": return "editorial-stop"
        if (r.get("active") is not False or r.get("reconciled") is not True or not digest(r.get("receiptHash"))
             or r.get("billingState") not in (None,"settled","reconciled","no-charge") or status in ("running","pending","unknown")):
            return "missing-receipt"
        if status=="success":
            if not digest(r.get("outputHash")) or r.get("verified") is not True:return "missing-receipt"
            if writer==CLAUDE and (not r.get("offlineCheck") or r.get("actualModel")!=CLAUDE):
                return "missing-receipt"
            usage=r.get("usage")
            if writer==NEON and (r.get("actualModel")!=NEON.split(":")[1] or not isinstance(usage,dict)
                                  or not all(type(usage.get(k)) is int and usage[k]>0 for k in ("prompt_tokens","completion_tokens"))
                                  or not r.get("run") or r.get("billingState") not in ("settled","reconciled","no-charge")
                                  or r.get("finish")!="stop" or r.get("via")!="flatkey-cli"):
                return "missing-receipt"
            if stage=="review" and (r.get("independentAI") is not True or not r.get("run")
               or r["run"]==order["writingRun"] or r.get("articleHash")!=order["outputHash"]
               or r.get("evidenceHash")!=order["evidenceHash"]):
                return "unreviewed"
            accepted.append(writer)
        elif status not in ("failed","unavailable","wrong-model","invalid-receipt","truncated"):
            return "missing-receipt"
    if len(accepted)>1: return "duplicate-attempt"
    if accepted: return "reuse:"+accepted[0]
    # An explicit Claude-first task and existing Claude work both continue
    # directly to the CLI. Never run a duplicate just to satisfy a new priority.
    start=1 if order.get("startAt")==CLAUDE or CLAUDE in runs else 0
    if NEON in runs: return "providers-exhausted"
    for writer in providers[start:]:
        if writer in runs: continue
        if writer==NEON and not funded(order):return "funding-required"
        return writer
    return "providers-exhausted"
