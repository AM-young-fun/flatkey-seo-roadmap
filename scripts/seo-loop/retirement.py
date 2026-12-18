"""Offline redirect and rollback checks. No deploy, CMS or network operations."""
from urllib.parse import urlsplit,urljoin
from pathlib import Path
import re,json,sys
def locale(url):
    p=urlsplit(url or '')
    m=re.fullmatch(r'/(?:([a-z]{2})/)?blog/([a-z0-9]+(?:-[a-z0-9]+)*)',p.path)
    if p.scheme!='https' or p.netloc!='flatkey.ai' or p.query or p.fragment or not m or m[1]=='en':return None
    return m[1] or 'en'
def valid_hop(row):
    src,dst=row.get('old'),row.get('target')
    return bool(src!=dst and locale(src) and locale(src)==locale(dst)==row.get('language')
                and row.get('status')==301 and urljoin(src,row.get('location') or '')==dst and row.get('final')==200
                and row.get('canonical')==dst and row.get('sameVersion') is True)
def preflight(plan,known):
    errors=[]
    for field in ('cmsId','old','oldHash','firstPublished','sourceBackup','redirectBackup','originalLinks','version','review'):
        if not plan.get(field):errors.append('missing:'+field)
    for k in ('indexedChecked','internalLinksChecked','complete180','intentChecked','externalLinksChecked',
              'conversionsChecked','noProtectedDemand','noPendingWork','backupsVerified','rollbackRehearsed'):
        if plan.get(k) is not True:errors.append('unchecked:'+k)
    old=plan.get('old');target=plan.get('target')
    if not locale(old) or old in known or old in known.values():errors.append('protected-source')
    if target:
        if not valid_hop(plan) or target in known or not plan.get('uniqueContentPreserved'):errors.append('unsafe-redirect')
        if not plan.get('indexable') or plan.get('targetInSitemap') is not True:errors.append('target-unverified')
    elif plan.get('status') not in (404,410) or plan.get('noEquivalent') is not True:errors.append('no-removal-evidence')
    for k in ('sourceRemovedFromSitemap','hreflangUpdated','linksUpdated','desktop','mobile'):
        if plan.get(k) is not True:errors.append('unchecked:'+k)
    if not old or plan.get("stage")!="https://staging-website.flatkey.ai"+urlsplit(old).path:errors.append("stage-mismatch")
    return {'decision':'hold' if errors else 'user-review','errors':errors,'execute':False}
def rehearse(saved,old,target):
    routes=dict(saved)
    if old in saved or target in saved or old in saved.values() or not locale(old) or locale(old)!=locale(target) or old==target:
        raise ValueError("would chain, overwrite, or cross locales")
    routes[old]=target
    if routes[old]!=target or routes[old] in routes:raise ValueError("unexpected redirect")
    routes.pop(old)
    return routes==saved
if __name__=="__main__":
    d=json.loads(Path(sys.argv[1]).read_text())
    rows=d["rows"]
    routes={i["old"]:i["target"] for i in rows}
    if not rows or len(rows)!=d["expected"] or len(routes)!=len(rows) or any(not valid_hop(x) or x['target'] in routes for x in rows):sys.exit("inspect historical redirects")
    print(json.dumps({"verified":len(rows),"rollbackMapRehearsal":rehearse(routes,"https://flatkey.ai/blog/fixture-before","https://flatkey.ai/blog/fixture-after"),"newRedirects":0}))
