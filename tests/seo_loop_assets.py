"""No networking or production credentials are used here."""
import datetime as dt
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"/"seo-loop"))
import asset_review as ar

day = "2025-01-10"
timestamp = "2025-01-09T17:01:02+00:00"


def receipt(url):
    return dict(url=url, at=timestamp, status=200, h1="Calculator", canonical=url, lang=ar.locale(url), noindex=False)


def tool_fixture():
    url = ar.SITE+"/tools/astra/api-cost-calculator"
    entry = ar.action("热点 · 工具验收", "成本", "旧版记录", "原任务", url, "original-task")
    urls = {ar.localized(url, language) for language in ar.LANGS}
    return {"actions": [entry]}, urls, {u: receipt(u) for u in urls}


def clean_model():
    return dict(model="media-3", kind="image", independentLocalAssets=7, ready=True, problems=[],
                evidence=[dict(scene=str(i) if i else "playground", generator="media-3",
                               promptHash=str(i)*64, posterHash=str(i)*64, assetHash=str(i)*64)
                          for i in range(7)])


class Review(unittest.TestCase):
    def test_public_identity_and_bjt(self):
        url = ar.SITE+"/es/tools/astra/api-cost-calculator"
        row = receipt(url)
        self.assertTrue(ar.public_ok(row, url, day))
        for change in ({"status": 307}, {"canonical": ar.SITE}, {"lang": "en"}, {"noindex": True}, {"h1": " "},
                       {"at": (dt.date.fromisoformat(day)-dt.timedelta(days=2)).isoformat()}):
            self.assertFalse(ar.public_ok({**row, **change}, url, day))

    def test_same_version_tool_readback(self):
        template, urls, proof = tool_fixture()
        before = template["actions"][0]
        items, stats = ar.review_astra(day, template, {}, urls, proof, {})
        self.assertEqual(stats, {"blogs": 0, "tools": 0, "public": 10})
        self.assertEqual(items[0]["taskId"], before["taskId"])
        self.assertEqual(items[0]["id"], before["id"])
        checks = dict.fromkeys(("input", "boundary", "error", "copy", "export", "apiKey",
                                "directory", "reciprocalLinks", "desktop", "mobile"), True)
        qa = dict(release="f"*40, checkedAt=timestamp, pages={u: dict(checks, release="f"*40) for u in urls})
        items, stats = ar.review_astra(day, template, {}, urls, proof, qa)
        self.assertEqual(stats["tools"], 1)
        self.assertEqual(items[0]["id"], before["id"])
        qa["pages"][before["url"]]["release"] = "e"*40
        self.assertEqual(ar.review_astra(day, template, {}, urls, proof, qa)[1]["tools"], 0)

    def test_blog_needs_original_receipt(self):
        url = ar.SITE+"/blog/structured"
        action = ar.action("热点 · 发布对账", "structured", "缺回执", "核", url, "original")
        pub = dict(taskId="original", pageUrl=url, status="verified", contentVersion="sha256:"+"f"*64)
        def check(rows):
            return ar.review_astra(day, dict(actions=[action]), dict(publications=rows), set(), {url:receipt(url)}, {})[1]["blogs"]
        self.assertEqual(check([pub]), 1)
        self.assertEqual(check([dict(pub, taskId="borrowed")]), 0)
        self.assertEqual(check([pub, dict(pub, contentVersion="other")]), 0)

    def test_mismatched_and_duplicate_works(self):
        self.assertTrue(ar.verified_media(clean_model()))
        for field, altered in (("generator", "another-model"), ("assetHash", "1"*64),
                               ("scene", "4"), ("promptHash", "4"*64), ("posterHash", None)):
            row = clean_model()
            row["evidence"][0][field] = altered
            self.assertFalse(ar.verified_media(row))

    def test_unconfirmed_model_does_not_gain_task_or_production_claim(self):
        media = dict(rows=[clean_model()])
        history = ar.action("官网验收", "历史", "详情", "核对", key="history")
        lifecycle = {"commit":"a"*40, "production":{"publicSamples":[dict(url=ar.SITE+"/models/past",redirect=ar.SITE+"/models")]}}
        rows, tasks, _ = ar.review_models(day, media, {"actions":[history]}, lifecycle, "c"*40, set(), {}, {})
        self.assertIsNone(rows[0]["url"])
        self.assertFalse(rows[0]["publishedVerified"])
        self.assertEqual(tasks[0]["id"], history["id"])
        self.assertIsNone(tasks[1]["taskId"])

    def test_next_day_uses_original_id_and_fresh_source_only(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            prior = root/"data"/"2025-01-09"
            prior.mkdir(parents=True)
            folder = root/"data"/day
            folder.mkdir()
            astra, urls, _ = tool_fixture()
            history = ar.action("官网验收", "历史", "详情", "核对", key="history")
            ar.dump(prior/"models.json", {"actions":[history]})
            ar.dump(prior/"astra.json", astra)
            (prior/"model-lifecycle").mkdir()
            ar.dump(prior/"model-lifecycle"/"media-audit.json", dict(rows=[clean_model()], count=1))
            ar.dump(prior/"model-lifecycle"/"receipt.json", {"commit":"a"*40, "production":{"publicSamples":[]}})
            ar.dump(prior/"locale-evidence.json", {"proof":{u:receipt(u) for u in urls}})
            ar.dump(folder/"sitemap.json", {"urls":list(urls), "readAt":timestamp})
            ar.dump(folder/"plans.json", dict(asOf=day, runDate=day, observedAt=timestamp))
            ar.run(root, day)
            updated = ar.value(folder/"model-cycle"/"astra.json")
            self.assertEqual(updated["day"], day)
            self.assertEqual(updated["actions"][0]["id"], astra["actions"][0]["id"])
            self.assertIn("待核", updated["actions"][0]["reason"])
            self.assertFalse((folder/"astra.json").exists())

    def test_archived_delivery_requires_fresh_version_evidence(self):
        url = ar.SITE+"/blog/structured"
        action = ar.action("热点 · 发布对账", "structured", "缺回执", "核", url, "original")
        plans = dict(archivedVersions={url:dict(taskId="original", contentVersion="v1")})
        qa = dict(release="f"*40, checkedAt=timestamp, blogVersions={url:"v2"},
                  pages={url:dict(release="f"*40, desktop=True, mobile=True, cmsVersion=True)})
        def check():
            return ar.review_astra(day, dict(actions=[action]), plans, set(), {url:receipt(url)}, qa)[1]["blogs"]
        self.assertEqual(check(), 0)
        qa["blogVersions"][url] = "v1"
        self.assertEqual(check(), 1)

    def test_no_arbitrary_limit(self):
        actions = [ar.action("模型", str(i), "核对", "复核") for i in range(121)]
        parts = dict(ar.batches(day, "models", "-models", "标题", "摘要", [], actions))
        self.assertEqual([len(v["actions"]) for v in parts.values()], [60,60,1])


if __name__ == "__main__":
    unittest.main()
