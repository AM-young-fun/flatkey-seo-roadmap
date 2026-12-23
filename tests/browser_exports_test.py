"""Offline tests for Search Console CSV ZIPs and GA4 browser downloads."""
import csv
import json
import sys
import unittest
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts/seo-loop"))
import ga4_browser_paths as ga
import gsc_browser_daily as gsc

DAY = "2026-01-05"
AT = "2026-01-10T09:32:00.000Z"
URL = "https://flatkey.ai/blog/exact"
WORD = "café + tokens"
PROP = "sc-domain:flatkey.ai"


def table(rows):
    text = StringIO(newline="")
    csv.writer(text).writerows(rows)
    return text.getvalue().encode("utf-8-sig")


def search(page=None, query=None, size=1, bad_column=False, wrong_filter=False, other_file=False):
    data = BytesIO()
    params = dict(resource_id=PROP, country="usa", time_granularity="DAY", start_date="20260105",
                  end_date="20260105", breakdown="query" if page else "page")
    filters = [["过滤器", "值"], ["搜索类型", "网页"], ["日期", "2026年1月5日-2026年1月5日"],
               ["国家/地区", "日本" if wrong_filter else "美国"]]
    if page:
        params["page"] = "!" + page
        filters.append(["网页", page])
    if query:
        params["query"] = "!" + query
        filters.append(["查询", query])
    obs = dict(day=DAY, market="US", observed_at=AT, visible_rows=size, prop=PROP, page=page, query=query,
               source_url="https://search.google.com/search-console/performance/search-analytics?"+urlencode(params))
    with ZipFile(data, "w") as zipped:
        zipped.writestr("过滤器.csv", table(filters))
        for sheet, label in [("图表", DAY), ("国家_地区", "美国"), ("网页", page or URL), ("查询数", query or WORD)]:
            headings = [gsc.HEADERS[sheet], "点击次数", "展示", "点击率", "排名"]
            if bad_column:
                headings.reverse()
            n = size if sheet == ("查询数" if page else "网页") else 1
            zipped.writestr(sheet+".csv", table([headings]+[
                [label+(str(i) if i else ""), "1", "12", "8.33%", "4.4"] for i in range(n)]))
        if other_file:
            zipped.writestr("../extra.csv", b"bad")
    return data.getvalue(), obs


def signup(path="/blog/a"):
    head = ["# "+"-"*40]
    rows = [head, ["# flatkey"], ["# "+ga.REPORT], ["# 20260102-20260108"], head, [], ga.HEADER,
            ["", "", "", 3, 5, "总计"], ["20260105", "BR", path, 1, 1], ["20260105", "BR", "/pt", 1, 2],
            ["20260105", "US", "/", 1, 1], ["20260105", "ES", "/es", 1, 1]]
    data = table(rows)
    obs = dict(start="2026-01-02", end="2026-01-08", reportedEvent="sign_up_success", observedAt=AT,
               sourceUrl="https://analytics.google.com/analytics/web/#/analysis/a123p541304395/edit/test",
               property="541304395", provider="ga4", entryHostnameVerified=False, report=ga.REPORT,
               uiFilters=ga.FILTERS, availablePercent=100, sourceHash=ga.digest(data),
               users=3, events=5, visibleRows=4, releaseAllowed=False)
    markets = [dict(market=m, users=u, events=e) for m, u, e in
               [("US", 1, 1), ("ES", 1, 1), ("BR", 1, 3), ("JP", 0, 0)]]
    reference = dict(schema="browser-ga4-registrations-v1", property="541304395", timeZone=ga.LA.key,
                     start=obs["start"], end=obs["end"], source="Google Analytics 4 browser UI",
                     channel="^Organic Search$", host=r"^(www\.|console\.)?flatkey\.ai$",
                     event="^(sign_up|sign_up_success)$", reportedEvent="sign_up_success", observedAt=AT,
                     availablePercent=100, users=3, events=5, markets=markets,
                     days=[dict(date=DAY, **row) for row in markets[:3]])
    return data, obs, reference


def verify(data, obs, reference):
    return ga.verify(data, json.dumps(obs).encode(), json.dumps(reference).encode())


class SearchExport(unittest.TestCase):
    def test_pair_replays_both_exports_but_never_infers_the_full_crosstab(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            f = root / "in.zip"
            for selector in ({"page":URL}, {"query":WORD}):
                data, options = search(**selector)
                f.write_bytes(data)
                gsc.register(f, root, **options)
            result = gsc.paired(root, PROP, "US", DAY, URL, WORD)
            self.assertEqual((result["impressions"], result["clicks"]), (12, 1))
            self.assertFalse(result["fullCrossTab"] or result["claimAllowed"] or result["releaseAllowed"])
            for phrase in [WORD.upper(), WORD+" ", WORD.replace("é","e")]:
                with self.assertRaises(ValueError):
                    gsc.paired(root, PROP, "US", DAY, URL, phrase)
            with self.assertRaises(ValueError):
                gsc.paired(root, PROP, "ES", DAY, URL, WORD)
            next((root/"raw").glob("*.zip")).write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError, "changed_detail"):
                gsc.paired(root, PROP, "US", DAY, URL, WORD)

    def test_exact_rows_and_immutable_registration(self):
        data, obs = search()
        with TemporaryDirectory() as td:
            root = Path(td).resolve()
            zipfile = root/"original.zip"
            zipfile.write_bytes(data)
            first = gsc.register(zipfile, root, **obs)
            again = gsc.register(zipfile, root, **dict(obs, observed_at="2026-01-11T09:32:00Z"))
            self.assertEqual(first, again)
            self.assertFalse(first["pageQueryAvailable"])
            self.assertEqual(first["pageView"], [1, 12])
            zipfile.write_bytes(search(size=2)[0])
            with self.assertRaisesRegex(ValueError, "browser_evidence_conflict"):
                gsc.register(zipfile, root, **dict(obs, visible_rows=2))
            self.assertEqual(len(list((root/"raw").glob("*.zip"))), 2)
            self.assertEqual(len(list((root/"market-days").glob("*.json"))), 1)

    def test_exact_drilldowns_are_never_whole_property_days(self):
        with TemporaryDirectory() as td:
            root = Path(td).resolve()
            for scope, expected in [({"page": URL}, "query"), ({"query": WORD}, "page")]:
                data, obs = search(**scope)
                file = root/"filtered.zip"
                file.write_bytes(data)
                ref = gsc.register(file, root, **obs)
                self.assertEqual(ref["breakdown"], expected)
                self.assertEqual(gsc.parse_report(data, **obs)["schema"], "gsc-browser-detail-v1")
                with self.assertRaisesRegex(ValueError, "ui_filter_mismatch"):
                    gsc.parse_report(data, **dict(obs, query=None, page=None))
            self.assertFalse((root/"market-days").exists())
            self.assertEqual(len(list((root/"details").glob("*.json"))), 2)

    def test_wrong_market_date_property_and_ui_url(self):
        data, obs = search()
        for patch in [dict(day="2026-01-04"), dict(market="JP"), dict(prop="sc-domain:jev-llm.com"),
                      dict(visible_rows=2), dict(visible_rows=True), dict(observed_at="2026-01-06T04:00:00Z"),
                      dict(source_url=obs["source_url"]+"&country=usa"), dict(page="https://flatkey.ai.evil.invalid/"),
                      dict(page="https://user@flatkey.ai/")]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                gsc.parse_report(data, **dict(obs, **patch))

    def test_wrong_zip_shape_filters_columns_and_truncation(self):
        for patch in [dict(bad_column=True), dict(size=1000), dict(wrong_filter=True), dict(other_file=True)]:
            raw, scope = search(**patch)
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                gsc.parse_report(raw, **scope)


class AnalyticsExport(unittest.TestCase):
    def test_separate_aggregate_deduplication_and_path_only(self):
        result = verify(*signup())
        self.assertEqual((result["events"], result["users"]), (5, 3))
        self.assertEqual(sum(r["users"] for r in result["paths"]), 4)
        self.assertTrue(all(r["landingHost"] is None for r in result["paths"]))
        self.assertFalse(result["entryHostnameVerified"] or result["productionWrite"])
        self.assertNotIn("JP", result["eventsByCountry"])
        for path in ["/?private=1", "//host.invalid", "/id/123456789", "(not set)"]:
            self.assertIsNone(verify(*signup(path))["paths"][0]["path"])

    def test_changed_bytes_filters_property_day_scope_and_counts(self):
        data, obs, ref = signup()
        with self.assertRaisesRegex(ValueError, "browser_export_changed"):
            verify(data+b"\n", obs, ref)
        for patch in [dict(visibleRows=2), dict(availablePercent=99), dict(entryHostnameVerified=True),
                      dict(uiFilters=ga.FILTERS[:-1]), dict(end="2026-01-07"), dict(property="541304394")]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                verify(data, dict(obs, **patch), ref)
        for patch in [dict(timeZone="Asia/Shanghai"), dict(host=".+"), dict(days=ref["days"][:-1]),
                      dict(users=4), dict(days=[*ref["days"], ref["days"][0]]),
                      dict(days=[dict(ref["days"][0], users=0), *ref["days"][1:]])]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                verify(data, obs, dict(ref, **patch))


if __name__ == "__main__":
    unittest.main()
