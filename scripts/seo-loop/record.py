"""Prepare evidence from a scheduled stage for internal review. Never publishes."""
import argparse
import datetime as dt
from pathlib import Path
import re
from analyze import ROOT, action, dump, proper, report, value


def split_reports(day, stage, payload):
    if (not re.fullmatch("[a-z][a-z0-9-]{0,68}[a-z0-9]", stage) or "--" in stage
            or stage in {"weekly","weekly-batches","weekly-candidates","daily","astra"}
            or stage.startswith("weekly-part-")):
        raise ValueError("use a separate stage slug")
    def field(item, key, limit=480):
        raw = item[key]
        if not isinstance(raw, str) or not 1 <= len(raw.strip()) <= limit:
            raise ValueError("invalid length for " + key)
        if re.search(r"(?i)bearer\s+\S+|(?:sk|pk)-[a-z0-9_-]{12,}|-----BEGIN .*KEY", raw):
            raise ValueError("redact private values")
        return raw.strip()
    title, summary, window = (field(payload, k) for k in ["title","summary","window"])
    sections = [dict(title=field(s,"title"),body=field(s,"body",995)) for s in payload["sections"]]
    if len(sections) > 20:
        raise ValueError("split long sections into separate reports")
    actions = []
    for item in payload["actions"]:
        url = item.get("url")
        if url is not None and not proper(url):
            raise ValueError("only canonical Flatkey URLs")
        actions.append(action(*(field(item,k) for k in ["kind","title","reason","next"]),
                              url,field(item,"taskId",150) if item.get("taskId") else None,field(item,"key")))
    if len(set(x["id"] for x in actions)) != len(actions):
        raise ValueError("duplicate work item")
    total = max(1,(len(actions)+59)//60)
    for i in range(total):
        name = stage + (("-part-"+str(i+1)) if i else "")
        label = title + ((" · "+str(i+1)+"/"+str(total)) if total > 1 else "")
        yield name,report(day,"-"+name,label,summary,window,sections,actions[i*60:i*60+60])


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("stage")
    parser.add_argument("source",type=Path)
    args=parser.parse_args()
    day=dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat()
    out=ROOT/"data"/day
    out.mkdir(mode=0o700,parents=True,exist_ok=True)
    items=dict(split_reports(day,args.stage,value(args.source)))
    for name,data in items.items():
        dump(out/(name+".json"),data)
    print("rtk proxy node .local/seo-rank-loop/dashboard.cjs publish",*items)
