"""Private, read-only launch and article-gap audit. No calls to CMS, generation, or publication."""
from __future__ import annotations
import hashlib, json, re, unicodedata
from collections import defaultdict, Counter
from pathlib import Path
from urllib.parse import urlsplit

LANGUAGES={'en':'en','es':'es-ES','pt':'pt-BR'}
REQUIRED=('rival','predecessor','alternative','best-of','tutorial','troubleshooting',
          'review','pricing','use-case','glossary','template')
PROOF={
 'rival':'matched tasks, exact competing model IDs, consistent test criteria and limitations',
 'predecessor':'verified prior model ID, compatible parameters, migration changes and rollback',
 'alternative':'the actual switching constraint, viable routes and trade-offs',
 'best-of':'a candidate set, explicit inclusion criteria, reproducible scoring and exceptions',
 'tutorial':'working access, exact endpoint or UI, a minimal reproducible request and expected result',
 'troubleshooting':'an observed error or documented limitation, a safe reproduction and verified fix',
 'review':'a reproducible benchmark or clearly attributed reliable results with versions and dates',
 'pricing':'dated billing terms, units, an example and checked arithmetic',
 'use-case':'a specific audience, inputs, acceptance criteria, outcome and failure path',
 'glossary':'a distinct term that readers ask about, with a useful example',
 'template':'a complete reusable prompt, replaceable fields and a verified example'
}
def key(s):
    return re.sub(r'[^a-z0-9]+',' ',unicodedata.normalize('NFKD',s.casefold()).encode('ascii','ignore').decode()).strip()
def exact(term,text):
    a,b=key(term),key(text)
    if not a or not b:return False
    # Version segments are significant. Sonnet 5.5 is not evidence for Sonnet 5.
    return bool(re.search(r'(?:^| )'+re.escape(a)+(r'(?! [0-9])' if a[-1].isdigit() else '')+r'(?: |$)',b))
def digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def infer(raw):
    text=' '+key(raw)+' '
    for family,expression in [
        ('comparison',r'\b(vs|versus|comparacion|comparacao|compared|comparativo|ou|frente a)\b'),
        ('alternative',r'\b(alternatives?|alternativas?)\b'),
        ('best-of',r'\b(best|mejores|melhores|top [0-9]+)\b'),
        ('template',r'\b(templates?|plantillas?|modelos de prompt|prompts)\b'),
        ('troubleshooting',r'\b(troubleshoot\w*|4[0-9]{2}|errors?|erro|fix\w*|solucionar)\b'),
        ('pricing',r'\b(precios?|precos?|pricing|costs?|custos?|costes?)\b'),
        ('review',r'\b(benchmarks?|review|analise|resena)\b'),
        ('glossary',r'\b(what is|que es|o que e)\b'),
        ('tutorial',r'\b(how to|como|step by step|tutorial)\b')]:
        if re.search(expression,text):return family
    return 'unclassified'
def coverage(posts,evidence,models,reviewed):
    families=defaultdict(list)
    index={}
    for post in posts:
        u=urlsplit(post['url'])
        if post.get('inSitemap') and u.scheme=='https' and u.netloc=='flatkey.ai' and '/blog/' in u.path:
            families[post['slug']].append(post)
            index[post['url']]=post
    assignments={}
    totals=Counter()
    changed=[]
    for slug,group in families.items():
        p=next((x for x in group if x['language']=='en'),group[0])
        tag=reviewed.get(slug,{})
        if tag.get('hash')==p['bodySha256'] and tag.get('title')==p['title']:
            label=tag['type']
        else:
            label=infer(p['title'])
            changed.append(slug)
        assignments[slug]=label
        totals[label]+=1
    signals=[s for s in evidence.get('signals',[]) if s.get('blogPageLanguage') in LANGUAGES and
             LANGUAGES[s['blogPageLanguage']]==s.get('queryLanguage') and
             s.get('country')=={'en':'US','es':'ES','pt':'BR'}[s['blogPageLanguage']]]
    rows=[]
    for mid,details in sorted(models.items()):
        aliases=[mid]+details.get('aliases',[])
        not_aliases=details.get('exclude',[])
        def matches(s):
            return any(exact(a,s) for a in aliases) and not any(exact(a,s) for a in not_aliases)
        for locale,lang in LANGUAGES.items():
            selected=[x for x in index.values() if x['language']==locale and (matches(x['title']) or matches(x['slug']))]
            if not details.get('watch',False) and not selected:continue
            local=[x for x in signals if x['blogPageLanguage']==locale and matches(x['query'])]
            reserved=[x for x in evidence.get('orders',[]) if x.get('language')==lang and
                      x.get('status') not in ('verified','cancelled','deleted') and
                      (matches(x.get('keyword') or '') or matches(x.get('pageUrl') or ''))]
            for need in REQUIRED:
                peer=details.get(need)
                found=[]
                for page in selected:
                    label=assignments[page['slug']]
                    if need in ('rival','predecessor'):
                        if not peer or label!='comparison' or not (exact(peer,page['title']) or exact(peer,page['slug'])):continue
                    elif label!=need:continue
                    found.append(page['url'])
                terms=[x for x in local if (infer(x['query'])==need or
                    (need in ('rival','predecessor') and peer and exact(peer,x['query']))) ]
                pending=[x['id'] for x in reserved if infer(x.get('keyword') or '')==need or
                    (need in ('rival','predecessor') and peer and exact(peer,x.get('keyword') or ''))]
                state=('check-existing' if found else 'check-order' if pending else
                       'select-peer' if need in ('rival','predecessor') and not peer else
                       'research' if terms else 'verify-local-demand')
                rows.append(dict(model=mid,peer=peer,locale=lang,type=need,status=state,urls=sorted(found),
                    candidateSlugs=sorted(x['slug'] for x in selected),orders=pending,
                    rawQueries=[dict(query=s['query'],language=s['queryLanguage'],country=s['country'],
                        impressions=s.get('impressions'),url=s.get('url')) for s in terms],
                    proof=PROOF[need]))
    return dict(groups=len(families),urls=len(index),types=dict(totals),pendingClassification=sorted(changed),
        matrix=rows,window=[evidence.get('start'),evidence.get('end')],releaseAllowed=False)

def collect(day,loop,journal,atomic):
    """Use the latest dated inventory up to the requested day. A missing source is never a zero."""
    folder=loop/'quality'
    dated=loop/'data'/day
    label=folder/'article-tags.json'
    source=dated/'blog-search-evidence.json'
    intake=dated/'model-launch'/'plan.json'
    if not source.is_file():return
    snapshots=sorted(x for x in loop.parent.glob('flatkey-blog-deduplication-*/daily/*/cms-inventory.json')
                     if x.parent.name<=day and not x.is_symlink())
    if not snapshots:
        journal.scan('flatkey-5','topic-mix',{'violations':[{'code':'missing-data','id':'cms-inventory'}]},day)
        return
    selected=max(snapshots,key=lambda x:x.parent.name)
    def read(f):return json.loads(f.read_bytes())
    annotated=read(label) if label.is_file() else {'models':{},'reviewed':{}}
    models=dict(annotated['models'])
    if intake.is_file():
        for r in read(intake).get('candidates',[]):
            if re.fullmatch('[A-Za-z0-9_.-]{1,100}',r.get('id') or ''):models.setdefault(r['id'],{'watch':True})
    result=coverage(read(selected),read(source),models,annotated['reviewed'])
    result['inventoryDay']=selected.parent.name
    result['inputs']={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in (label,source,selected,intake) if f.is_file()}
    findings=[]
    if result['inventoryDay']!=day: findings.append({'code':'missing-data','id':'inventory-'+day})
    for row in result['matrix']:
        if row['status'] not in ('check-existing','check-order'):
            findings.append({'code':'topic-gap','id':digest([row['model'],row['locale'],row['type'],row['status']])})
    for slug in result['pendingClassification']:
        findings.append({'code':'topic-unchecked','id':digest(slug)})
    atomic(folder/('coverage-'+day+'.json'),json.dumps(result,ensure_ascii=False,sort_keys=True))
    journal.scan('flatkey-5','topic-mix',{'violations':findings},day)
    return result
