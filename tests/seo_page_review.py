import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from hashlib import sha256
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "seo-loop"))
from page_review import enrich, inspect, dump, value, SITE, PREFIX


class PageChecks(unittest.TestCase):
    day="2026-01-01"
    def row(self, url, **overrides):
        return dict({"at":"2026-01-01T10:10:10Z","lang":"en","url":url,"status":200,
                     "canonical":url,"noindex":False,"h1":"Title"}, **overrides)

    def test_not_canonical_or_redirect_or_gap(self):
        url=SITE+"/"
        item={"title":"test · US","url":url}
        for data,state in [({"canonical":SITE},"ok"),({"noindex":True},"check"),({"canonical":SITE+"/else"},"check"),
                           ({"at":"2025-12-30T10:10:10Z"},"unknown"),({"status":None},"unknown"),
                           ({"status":307,"destination":SITE+"/models"},"redirect")]:
            self.assertEqual(inspect(item,{url:self.row(url,**data)},self.day)[0],state)

    def test_other_language_needs_reciprocal_links(self):
        url=SITE+"/zh/test"
        alt=SITE+"/test"
        item={"title":"test · US","url":url}
        data={url:self.row(url,lang="zh-CN",alternates={"en":alt}),alt:self.row(alt)}
        self.assertEqual(inspect(item,data,self.day)[0],"mismatch")
        data[alt]["alternates"]={"zh":url}
        self.assertEqual(inspect(item,data,self.day)[0],"alternate")

    def test_reports_preserve_actions_and_hash_exact_bytes(self):
        with TemporaryDirectory() as t:
            folder=Path(t)
            url=SITE+"/example"
            item={"id":"s","url":url,"title":"test · US","next":"看看原页。","taskId":"a"}
            hashes={}
            for key in ("daily","movements"):
                file=folder/(key+".json")
                dump(file,dict(day=self.day,id=key,sections=[],actions=[item]))
                hashes[key]=sha256(file.read_bytes()).hexdigest()
            dump(folder/"movement-batches.json",dict(day=self.day,parts=["movements"],sha256=hashes))
            for _ in range(2):
                count,states=enrich(folder,self.day,{url:self.row(url)})
                self.assertEqual((count,states["ok"]),(1,2))
                data=value(folder/"daily.json")
                self.assertEqual(len(data["sections"]),1)
                self.assertEqual(data["actions"][0]["next"].count(PREFIX),1)
                self.assertEqual(dict(data["actions"][0],next=item["next"]),item)
            dump(folder/"movements.json",{})
            with self.assertRaises(ValueError):
                enrich(folder,self.day,{})
