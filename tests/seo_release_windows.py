"""Standalone regression checks, no credentials, private records or provider calls."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"/"seo-loop"))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import release_windows as rw


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.day = "2026-12-16"
        self.d = self.base/"data"/self.day
        self.g = self.d/"foundation"/"growth"
        self.g.mkdir(parents=True)
        self.o = self.d/"reports"
        self.o.mkdir()
        self.release = "2026-12-06"
        self.at = "2026-12-07T06:00:00Z"
        self.url = "https://flatkey.ai/blog/model"
        self.key = ("task","source","sha256:"+"0"*64)
        self.scope = dict(level="query-page-market",url=self.url,keyword="model",originalKeyword="Model",market="US")
        self.w = rw.windows(self.release,7)
        wid = hashlib.sha256(json.dumps([*self.key,7,self.scope,self.w],sort_keys=True).encode()).hexdigest()
        self.pub = dict(taskId="task",id="source",contentVersion=self.key[2],language="en",country="US",
                        siteDomain="flatkey.ai",publishedAt=self.at,keyword="Model",pageUrl=self.url,status="verified")
        self.row = dict(taskId="task",sourcePublicationId="source",contentVersion=self.key[2],days=7,
                        releaseDay=self.release,releaseAt=self.at,language="en",scope=self.scope,windowKey=wid,
                        scheduledWindow=self.w,followUpWindows=[dict(days=n,**rw.windows(self.release,n)) for n in (14,28)])
        self.findings = dict(schemaVersion=1,day=self.day,timeZone=rw.LA.key,
                             originalQueryWindows=[self.row],localeReleaseVersions=[],localePageWindows=[])
        self.plans = dict(asOf=self.day,runDate=self.day,publications=[self.pub])
        self.movement = dict(day=self.day,cutoff="2026-12-14",end="2026-12-14",releases=[])
        self.parts=["movements","movements-2"]
        for part in self.parts:
            rw.dump(self.o/(part+".json"),dict(id="seo-loop-20261216-"+part,day=self.day,sections=[],
                                              actions=[dict(id=part)]))
        rw.dump(self.o/"movement-batches.json",dict(day=self.day,parts=self.parts,
                sha256={p:rw.sha(self.o/(p+".json")) for p in self.parts}))

    def test_pt_br_windows_bind_to_the_exact_language_and_path(self):
        url="https://flatkey.ai/pt/blog/model"
        row=dict(self.row,language="pt-BR")
        pub=dict(self.pub,language="pt-BR",country="BR",pageUrl=url)
        self.assertEqual(rw.check_release(row,{self.key:pub},"BR","Model",url),self.key)
        for wrong in [self.url,"https://flatkey.ai/es/blog/model","https://flatkey.ai/pt-other/blog/model"]:
            with self.assertRaises(ValueError):
                rw.check_release(row,{self.key:dict(pub,pageUrl=wrong)},"BR","Model",wrong)

    def enrich(self):
        rw.dump(self.g/"findings.json",self.findings)
        rw.dump(self.d/"plans.json",self.plans)
        rw.dump(self.o/"movement-evidence.json",self.movement)
        return rw.enrich(self.base,self.day,self.o)

    def test_skip_without_delivery(self):
        self.assertIsNone(rw.enrich(self.base,self.day,self.o))
        self.assertFalse((self.o/"release-windows.json").exists())

    def test_duplicate_and_idempotent_batch(self):
        self.findings["originalQueryWindows"].append(self.row)
        actual=self.enrich()
        self.assertEqual(actual,self.enrich())
        self.assertEqual([x["days"] for x in actual["followUpWindows"]],[14,28])
        self.assertEqual(len(actual["pendingRequests"]),1)
        self.assertEqual(actual["pendingRequests"][0]["references"],[rw.reference(self.key)])
        for p in self.parts:
            file=self.o/(p+".json")
            self.assertEqual(rw.read(file)["actions"],[dict(id=p)])
            self.assertEqual(len(rw.read(file)["sections"]),2)
            self.assertEqual(rw.read(self.o/"movement-batches.json")["sha256"][p],rw.sha(file))

    def test_bad_version_window_and_claim(self):
        for key,wrong in (("contentVersion","sha256:"+"3"*64),("releaseDay","2026-12-07"),
                          ("windowKey","x"),("causalAttribution","caused"),("releaseAt","2026-12-06")):
            with self.subTest(key=key):
                self.findings["originalQueryWindows"]=[dict(self.row,**{key:wrong})]
                with self.assertRaises((ValueError,KeyError)):
                    self.enrich()
        self.assertFalse((self.o/"release-windows.json").exists())

    def test_new_original_version_from_plans_and_releases(self):
        self.findings["originalQueryWindows"]=[]
        row=dict(rw.reference(self.key),releaseDay=self.release,publishedAt=self.at,
                 days=7,due="2026-12-13",key=["US","model",self.url],status="query-gap")
        self.movement["releases"]=[row,row]
        out=self.enrich()
        self.assertEqual(len(out["pendingRequests"]),1)
        self.assertEqual(len(out["followUpWindows"]),2)
        row["status"]="changed-version"
        self.assertEqual(self.enrich()["pendingRequests"],[])

    def test_two_translation_versions_share_three_observations(self):
        versions=[]
        for index in ("1","2"):
            version="sha256:"+index*64
            self.plans["publications"].append(dict(self.pub,id=index,contentVersion=version,keyword=None,country=None))
            versions.append(dict(taskId="task",sourceId=index,version=version,language="en",url=self.url,
                          publishedAt=self.at,releaseDay=self.release,observationMarket="US",observationScope="page-market",
                          originalBinding=dict(keyword=None,country=None),observationKeys=[]))
        for n in rw.STAGES:
            k=f"US|{self.url}|{self.release}|{n}d"
            for v in versions:
                v["observationKeys"].append(k)
            self.findings["localePageWindows"].append(dict(key=k,releaseDay=self.release,days=n,property=rw.PROP,
                timeZone=rw.LA.key,market="US",url=self.url,scope="page-market",keyword=None,attribution="observational-only",
                windows={k:list(v.values()) for k,v in rw.windows(self.release,n).items()},
                releaseReferences=[rw.reference(rw.identity(v)) for v in versions]))
        self.findings["localeReleaseVersions"]=versions
        result=self.enrich()
        self.assertEqual(len(result["localePageWindows"]),3)
        self.assertEqual(len(result["pendingRequests"]),2)
        self.assertEqual(len(result["pendingRequests"][1]["references"]),2)
        versions[0]["observationKeys"].pop()
        with self.assertRaises(ValueError):
            self.enrich()

    def test_history_reuse_with_partial_and_grouped_receipts(self):
        q=self.enrich()["pendingRequests"][0]
        def source(start,end,dimensions,by,filters,rows):
            request=dict(startDate=start,endDate=end,type="web",dataState="final",aggregationType=by,
                         dimensions=dimensions,dimensionFilterGroups=filters)
            return dict(status="ok",request=request,result=dict(responseAggregationType=by,rows=rows))
        first,last=self.w["before"]["start"],self.w["after"]["end"]
        dates=[dict(keys=[rw.shift(first,i)]) for i in range(15)]
        coverage=source(first,last,["date"],"byProperty",[],dates)
        filters=[dict(groupType="and",filters=[
            dict(dimension=k,operator="equals",expression=v)
            for k,v in (("page",self.url),("country","usa"),("query","model"))])]
        q["references"].append(dict(taskId="sibling",sourceId="id",version="sha256:"+"1"*64))
        for k,v in self.w.items():
            dates=[dict(keys=[rw.shift(v["start"],i)],impressions=1,clicks=0,position=5,ctr=0) for i in range(7)]
            total=[dict(impressions=7,clicks=0,position=5,ctr=0)]
            q[k]=dict(daily=source(v["start"],v["end"],["date"],"byPage",filters,dates),
                      aggregate=source(v["start"],v["end"],[],"byPage",filters,total))
        receipt=dict(day=self.day,schemaVersion=1,timeZone=rw.LA.key,cutoff="2026-12-14",
                     property=rw.PROP,checkedAt="2026-12-16T02:45:00Z",coverage=coverage,status="partial",targets=[q])
        rw.dump(self.g/"release-gsc-targeted-1.json",receipt)
        q["after"]["daily"]["status"]="transport-error"
        rw.dump(self.g/"release-gsc-targeted.json",receipt)
        result=self.enrich()
        self.assertEqual(result["pendingRequests"],[])
        self.assertEqual(result["originalQueryWindows"][0]["delta"]["clicks"],0)
        self.assertIsNone(result["originalQueryWindows"][0]["causalAttribution"])
        (self.g/"release-gsc-targeted-1.json").unlink()
        result=self.enrich()
        self.assertEqual(len(result["pendingRequests"]),1)
        self.assertIsNone(result["originalQueryWindows"][0]["delta"])

    def test_missing_rows_are_not_zero_and_duplicate_dates_rejected(self):
        d=self.release
        def response(dims,rows):
            return dict(status="ok",request=dict(type="web",dataState="final",startDate=d,endDate=d,
                dimensions=dims,aggregationType="byPage"),result=dict(responseAggregationType="byPage",rows=rows))
        zero=dict(impressions=0,clicks=0,position=0,ctr=0)
        r=dict(daily=response(["date"],[]),aggregate=response([],[zero]))
        measure=lambda:rw.side(dict(start=d,end=d),r,[],{d})
        self.assertIsNone(measure()["metrics"])
        r["daily"]["result"]["rows"].append(dict(zero,keys=[d]))
        self.assertEqual(measure()["metrics"]["impressions"],0)
        r["daily"]["result"]["rows"]*=2
        with self.assertRaises(ValueError):
            measure()


if __name__ == "__main__":
    unittest.main()
