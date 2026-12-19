"""Write a minimal local index when the existing editorial check reads a real draft."""
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from quality import LOOP, SHA, canonical

def index_draft(order, result, directory=LOOP/"keyword-library"/"drafts"):
    issues = {v["code"] for v in result["violations"]}
    if result["releaseAllowed"] is not False or issues - {"unreviewed"}:
        return None
    review = order.get("review") or {}
    # An entry is a read-only pointer to a draft, never a CMS or release receipt.
    state = "held" if result["state"] == "held" else "revise" if review else "pending"
    original = order["taskId"]
    version = "sha256:" + result["outputHash"]
    body = dict(taskId=original, query=order["query"]["raw"], queryLanguage=order["query"]["language"],
                country=order["query"]["country"], language=order["locale"], url=order["url"],
                version=version, evidenceHash=result["evidenceHash"], need=order["intent"],
                reviewDigest=SHA(canonical(review)) if review else None, state=state, releaseAllowed=False)
    directory=Path(directory)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    path=directory/(SHA(canonical(body))+".json")
    if not path.exists():
        tmp=path.with_suffix("."+str(os.getpid())+".tmp")
        try:
            with tmp.open("x",encoding="utf-8") as f:
                os.chmod(tmp,0o600)
                f.write(canonical(dict(body, observedAt=datetime.now(timezone.utc).isoformat())))
                f.flush()
                os.fsync(f.fileno())
            try: os.link(tmp,path)
            except FileExistsError: pass
        finally:
            tmp.unlink(missing_ok=True)
    saved=json.loads(path.read_text(encoding="utf-8"))
    if not saved.pop("observedAt",None) or saved != body:
        raise ValueError("draft index readback failed")
    return path
