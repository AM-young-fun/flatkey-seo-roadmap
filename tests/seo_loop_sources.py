"""Offline checks for source identity, language rollouts and result batching."""
import sys
import subprocess
import tempfile
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"/"seo-loop"))
import analyze
import locales
from record import split_reports

class LoopTest(unittest.TestCase):
    def test_next_week_shortlist_uses_only_latest_review_in_cycle(self):
        with tempfile.TemporaryDirectory() as temp:
            data=Path(temp)/"data"
            def save(day,start,items):
                folder=data/day
                folder.mkdir(exist_ok=True,parents=True)
                analyze.dump(folder/"weekly-candidates.json",dict(start=start,actions=items))
            start="2026-12-18"
            today=data/"2026-12-17"
            save("2026-12-10",start,["expired"])
            save("2026-12-15","2026-12-25",["wrong week"])
            save("2026-12-18",start,["future"])
            self.assertIsNone(analyze.weekly_review(today,start))
            save("2026-12-16",start,["en","es"])
            self.assertEqual(analyze.weekly_review(today,start),("2026-12-16",["en","es"]))
            save("2026-12-17",start,[])
            self.assertEqual(analyze.weekly_review(today,start),("2026-12-17",[]))
            self.assertIsNone(analyze.weekly_review(data/start,start))

    def test_weekly_bundle_filters_then_transports_all_reviewed_items(self):
        with tempfile.TemporaryDirectory() as temp:
            base=Path(temp)
            day="2026-12-17"
            root=base/"data"/day
            wed=root.parent/"2026-12-16"
            for folder in (root,wed):folder.mkdir(parents=True)
            week=dict(start="2026-12-18",end="2026-12-24",planId="next",version=3,
                      status="completed",flatkeyTasks=[],tasks=[])
            analyze.dump(root/"plans.json",dict(weeks=[{},week]))
            items=[analyze.action("增量研究","token "+str(i),"why","check",analyze.SITE+"/blog/"+str(i)) for i in range(125)]
            analyze.dump(root/"daily.json",dict(actions=items[:1]))
            analyze.dump(wed/"weekly-candidates.json",dict(start=week["start"],actions=items+[
                analyze.action("增量研究","other","why","check",analyze.SITE+"/ja/blog/other")]))
            analyze.bundle(base,day)
            def batch():
                parts=analyze.value(root/"weekly-batches.json")["parts"]
                return [analyze.value(root/(part+".json")) for part in parts]
            reports=batch()
            self.assertEqual([len(r["actions"]) for r in reports],[60,60,5])
            self.assertEqual([a for r in reports for a in r["actions"]][1:],items[1:])
            self.assertEqual(analyze.value(root/"weekly.json")["id"],"seo-loop-20261217-weekly")
            subprocess.run(["node","-e",r"""
                const assert=require("node:assert/strict")
                const {batches}=require("./dashboard.cjs")
                const dir=process.argv[1]
                assert.deepEqual(batches(dir,"2026-12-17",["weekly","weekly-part-2"]),
                                 ["weekly","weekly-part-2","weekly-part-3"])
                assert.throws(()=>batches(dir,"2026-12-16",["weekly"]))
            """,str(root)],check=True,cwd=analyze.ROOT)
            analyze.dump(root/"weekly-candidates.json",dict(start=week["start"],actions=[]))
            analyze.bundle(base,day)
            self.assertEqual([len(r["actions"]) for r in batch()],[1])

    def test_pending_publications_recheck_exact_source_and_retire(self):
        url="https://flatkey.ai/blog/demo"
        wk="2026-12-07"
        source=dict(id="first",taskId="t",language="en",kind="source_blog",pageUrl=url,
                    contentVersion="v1",status="verified",publishedAt="2026-12-08T01:00:00Z",weekStart=wk)
        child=dict(source,id="fr",kind="translation",language="fr",sourcePublicationId="first",
                   pageUrl="https://flatkey.ai/fr/blog/demo")
        def plan(key,pubs):
            return dict(buckets=[dict(weekStart=key)],publications=pubs)
        def local_only(keys):
            self.fail("unexpected extra weeks")
        rows,_=locales.reconcile(plan(wk,[source,child]),[],{},local_only)
        self.assertEqual(rows[url]["sourceWeeks"],[wk])
        self.assertEqual(locales.reconcile(plan(wk,[source,child]),[],rows,local_only)[0],rows)
        def rollover(pubs,live=None):
            def read(keys):
                self.assertEqual(keys,{wk})
                return [dict(weekStart=wk,publications=pubs)] if pubs is not None else [dict(weekStart=wk,error="timeout")]
            return locales.reconcile(plan("2026-12-14",live or []),[],rows,read)
        stale=rollover(None)[0][url]
        self.assertEqual(stale["unavailableWeeks"],[wk])
        self.assertEqual((stale["taskId"],stale["sourceVersion"],set(stale["versions"])),("t","v1",{"en","fr"}))
        self.assertEqual(rollover([])[1][0]["sourceId"],"first")
        unrelated=dict(source,id="other",taskId="other",pageUrl=url+"-other")
        es=dict(child,id="es",language="es",pageUrl="https://flatkey.ai/es/blog/demo")
        fresh,_=rollover([source,child,es,unrelated])
        self.assertEqual(list(fresh),[url])
        self.assertEqual(set(fresh[url]["versions"]),{"en","es","fr"})
        updated=dict(source,id="update",kind="optimization",contentVersion="v2",weekStart="2026-12-14",publishedAt="2026-12-14T02:00:00Z")
        for previous in [[source,child],None]:
            newer=rollover(previous,[updated])[0][url]
            self.assertEqual(newer["sourceId"],"update")
            self.assertEqual(set(newer["versions"]),{"en"})
            self.assertEqual(newer["sourceWeeks"],["2026-12-14"])
        with tempfile.TemporaryDirectory() as temp:
            folder=Path(temp)/"2026-12-18"
            folder.mkdir()
            analyze.dump(folder/"locale-evidence.json",dict(rows=rows))
            self.assertEqual(locales.previous_pending(folder),rows)
            next_day=folder.parent/"2026-12-21"
            next_day.mkdir()
            complete=dict(rows[url],versions=dict.fromkeys(locales.labels,{"id":"verified"}))
            analyze.dump(next_day/"locale-evidence.json",dict(rows={url:complete}))
            self.assertEqual(locales.previous_pending(folder),rows)
            self.assertEqual(locales.previous_pending(folder.parent/"2026-12-22"),{})

    def test_offline_cli_uses_original_day_and_stops_on_archive_conflict(self):
        subprocess.run(["node","-e",r"""
            const assert=require("node:assert/strict")
            const {parseArgs,retryAck}=require("./dashboard.cjs")
            const {localeWeeks}=require("./week-read.cjs")
            const day="2026-12-16",today="2026-12-17"
            const options=(date)=>parseArgs(["publish","weekly","--day",date],today)
            assert.equal(options(day).day,day)
            for(const date of [today,"2026-12-18","2026-02-30","2026-01-02","../secret",undefined])assert.throws(()=>options(date))
            assert.throws(()=>parseArgs(["read","--day",day],today))
            const original={day,id:"seo-loop-20261216-weekly",actions:[]}
            assert.equal(retryAck(original,[]),null)
            assert.equal(retryAck(original,[{...original,version:1,read:true,decisions:{}}]).changed,false)
            assert.throws(()=>retryAck(original,[{...original,title:"new",version:2}]))
            assert.throws(()=>retryAck({...original,rankings:[{}]},[]))
            const week="2026-12-07"
            const client={week:async key=>({storage:"database",weekStart:key,publications:[
                {id:"p",siteDomain:"flatkey.ai",status:"verified"},
                {id:"x",siteDomain:"flatkey.ai",status:"verified",deletedAt:day},
                {id:"y",siteDomain:"elsewhere.test",status:"verified"}
            ]})}
            ;(async()=>{
                const result=await localeWeeks(client,[week,week],today)
                assert.equal(result.length,1)
                assert.deepEqual(result[0].publications.map(p=>[p.id,p.weekStart]),[["p",week]])
                await assert.rejects(localeWeeks(client,["2026-12-21"],today))
                await assert.rejects(localeWeeks(client,["2026-12-15"],today))
            })().catch(err=>{console.error(err);process.exitCode=1})
        """],check=True,cwd=analyze.ROOT)

    def test_effective_schedule_never_uses_unsigned_membership(self):
        task={"id":"orig","language":"pt-BR","executionDate":"2026-12-28","dueDate":"2026-12-24",
              "releaseAllowed":False,"executionKind":"new"}
        period={"start":"2026-12-25","status":"completed","flatkeyTasks":[{"language":"en"}],
                "scheduledFlatkeyTasks":[task],"flatkeyPlan":{"policy":"locale-workdays-v1","releaseAllowed":False,
                "dates":["2026-12-28"],"items":[{"taskId":"orig","date":"2026-12-28","kind":"new"}]}}
        self.assertEqual(analyze.execution_tasks(period),[task])
        for diff in ({"status":"partial"},{"flatkeyPlan":None},{"scheduledFlatkeyTasks":[task,task]},
                     {"scheduledFlatkeyTasks":[dict(task,releaseAllowed=True)]}):
            self.assertEqual(analyze.execution_tasks(dict(period,**diff)),[])
        self.assertEqual(analyze.execution_tasks(dict(period,start="2026-12-11")),period["flatkeyTasks"])

    def test_planning_requires_english_or_spanish(self):
        items=[{"language":lang,"keyword":word} for lang,word in [
            ("en","LLM pricing"),("es-ES","precio de GPU"),("es-MX","costo de GPU"),
            ("pt-BR","preço"),("en","한국어"),("en","текст"),(None,"price")]]
        self.assertEqual(analyze.planned(items),items[:3])

    def test_language_ledger_uses_source_ids_and_versions(self):
        url="https://flatkey.ai/blog/article"
        es="https://flatkey.ai/es/blog/entrada"
        source=dict(id="pub",taskId="source",language="en-US",kind="source_blog",pageUrl=url,
                    contentVersion="article-v1",status="verified",publishedAt="2026-12-16T01:00:00Z")
        translation=dict(source,id="es",kind="translation",language="es",sourcePublicationId="pub",pageUrl=es)
        good=dict(translation,id="ja",kind="backfill_translation",language="ja-JP",pageUrl="https://flatkey.ai/ja/blog/test")
        actual=locales.family([source,translation,good],[])[url]["versions"]
        self.assertEqual(set(actual),{"en","es","ja"})
        for wrong in [{"status":"published"},{"taskId":"other"},{"sourcePublicationId":"other"},
                      {"contentVersion":None},{"pageUrl":url},{"language":"ru"}]:
            self.assertEqual(set(locales.family([source,{**translation,**wrong}],[])[url]["versions"]),{"en"})

    def test_source_correction_does_not_inherit_first_delivery(self):
        url="https://flatkey.ai/blog/demo"
        src=dict(id="first",taskId="t",language="en",kind="source_blog",pageUrl=url,
                 contentVersion="v1",status="verified",publishedAt="2026-12-16T01:00:00Z")
        child=dict(src,id="fr",kind="translation",language="fr",sourcePublicationId="first",
                   pageUrl="https://flatkey.ai/fr/blog/demo")
        fix=dict(src,id="new",kind="optimization",contentVersion="v2",publishedAt="2026-12-15T20:00:00-08:00")
        for sequence in [[fix],[src,child,fix],[fix,child,src]]:
            current=locales.family(sequence,[])[url]
            self.assertEqual(current["sourceId"],"new")
            self.assertEqual(set(current["versions"]),{"en"})
        revision=dict(fix,id="fr-fix",language="fr",pageUrl=child["pageUrl"])
        grouped=locales.family([src,child,revision],[])
        self.assertEqual(len(grouped),1)
        self.assertEqual(grouped[url]["versions"]["fr"]["id"],"fr-fix")

    def test_localized_landings_require_reciprocal_links(self):
        urls={language:"https://flatkey.ai/"+("" if language=="en" else language+"/")+"tools/demo"
              for language in locales.labels}
        pubs=[dict(id=k,taskId=k,language=k,kind="landing",pageUrl=u,contentVersion="v1-"+k,
                   status="verified",publishedAt="2026-12-16T01:00:00Z") for k,u in urls.items()]
        proof={u:dict(url=u,status=200,lang=k,canonical=u,h1=k,noindex=False,alternates=dict(urls))
               for k,u in urls.items()}
        rows=locales.family(pubs,[])
        locales.group_landings(rows,proof)
        self.assertEqual(list(rows),[urls["en"]])
        self.assertEqual(set(rows[urls["en"]]["versions"]),set(urls))
        proof[urls["fr"]]["alternates"]={}
        rows=locales.family(pubs,[])
        locales.group_landings(rows,proof)
        self.assertEqual(set(rows),{urls["fr"],urls["en"]})

    def test_soft_200_is_not_delivery(self):
        url="https://flatkey.ai/es/tools/example"
        item=dict(url=url,status=200,lang="es-ES",canonical=url,h1="Ejemplo",noindex=False)
        self.assertTrue(locales.live(url,"es",item))
        for wrong in [{"status":404},{"canonical":None},{"canonical":"https://flatkey.ai/"},{"h1":""},{"lang":"en"},{"noindex":True}]:
            self.assertFalse(locales.live(url,"es",{**item,**wrong}))

    def test_hotspots_are_paginated_without_clipping(self):
        inputs=dict(title="News",summary="Summary",window="Observed",sections=[],
                    actions=[dict(key=str(i),title="Article "+str(i),kind="News",reason="Evidence",next="Read") for i in range(154)])
        reports=dict(split_reports("2026-12-16","hotspot-12",inputs))
        self.assertEqual([len(x["actions"]) for x in reports.values()],[60,60,34])
        for stage in ["weekly-batches","weekly-part-2","weekly-candidates"]:
            with self.assertRaises(ValueError):dict(split_reports("2026-12-16",stage,inputs))
        inputs["actions"][-1]["key"]="1"
        with self.assertRaises(ValueError):dict(split_reports("2026-12-16","hotspot-12",inputs))

if __name__=="__main__":
    unittest.main()
