"""Convert browser-exported Google Search Console chart CSVs into validated site-day observations.

The browser export is the source of truth here. This script does not call a Google
or SEO API. It retains the raw archive hash, selected property, date filter and
finalization boundary beside the normalized observations.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path
from zipfile import ZipFile

PROPERTIES = {
    "flatkey.ai": "sc-domain:flatkey.ai",
    "rackrate.org": "https://rackrate.org/",
    "modelfit.cc": "https://modelfit.cc/",
    "rougecue.org": "sc-domain:rougecue.org",
    "mochichatbot.com": "sc-domain:mochichatbot.com",
    "jev-llm.com": "sc-domain:jev-llm.com",
}


def read_csv(z: ZipFile, names: tuple[str, ...]) -> list[list[str]]:
    name = next((n for n in names if n in z.namelist()), None)
    if not name:
        raise ValueError(f"missing CSV {names}")
    return list(csv.reader(z.read(name).decode("utf-8-sig").splitlines()))


def report(path: Path, domain: str, finalized_through: date) -> tuple[list[dict], dict]:
    if domain not in PROPERTIES:
        raise ValueError(f"unknown domain {domain}")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    with ZipFile(path) as archive:
        chart = read_csv(archive, ("图表.csv", "Chart.csv"))
        filters = dict(read_csv(archive, ("过滤器.csv", "Filters.csv"))[1:])
    if chart[:1] != [["日期", "点击次数", "展示", "点击率", "排名"]] and chart[:1] != [["Date", "Clicks", "Impressions", "CTR", "Position"]]:
        raise ValueError(f"unexpected chart header in {path}")
    if filters.get("搜索类型", filters.get("Search type")) not in ("网页（基于文本）", "Web"):
        raise ValueError(f"non-Web search type in {path}")
    dates = [date.fromisoformat(row[0]) for row in chart[1:] if row and row[0]]
    period = filters.get("日期", filters.get("Date", "")).strip()
    if not dates or len(dates) != len(set(dates)) or not period:
        raise ValueError(f"empty or duplicate dates in {path}")
    if set(filters) - {"搜索类型", "日期", "Search type", "Date"}:
        raise ValueError(f"filtered reports cannot be used for site totals: {path}")
    bounds = re.findall(r"(\d{4})[年-](\d{1,2})[月-](\d{1,2})日?", period)
    if bounds and [date(*map(int, part)) for part in bounds] != [min(dates),max(dates)]:
        raise ValueError(f"date filter does not match chart in {path}")
    observed = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    rows = []
    for raw in chart[1:]:
        if len(raw) != 5 or not raw[0] or int(raw[1]) < 0 or int(raw[2]) < 0:
            raise ValueError(f"invalid site metrics in {path}")
        if raw[4] and (not math.isfinite(float(raw[4])) or float(raw[4]) < 0):
            raise ValueError(f"invalid position in {path}")
        day = date.fromisoformat(raw[0])
        rows.append({
            "kind": "gsc-site", "date": day.isoformat(), "observedAt": observed,
            "source": "browser-export", "complete": day <= finalized_through,
            "property": PROPERTIES[domain], "clicks": int(raw[1]),
            "impressions": int(raw[2]),
            "position": float(raw[4]) if raw[4] else None,
        })
    return rows, {"domain": domain, "archive": str(path), "archiveSha256": digest,
                  "property": PROPERTIES[domain], "start": min(dates).isoformat(),
                  "end": max(dates).isoformat(), "finalizedThrough": finalized_through.isoformat(),
                  "observedAt": observed}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--finalized-through", required=True, type=date.fromisoformat)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--archive", action="append", nargs=2, metavar=("DOMAIN", "ZIP"), required=True)
    args = parser.parse_args()
    observations, archives = [], []
    for domain, archive in args.archive:
        rows, meta = report(Path(archive), domain, args.finalized_through)
        observations.extend(rows)
        archives.append(meta)
    observations.sort(key=lambda row: (row["property"], row["date"]))
    if len({(row["property"], row["date"]) for row in observations}) != len(observations):
        raise ValueError("duplicate site-day observation")
    payload = {"schema": "browser-gsc-cluster-v1", "source": "Google Search Console browser UI export",
               "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
               "finalizedThrough": args.finalized_through.isoformat(), "archives": archives,
               "observations": observations}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with open(os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as output:
        json.dump(payload, output, ensure_ascii=False, indent=2)
        output.write("\n")
    print(json.dumps({"sites": len(archives), "observations": len(observations), "output": str(args.output)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
