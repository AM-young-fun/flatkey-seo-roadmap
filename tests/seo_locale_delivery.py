"""Exact delivery handoffs and offline evidence boundaries."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts/seo-loop"))
import locales as m

def sample():
    pubs=[]
    for lang in m.labels:
        url="https://flatkey.ai/"+("" if lang=="en" else lang+"/")+"blog/example"
        version="version-"+lang
        pub=dict(id="p-"+lang,language=lang,contentVersion=version,taskId="t",siteDomain="flatkey.ai",
                 runId="run",status="verified",pageUrl=url,kind="optimization" if lang=="en" else "translation",
                 weekStart="2026-12-14",publishedAt="2026-12-14T12:00:00Z",sourcePublicationId=None if lang=="en" else "old")
        pubs.append(pub)
    items=copy.deepcopy(pubs)
    for entry in items:
        entry["automaticWrite"]=dict(sourceId="cms-"+entry["language"],contentVersion=entry["contentVersion"])
        entry["liveCheck"]=dict(httpStatus=200,canonicalUrl=entry["pageUrl"],language=entry["language"],
                                contentVersion=entry["contentVersion"],linksChecked=True,contentMatched=True)
    receipt=dict(taskId="t",contentVersion="version-en",runId="run",publications=items)
    weekly=dict(buckets=[dict(weekStart="2026-12-14")],publications=pubs)
    rows,_=m.reconcile(weekly,[],{})
    return rows,pubs,receipt

class Delivery(unittest.TestCase):
    def test_complete_handoff_requires_exact_published_versions(self):
        rows,pubs,receipt=sample()
        row=rows[pubs[0]["pageUrl"]]
        self.assertEqual(set(row["versions"]),{"en"})
        m.bind_deliveries(rows,pubs,[("delivery",receipt)])
        self.assertEqual(set(row["versions"]),set(m.labels))
        self.assertEqual(row["versions"]["es"]["cmsId"],"cms-es")

    def test_mismatches_keep_source_open(self):
        for mutation in [
            lambda a,b:b["publications"].pop(),
            lambda a,b:a[1].update(contentVersion="new"),
            lambda a,b:a[1].update(taskId="other"),
            lambda a,b:a[1].update(cmsId="different"),
            lambda a,b:b["publications"][1]["liveCheck"].update(linksChecked=False),
            lambda a,b:b["publications"][1]["automaticWrite"].update(sourceId="cms-en"),
            lambda a,b:b.update(runId="other"),
            lambda a,b:b.update(contentVersion="old"),
        ]:
            rows,pubs,receipt=sample()
            mutation(pubs,receipt)
            m.bind_deliveries(rows,pubs,[("delivery",receipt)])
            self.assertEqual(set(rows[pubs[0]["pageUrl"]]["versions"]),{"en"})

    def test_cross_week_translation_for_current_source_and_unverified_variant(self):
        _,pubs,_=sample()
        src=pubs[0]
        es=dict(pubs[1],weekStart="2026-12-07",sourcePublicationId=src["id"])
        weekly=dict(buckets=[dict(weekStart=src["weekStart"])],publications=[src])
        old={src["pageUrl"]:dict(sourceId=src["id"],sourceWeeks=[es["weekStart"]],versions={})}
        new,_=m.reconcile(weekly,[],old,lambda keys:[dict(weekStart=es["weekStart"],publications=[es])])
        self.assertEqual(set(new[src["pageUrl"]]["versions"]),{"en","es"})
        a,b=dict(src,kind="landing"),dict(es,kind="landing",status="published")
        rows=m.family([a,b],[])
        proof={r["pageUrl"]:dict(url=r["pageUrl"],lang=r["language"],status=200,h1="X",noindex=False,
                    canonical=r["pageUrl"],alternates={"en":src["pageUrl"],"es":es["pageUrl"]}) for r in (a,b)}
        m.group_landings(rows,proof)
        self.assertEqual(len(rows),2)

    def test_missing_url_is_not_missing_translation(self):
        rows,pubs,_=sample()
        u=pubs[0]["pageUrl"]
        alt={p["language"]:p["pageUrl"] for p in pubs}
        proof={u:dict(url=u,lang="en",status=200,h1="X",noindex=False,canonical=u,alternates=alt),
               alt["es"]:dict(url=alt["es"],status=404)}
        row=rows[u]
        row["previousVersions"]={"ja":{"id":"old"}}
        states=m.classify(row,proof,{alt["pt"]})
        for lang,expected in [("en","verified"),("es","url_missing"),("ja","prior_version"),
                              ("fr","unconfirmed"),("pt","listed_only")]:
            self.assertEqual(states[lang]["state"],expected)

if __name__=="__main__":unittest.main()
