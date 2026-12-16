"""Retain manual review evidence on repeat checks. A matching task alone is not proof of a new version."""
from analyze import value, shift, section


def with_review(folder, report):
    """Use the exact review only on its day. Preserve fresh checks when underlying facts have changed."""
    day = report["day"]
    history = {}
    for date in (shift(day, -n) for n in range(29)):
        file = folder.parent/date/"followup-evidence.json"
        if not file.exists():
            continue
        data = value(file)
        if data["day"] != date:
            raise ValueError("review date mismatch")
        for pair in data["reports"]:
            if pair["before"]["id"] != pair["reviewed"]["id"] or pair["reviewed"]["day"] != date or pair["before"]["day"] != date:
                raise ValueError("mixed review reports")
            if pair["before"] == report:
                return pair["reviewed"]
            for entry in pair["reviewed"]["actions"]:
                key = tuple(entry.get(k) for k in ("id","kind","url","taskId","title"))
                history.setdefault(key, (date, entry))
    count = 0
    for item in report["actions"]:
        key = tuple(item.get(k) for k in ("id","kind","url","taskId","title"))
        if key not in history:
            continue
        date, entry = history[key]
        suffix = "【"+date+" 历史复核，当前版本须另验】"+entry["reason"]
        if entry["reason"] != item["reason"] and suffix not in item["next"] and len(item["next"]+suffix) <= 490:
            item["next"] += suffix
            count += 1
    if count:
        report["sections"].append(section("上次复核", f"有 {count} 项附上原任务的历史证据。新验收仍以本次实际页面及同版回执为准。"))
    return report
