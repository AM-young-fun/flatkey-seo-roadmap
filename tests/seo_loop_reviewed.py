import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from copy import deepcopy
from hashlib import sha256
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"/"seo-loop"))
from movements import range_comparisons, period, trend, dump, value
from page_review import link_windows
from followup_evidence import with_review


class ReviewedObservations(unittest.TestCase):
    day = "2026-12-16"
    url = "https://flatkey.ai/blog/demo"
    key = ("US","demo",url)

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)/self.day
        self.base.mkdir()
        self.file = self.base/"gsc-ranges.json"
        self.days = set(period("2026-10-20","2026-12-14"))
        prop = "sc-domain:flatkey.ai"
        self.data = dict(day=self.day,property=prop,timeZone="America/Los_Angeles",ranges=[])
        for name,start,end,n in [("before","2026-10-20","2026-11-16",10),("after","2026-11-17","2026-12-14",25)]:
            f = dict(dimension="country",operator="equals",expression="usa")
            req = dict(startDate=start,endDate=end,dataState="final",aggregationType="byPage",type="web",
                       dimensions=["country","page","query"],dimensionFilterGroups=[dict(filters=[f])],rowLimit=25000)
            rows = [dict(keys=["usa",self.url,"demo"],clicks=0,impressions=n,position=6)]
            self.data["ranges"].append(dict(period=name,country="usa",status="ok",complete=True,property=prop,
                    observedAt="2026-12-16T03:05:00Z",request=req,rows=rows,sourceRowCount=len(rows)))

    def load(self):
        dump(self.file,self.data)
        return range_comparisons(self.file,self.day,"2026-12-14",self.days,{self.key})

    def test_periods_are_independent_of_sparse_daily_rows(self):
        self.assertEqual(trend(self.load()[self.key]),"展示增长")
        self.days.pop()
        self.assertFalse(self.load())

    def test_wrong_period_market_partial_or_absent_row_has_no_delta(self):
        r = self.data["ranges"][0]
        for key,bad in [("status","failed"),("country","esp"),("rows",[]),("complete",False),
                        ("request",dict(r["request"],dataState="all")),("sourceRowCount",25000)]:
            old = r[key]
            r[key] = bad
            self.assertFalse(self.load())
            r[key] = old
        self.data["day"] = "2026-12-15"
        self.assertFalse(self.load())

    def test_duplicate_query_row_is_rejected(self):
        r = self.data["ranges"][0]
        r["rows"] *= 2
        r["sourceRowCount"] = 2
        with self.assertRaises(ValueError):
            self.load()

    def test_attach_only_to_original_task_and_url(self):
        row = dict(taskId="id",url=self.url,title="related word · US",next="技术检查")
        daily = self.base/"daily.json"
        dump(daily,dict(day=self.day,actions=[row,dict(row,taskId="other"),dict(row,url=self.url+"-alt")]))
        dump(self.base/"movement-batches.json",dict(day=self.day,parts=[],sha256=dict(daily=sha256(daily.read_bytes()).hexdigest())))
        r = dict(taskId="id",scope=dict(url=self.url,originalKeyword="demo",market="US"),windowKey="hash",
                 contentVersion="sha256:"+"a"*64,releaseDay="2026-12-02",days=7,status="insufficient-query-sample")
        for i in range(2):
            self.assertEqual(link_windows(self.base,dict(day=self.day,originalQueryWindows=[r],followUpWindows=[])),1)
        one,two,three = value(daily)["actions"]
        self.assertEqual(one["title"],row["title"])
        self.assertEqual(one["next"].count("原发布词 demo"),1)
        self.assertEqual(two["next"],three["next"])
        self.assertEqual(two["next"],"技术检查")

    def test_same_review_and_different_version(self):
        r = dict(id="ref",day=self.day,sections=[],actions=[dict(id="key",url=self.url,taskId="task",title="title",
                 kind="多语交付",next="核查原页",reason="旧记录")])
        reviewed = deepcopy(r)
        reviewed["actions"][0]["reason"]="补充复查"
        dump(self.base/"followup-evidence.json",dict(day=self.day,reports=[dict(before=r,reviewed=reviewed)]))
        self.assertEqual(with_review(self.base,r),reviewed)
        r["actions"][0]["reason"]="新版本"
        row = with_review(self.base,r)["actions"][0]
        self.assertEqual(row["reason"],"新版本")
        self.assertIn("历史复核",row["next"])
        row["taskId"]="different"
        row["next"]="新原单"
        self.assertEqual(with_review(self.base,r)["actions"][0]["next"],"新原单")

    def test_exact_release_enters_work_once_on_identical_task_version_and_dates(self):
        from movements import add_release_signals
        check = dict(start="2026-11-29",beforeEnd="2026-12-05",afterStart="2026-12-07",end="2026-12-13",
                     key=self.key,taskId="id",sourceId="ref",version="v",days=7,status="query-gap",superseded=False)
        bounds = dict(before=dict(start=check["start"],end=check["beforeEnd"]),after=dict(start=check["afterStart"],end=check["end"]))
        row = dict(scope=dict(market="US",keyword="demo",url=self.url),scheduledWindow=bounds,
                   taskId="id",sourcePublicationId="ref",contentVersion="v",days=7,windowKey="k",status="compared-final-window",
                   before=dict(metrics=dict(clicks=5,impressions=50,ctr=0.10,averagePosition=10)),
                   after=dict(metrics=dict(clicks=1,impressions=40,ctr=0.025,averagePosition=10)))
        review = dict(day=self.day,finalThrough=check["end"],originalQueryWindows=[row,row],followUpWindows=[])
        def apply(**kwargs):
            return add_release_signals([dict(check,**kwargs)],review,self.day,check["end"])
        got=apply()
        self.assertEqual(len(got),1)
        self.assertEqual(trend(got[0]),"点击下滑")
        self.assertFalse(apply(superseded=True))
        self.assertFalse(apply(version="other"))
        self.assertFalse(apply(status="changed-version"))
        self.assertFalse(apply(status="complete"))
        self.assertRaises(ValueError,apply,start="2026-11-28")
        row["status"]="insufficient-query-sample"
        self.assertFalse(apply())

    def test_ga4_date_and_channel_validation(self):
        from traffic_review import sessions, exact, HOSTS
        from analyze import shift
        start="2026-12-01"
        filters=[dict(filter=dict(fieldName="hostName",inListFilter=dict(values=HOSTS,caseSensitive=False))),exact("eventName","session_start")]
        request=dict(dateRanges=[dict(startDate=start,endDate="2026-12-14")],dimensionFilter=dict(andGroup=dict(expressions=filters)),
                     dimensions=[dict(name="date"),dict(name="sessionDefaultChannelGroup")],metrics=[dict(name="sessions")],limit="10000")
        data=dict(metadata=dict(timeZone="America/Los_Angeles"),rowCount=14,rows=[])
        for i in range(14):
            data["rows"].append(dict(dimensionValues=[dict(value=shift(start,i).replace("-","")),dict(value="Organic Search")],metricValues=[dict(value="1")]))
        def read(omit=False):
            return sessions(dict(ok=True,checkedAt="2026-12-16T03:00:00Z",request=request,data=data),start,"2026-12-14",omit)
        self.assertEqual(read()[1]["Organic Search"],7)
        self.assertIsNone(read(True))
        filters.append(dict(notExpression=exact("countryId","CN")))
        self.assertEqual(read(True)[0][""],7)
        data["metadata"]["subjectToThresholding"]=True
        self.assertIsNone(read(True))
        data["metadata"].pop("subjectToThresholding")
        data["rows"].pop()
        self.assertIsNone(read(True))

    def test_supplement_requires_both_exact_gsc_responses(self):
        from traffic_review import confirm
        target=dict(id="x",scope="query-page-market",market="US",keyword="demo",url=self.url)
        item=dict(id="x",url=self.url,title="demo · US",kind="点击下滑",reason="待核")
        def make(start,end,clicks):
            fs=[dict(dimension=k,operator="equals",expression=v) for k,v in [("page",self.url),("country","usa"),("query","demo")]]
            req=dict(type="web",dataState="final",startDate=start,endDate=end,dimensions=[],aggregationType="byPage",
                     dimensionFilterGroups=[dict(groupType="and",filters=fs)])
            return dict(ok=True,request=req,checkedAt="2026-12-16T03:00:00Z",data=dict(responseAggregationType="byPage",
                rows=[dict(impressions=10,clicks=clicks,ctr=clicks/10,position=1)]))
        b=make("2026-12-01","2026-12-07",5)
        a=make("2026-12-08","2026-12-14",1)
        def verify():
            return confirm(item,dict(before=b,after=a,target=target),"2026-12-01","2026-12-14")
        self.assertTrue(verify())
        self.assertIn("点击 5 → 1",item["reason"])
        a["data"]["rows"]=[]
        self.assertFalse(verify())
        target["market"]="ES"
        self.assertFalse(verify())
