"""No-network movement attribution, version isolation, and report delivery checks."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "seo-loop"))
import movements as m
import analyze


class MovementTests(unittest.TestCase):
    def setUp(self):
        self.pivot = "2026-11-14"
        self.dates = set(m.period("2026-11-01", "2026-11-28"))
        self.values = {day: dict(impressions=10, clicks=int(day>self.pivot), weighted=80)
                       for day in self.dates}

    def test_link_source_only_on_one_verified_same_market_page(self):
        url="https://flatkey.ai/blog/key"
        pub=dict(siteDomain="flatkey.ai",pageUrl=url,status="verified",kind="optimization",
                 country="US",language="en",keyword="api cost",contentVersion="exact",taskId="original",
                 publishedAt="2026-12-11T10:32:17+08:00")
        def build(rows,tid=None,active=(),title="api key · US"):
            action=dict(title=title,next="查证原词。",url=url,taskId=tid)
            analyze.link_verified_pages([action],dict(publications=rows,asOf="2026-12-16",
                weeks=[dict(flatkeyTasks=active)]),"2026-12-14")
            return action
        item=build([pub])
        self.assertEqual(item["taskId"],"original")
        for note in ["2026-12-10","2026-12-17","仅关联同页","不能归因"]:
            self.assertIn(note,item["next"])
        self.assertNotIn("仅关联同页",build([pub],title="api cost · US")["next"])
        self.assertEqual(build([pub],tid="active")["taskId"],"active")
        self.assertIsNone(build([pub],active=[dict(pageUrl=url,status="planned")])["taskId"])
        self.assertIsNone(build([pub,pub])["taskId"])
        for field in [dict(language="pt"),dict(country="ES"),dict(contentVersion=None),dict(status="published"),
                      dict(siteDomain="rackrate.org"),dict(kind="translation"),dict(publishedAt="2027-01-01T01:00:00Z")]:
            self.assertIsNone(build([{**pub,**field}])["taskId"])

    def test_same_date_windows_and_weighted_positions(self):
        a = m.compare(self.values, self.dates, self.pivot, 7)
        self.assertEqual((a["start"], a["beforeEnd"], a["afterStart"], a["end"]),
                         ("2026-11-08","2026-11-14","2026-11-15","2026-11-21"))
        self.assertEqual(a["before"]["position"], 8)
        self.assertEqual(a["after"]["ctr"], 10)
        self.assertEqual(m.trend(a), "增长加推")
        self.assertEqual(m.trend(dict(a,after=a["before"],before=a["after"])), "点击下滑")
        self.assertEqual(m.compare(self.values, self.dates, self.pivot, 14)["status"], "complete")
        self.assertEqual(m.compare(self.values, self.dates, self.pivot, 28)["status"], "source-gap")

    def test_missing_query_is_not_zero(self):
        del self.values[self.pivot]
        a = m.compare(self.values, self.dates, self.pivot, 7)
        self.assertEqual(a["status"], "query-gap")
        self.assertNotIn("before", a)
        self.assertIsNone(m.trend(a))

    def test_daily_partial_rows_are_a_verification_task_only(self):
        dates=sorted(self.dates)[:14]
        gsc=dict(end=dates[-1],days=dates,gaps=[])
        a=dict(dates=set(dates[:7]),clicks=26,impressions=41)
        b=dict(dates=set(dates[7:]),clicks=21,impressions=34)
        self.assertNotIn("待核",analyze.click_evidence(a,b,gsc)[0])
        self.assertIn("不能判定真实下滑",analyze.click_evidence(a,b,gsc,"2026-11-16")[0])
        b["dates"].remove(dates[-2])
        b["seen"]=7   # A second row on another day cannot fill the gap.
        reason,step=analyze.click_evidence(a,b,gsc)
        self.assertIn("待核，不能判定真实下滑",reason)
        self.assertIn(dates[-2],reason)
        self.assertIn("7/7 与 6/7",reason)
        self.assertIn("暂不改稿",step)
        self.assertIn("不能判定真实增长",analyze.click_evidence(dict(a,clicks=8),b,gsc)[0])

    def test_incomplete_final_window_preserves_saved_daily(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)/"data"/self.pivot
            root.mkdir(parents=True)
            previous=dict(actions=[{"id":"kept"}])
            m.dump(root/"daily.json",previous)
            days=sorted(self.dates)
            for altered in (days[1:],days[:-1]+[days[0]],days):
                m.dump(root/"gsc.json",dict(days=altered, start=days[0], end=days[-1], cutoff=days[-1],
                                         property="sc-domain:flatkey.ai",gaps=[]))
                m.dump(root/"catalog.json",dict(targets=[]))
                m.dump(root/"sitemap.json",dict(urls=[]))
                with self.assertRaises(analyze.GscGap):
                    analyze.generate(Path(temp),self.pivot)
                self.assertEqual(m.value(root/"daily.json"),previous)
                self.assertIn("待核",m.value(root/"daily-evidence-gap.json")["reason"])

    def test_repeated_window_and_same_serp_do_not_rediscover_old_changes(self):
        with tempfile.TemporaryDirectory() as temp:
            first=Path(temp)/"2026-11-12"
            second=Path(temp)/"2026-11-13"
            for root in (first,second):
                root.mkdir()
            old=dict(keyword="term",market="US",url="https://flatkey.ai/p",
                     source="SERP",rank=5,checkedAt="2026-11-12T12:00:00Z")
            key=m.identity("US","term",old["url"])
            m.dump(first/"rank-history.json",[dict(old,rank=15,checkedAt="2026-10-29T12:00:00Z")])
            m.dump(second/"rank-history.json",[old])
            today=Path(temp)/self.pivot
            self.assertEqual(m.prior_rank(today,{key:old}),{})
            gsc=dict(end="2026-11-11",property="sc-domain:flatkey.ai")
            m.dump(second/"gsc.json",gsc)
            m.dump(second/"daily.json",{})
            self.assertEqual(analyze.repeated_window(today,gsc),second.name)
            self.assertIsNone(analyze.repeated_window(today,dict(gsc,end="2026-11-12")))

    def test_due_gap_export_keeps_original_task_and_window(self):
        with tempfile.TemporaryDirectory() as temp:
            out=Path(temp)
            key=("US","term","https://flatkey.ai/p")
            row=dict(key=key,releaseDay=self.pivot,version="v1",sourceId="original",taskId="task-1")
            checks=m.release_checks([row],{},self.dates,"2026-11-21","2026-11-21")
            m.write_reports(out,self.pivot,self.pivot,self.pivot,set(),[],checks,[],set())
            gaps=m.value(out/"movement-due-gaps.json")["gaps"]
            self.assertEqual(len(gaps),1)
            self.assertEqual(gaps[0]["taskId"],"task-1")
            self.assertEqual(gaps[0]["market"],"US")
            self.assertEqual(len(gaps[0]["missingAfter"]),7)
            self.assertNotIn(self.pivot,gaps[0]["missingDates"])

    def test_localized_edits_are_not_assigned_the_language_of_the_source_task(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)/self.pivot
            root.mkdir()
            pub=dict(siteDomain="flatkey.ai",id="p1",status="verified",kind="optimization",
                     publishedAt="2026-11-07T11:56:37.123003+08:00",contentVersion="v1",
                     taskId="original-pt",language="es-ES",pageUrl="https://flatkey.ai/es/blog/term",
                     country=None,keyword=None)
            m.dump(root/"plans.json",dict(runDate=self.pivot,asOf=self.pivot,publications=[pub]))
            unknown={}
            self.assertEqual(m.publications(root,unknown),[])
            m.write_reports(root,self.pivot,self.pivot,self.pivot,set(),[],[],[],set(),unbound=unknown.values())
            result=m.value(root/"movement-due-gaps.json")
            self.assertEqual(result["gaps"],[])
            self.assertEqual(result["unbound"][0]["taskId"],"original-pt")
            self.assertEqual(result["unbound"][0]["dueDays"],[7])
            self.assertIsNone(result["unbound"][0]["market"])

    def test_exposure_does_not_imply_clicks(self):
        a = m.compare(self.values, self.dates, self.pivot, 7)
        a["after"].update(clicks=0, impressions=98)
        self.assertEqual(m.trend(a), "展示增长")
        self.assertEqual(m.trend(dict(a,after=a["before"],before=a["after"])), "展示下滑")
        a["after"].update(impressions=81)
        self.assertIsNone(m.trend(a))

    def test_only_same_market_supported_languages(self):
        for country, query, path in [("US","text","/zh/path"), ("CN","api","/"), ("US","测试","/"),
                                     ("ES","consulta","/blog/en"), ("ES","consulta","/es?a=b")]:
            self.assertIsNone(m.identity(country,query,"https://flatkey.ai"+path))
        self.assertEqual(m.identity("ES","CÓMO  usar","https://flatkey.ai/es/path")[1],"cómo usar")
        self.assertEqual(m.identity("BR","Preço  API","https://flatkey.ai/pt/blog/preco")[1],"preço api")
        self.assertIsNone(m.identity("US","price","https://flatkey.ai/pt/blog/preco"))
        self.assertIsNone(m.identity("BR","preço","https://flatkey.ai/blog/price"))

    def test_observe_brazilian_original_without_a_new_claim(self):
        url="https://flatkey.ai/pt/blog/custo"
        pub=dict(siteDomain="flatkey.ai",pageUrl=url,status="verified",kind="optimization",
                 country="BR",language="pt-BR",keyword="custo API",contentVersion="exact",taskId="br-original",
                 publishedAt="2026-12-11T10:32:17+08:00")
        for language,expected in [("pt-BR","br-original"),("es-ES",None),("pt-PT",None)]:
            item=dict(title="custo API · BR",next="核实",url=url,taskId=None)
            analyze.link_verified_pages([item],dict(publications=[dict(pub,language=language)],asOf="2026-12-16",weeks=[]),"2026-12-14")
            self.assertEqual(item["taskId"],expected)

    def test_version_and_finalization_are_required(self):
        key=("US","term","https://flatkey.ai/blog/something")
        row=dict(key=key, releaseDay=self.pivot, version="v1")
        checks=m.release_checks([row], {key:self.values}, self.dates, "2026-11-28", "2026-11-21")
        self.assertEqual([c["status"] for c in checks],["complete","awaiting-final","not-due"])
        self.assertEqual(checks[0]["beforeEnd"], "2026-11-13")
        self.assertEqual(checks[0]["afterStart"], "2026-11-15")
        newer = dict(row, version="v2", releaseDay="2026-11-18")
        self.assertEqual(m.release_checks([row,newer], {}, self.dates, "2026-11-28", "2026-11-21")[0]["status"], "changed-version")
        self.assertEqual(m.timestamp("2026-11-16T03:00:00+08:00").astimezone(m.PACIFIC).date().isoformat(),"2026-11-15")

    def test_rank_requires_earlier_snapshot_at_identical_page(self):
        url="https://flatkey.ai/p"
        key=("US","term",url)
        with tempfile.TemporaryDirectory() as temp:
            base=Path(temp)
            root=base/"2026-12-16"
            old=base/"2026-12-15"
            old.mkdir()
            active=dict(url=url,keyword="term",market="US",rank=3,checkedAt="2026-12-12T00:00:00Z",source="SERP")
            prev=dict(active,rank=10,checkedAt="2026-12-10T00:00:00Z")
            m.dump(old/"rank-history.json", [active,dict(prev,url=url+"-2")])
            self.assertEqual(m.prior_rank(root,{key:active}), {})
            m.dump(old/"rank-history.json", [prev])
            self.assertEqual(m.prior_rank(root,{key:active})[key]["rank"],10)

    def test_unfinalized_receipt_is_excluded(self):
        with tempfile.TemporaryDirectory() as temp:
            base=Path(temp)
            (base/"gsc-final").mkdir()
            m.dump(base/"gsc-final"/(self.pivot+".json"), dict(complete=True, dataState="all"))
            self.assertEqual(m.load_series(base,self.pivot,{self.pivot},set())[1],set())

    def test_unbound_publications_and_missing_query_rows_are_separate(self):
        with tempfile.TemporaryDirectory() as temp:
            out=Path(temp)
            checks=[dict(key=["US","original term","https://flatkey.ai/blog/main"],
                         releaseDay="2026-11-05",status="query-gap",days=7)]
            unbound=[dict(releaseDay="2026-11-06",url="https://flatkey.ai/es/blog/due"),
                     dict(releaseDay="2026-11-13",url="https://flatkey.ai/es/blog/later")]
            names=m.write_reports(out,self.pivot,self.pivot,self.pivot,set(),[],checks,[],set(),
                                  unbound=unbound,daily_hash="f"*64)
            self.assertEqual(names,["movements"])
            report=m.value(out/"movements.json")
            self.assertEqual(report["actions"],[])
            pending=next(s["body"] for s in report["sections"] if s["title"]=="待核证据")
            for text in ["2 条发布记录","1 条已到期","1 个窗口缺查询行","/es/blog/due","original term · US"]:
                self.assertIn(text,pending)
            self.assertNotIn("/es/blog/later",pending)
            manifest=m.value(out/"movement-batches.json")
            self.assertEqual(manifest["sha256"],dict(daily="f"*64,
                             movements=hashlib.sha256((out/"movements.json").read_bytes()).hexdigest()))

    def test_batched_delivery_preserves_identifiers(self):
        with tempfile.TemporaryDirectory() as temp:
            out=Path(temp)
            items=[m.action("展示增长","term","evidence","step",key=["US",i]) for i in range(121)]
            parts=m.write_reports(out,self.pivot,self.pivot,self.pivot,set(),[],[],items,set())
            rows=[m.value(out/(name+".json"))["actions"] for name in parts]
            self.assertEqual([len(row) for row in rows],[60,60,1])
            self.assertEqual(sum(rows,[]),items)


if __name__ == "__main__":
    unittest.main()
