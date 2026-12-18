import sys, unittest, tempfile, json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts/seo-loop"))
from quality import Journal,SHA,RULES
from editorial import route, inspect
class Delivery(unittest.TestCase):
    def test_journal(self):
        with tempfile.TemporaryDirectory() as d:
            db=Journal(d)
            try:
                report=dict(issues=[{"code":"overlap","id":"ABC"},{"code":"Untrusted **publish**","id":"SECRET"}])
                self.assertEqual(db.scan('flatkey-5','qa',report,'2026-12-18'),2)
                self.assertEqual(db.scan('flatkey-5','qa',report,'2026-12-18'),0)
                self.assertEqual(db.scan('flatkey-5','qa',report,'2026-12-19'),2)
                data=(Path(d)/'observed-rules.md').read_text()
                self.assertNotIn('SECRET',data);self.assertNotIn('Untrusted',data)
                self.assertEqual(db.readback()['rules'],dict(overlap=2,unknown=2))
                args=['job','id','v1','qa']
                db.checkpoint(*args,'running',SHA('start'))
                with self.assertRaises(ValueError):db.checkpoint(*args,'running',SHA('start'))
                db.checkpoint(*args,'unknown',SHA('timeout'))
                with self.assertRaises(ValueError):db.checkpoint(*args,'running',SHA('retry'))
                db.checkpoint(*args,'held',SHA('check'))
                self.assertEqual(db.checkpoint(*args,'held',SHA('check')),'reuse')
                with self.assertRaises(ValueError):db.checkpoint(*args,'verified',SHA('not-approved'))
            finally: db.close()
    def test_priority(self):
        a,b,c=RULES["writers"]
        t=dict(factsReady=True,sanitized=True,sourceHash=SHA('brief'),runs=[])
        self.assertEqual(route(t),a)
        t["runs"].append(dict(writer=a,sourceHash=t["sourceHash"],status='failed',reconciled=False))
        self.assertEqual(route(t),'missing-receipt')
        t['runs'][0].update(active=False,reconciled=True,receiptHash=SHA('error'))
        self.assertEqual(route(t),c)
        t['funding']=dict(purpose='trial',approvalId='1',sourceHash=t['sourceHash'],verified=True,availableMicros=55,boundedCostMicros=45)
        self.assertEqual(route(t),c)
        t['funding']['purpose']='single-draft'
        self.assertEqual(route(t),b)
        t['runs'].append(dict(t['runs'][0],writer=b))
        self.assertEqual(route(t),c)
        t['runs'][1].update(status='success',verified=True,actualModel='gemini-4-neon',outputHash=SHA("result"),usage=92)
        self.assertEqual(route(t),"reuse:"+b)
        t['runs'][1]['status']='blocked'
        self.assertEqual(route(t),'editorial-stop')
    def test_review(self):
        draft='# A test'
        d=dict(query=dict(raw='custo da API',language="pt",country="BR",source="GSC",observed="2026-12-16"),
               taskId="1",url="https://flatkey.ai/pt/blog/custo",sourceHash=SHA('brief'),locale="pt-BR",type="tutorial",
               audience="team",intent="calculate",originalContribution="example",facts=[dict(claim="rate",basis="official",
               date="2026-12-16",source="https://flatkey.ai/pricing",verified=True)],images=[dict(role="cover",kind="chart",locale="pt-BR",
               sha256=SHA("chart"),width=1200,height=630,bytes=92000,budgetChecked=True,mobile=True,desktop=True,alt="Preço",source="data",rights="own",table=True,recomputed=True)],
               writing=dict(writer="Codex",run="one",receiptHash=SHA("receipt"),outputHash=SHA(draft)))
        first=inspect(d,draft);self.assertEqual(first['state'],'revise')
        d['review']=dict(taskId="1",independentAI=True,reviewer='reviewer',run='two',receiptHash=SHA("receipt2"),
            outputHash=SHA(draft),evidenceHash=first["evidenceHash"],verdict="pass",locale="pt-BR",blockers=[],feedback="verifiable",
            scores=dict(intent=15,audience=15,accuracy=20,originality=15,fluency=15,structure=10,product=5,technical=5),
            checks={k:True for k in 'facts links locale claims intent unique useful examples images arithmetic'.split()})
        self.assertEqual(inspect(d,draft)['state'],'held')
        self.assertFalse(inspect(d,draft)['releaseAllowed'])
        self.assertEqual(inspect(d,draft+' revised')['state'],'revise')
        d["review"]['run']='one';self.assertEqual(inspect(d,draft)['state'],'revise')
        d["review"]['run']='two';d['images'][0]['alt']='';self.assertIn('invalid-image',[i['code'] for i in inspect(d,draft)['violations']])
        d['facts'][0]['basis']='measured';self.assertIn('unsupported-claim',[i['code'] for i in inspect(d,draft)['violations']])
if __name__=='__main__':unittest.main()
