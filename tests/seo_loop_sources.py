"""Offline checks for source identity, language rollouts and result batching."""
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"/"seo-loop"))
import analyze
import locales
from record import split_reports

class LoopTest(unittest.TestCase):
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
        inputs["actions"][-1]["key"]="1"
        with self.assertRaises(ValueError):dict(split_reports("2026-12-16","hotspot-12",inputs))

if __name__=="__main__":
    unittest.main()
