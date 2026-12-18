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
    def test_reader_contract(self):
        from reader_check import validate_reader_answers
        answers = [dict(label="item "+str(i),answer="Distinct capability "+str(i)+".") for i in range(5)]
        lines = "\n".join(x["answer"] for x in answers)
        def check(title, body=lines, **extra):
            evidence = dict(title=title, searchNeed="Compare five options",
                promises=[dict(promise="Coverage",answer=answers[0]["answer"])],
                questions=[dict(question="Which one?",answer=answers[1]["answer"])],
                contribution=dict(kind="procedure",decision="Choose",answer=answers[0]["answer"],factIndexes=[0]))
            evidence.update(extra)
            errors=set()
            validate_reader_answers(dict(readerAnswers=evidence,facts=[dict(verified=True)]),
                                    "# "+title+"\n"+body,lambda ok,reason: None if ok else errors.add(reason))
            return errors
        for title in ("Top 5 API gateways", "5 best tools", "Las 5 mejores alternativas",
                      "Os 5 melhores modelos", "Cómo configurar la API en 5 pasos", "Uma API em 5 passos"):
            self.assertEqual(check(title,items=answers),set())
            self.assertIn("title-contract",check(title,items=answers[:2]))
            self.assertIn("title-contract",check(title,items=answers,listCount=2))
            self.assertIn("title-contract",check(title,items=answers[:4]+answers[:1]))
            self.assertIn("title-contract",check(title,"\n".join(lines.splitlines()[:2]),items=answers))
        for title in ("2026 GPU pricing", "6.3 Astra vs 6.2 Astra", "Claude Sonnet 5 vs Gemini",
                      "32 GB de VRAM", "GPU para inferencia", "5 million tokens per month"):
            self.assertEqual(check(title),set())
        for blocked in ("### Distinct capability 1.", "    Distinct capability 1.",
                        "~~~python\nDistinct capability 1.\n~~~~", "\x60\x60\x60text\nDistinct capability 1.\n\x60\x60\x60",
                        "<!--\nDistinct capability 1.\n-->", "![Distinct capability 1.](image.webp)"):
            self.assertIn("buyer-gap",check("Model choices",answers[0]["answer"]+"\n"+blocked))
        self.assertIn("wrong-format",check("API",lines+"\n~~~not closed"))
        self.assertNotIn("editor-fields",check("API",lines+"\n~~~yaml\nmeta_title: example\n~~~~"))
        self.assertIn("editor-fields",check("API",lines+"\nmeta_title: leaked"))
        self.assertIn("no-new-evidence",check("API",contribution=dict(kind="procedure",decision="Choose",answer=answers[0]["answer"],factIndexes=[True])))
    def test_review(self):
        draft='# A test\n\nAn example costs 10 units.\nUse the lower price when quality is equal.'
        d=dict(query=dict(raw='custo da API',language="pt",country="BR",source="GSC",observed="2026-12-16"),
               taskId="1",url="https://flatkey.ai/pt/blog/custo",sourceHash=SHA('brief'),locale="pt-BR",type="tutorial",
               audience="team",intent="calculate",originalContribution="example",facts=[dict(claim="rate",basis="official",
               date="2026-12-16",source="https://flatkey.ai/pricing",verified=True)],images=[dict(role="cover",kind="chart",locale="pt-BR",
               sha256=SHA("chart"),width=1200,height=630,bytes=92000,budgetChecked=True,mobile=True,desktop=True,alt="Preço",source="data",rights="own",table=True,recomputed=True)],
               readerAnswers=dict(title="A test",searchNeed="Calculate the price",promises=[dict(promise="Explain cost",answer="An example costs 10 units.")],
                  questions=[dict(question="What should I use?",answer="Use the lower price when quality is equal.")],
                  contribution=dict(kind="worked-example",decision="Compare",answer="An example costs 10 units.",factIndexes=[0])),
               writing=dict(writer="Codex",run="one",receiptHash=SHA("receipt"),outputHash=SHA(draft)))
        first=inspect(d,draft);self.assertEqual(first['state'],'revise')
        d['review']=dict(taskId="1",independentAI=True,reviewer='reviewer',run='two',receiptHash=SHA("receipt2"),
            outputHash=SHA(draft),evidenceHash=first["evidenceHash"],verdict="pass",locale="pt-BR",blockers=[],feedback="verifiable",
            scores=dict(intent=15,audience=15,accuracy=20,originality=15,fluency=15,structure=10,product=5,technical=5),
            checks={k:True for k in 'facts links locale claims intent unique useful examples images arithmetic queryFit titlePromises buyerQuestions addedValue'.split()})
        self.assertEqual(inspect(d,draft)['state'],'held')
        self.assertFalse(inspect(d,draft)['releaseAllowed'])
        d["review"]["checks"]["buyerQuestions"]=False
        self.assertEqual(inspect(d,draft)["state"],"revise")
        d["review"]["checks"]["buyerQuestions"]=True
        def codes(text=draft):return {i["code"]for i in inspect(d,text)["violations"]}
        reader=d["readerAnswers"]
        self.assertIn("title-contract",codes(draft.replace("A test","5 best tools")))
        self.assertIn("editor-fields",codes(draft+"\ncanonical_url: leaked"))
        self.assertNotIn("editor-fields",codes(draft+"\n```yaml\ncanonical_url: sample\n```"))
        self.assertIn("buyer-gap",codes(draft.split("Use the")[0]+"<!-- Use the lower price when quality is equal. -->"))
        reader["contribution"].update(kind="measured")
        self.assertIn("no-new-evidence",codes())
        reader["contribution"].update(kind="worked-example")
        reader["promises"][0]["answer"]="A test"
        self.assertIn("title-contract",codes())
        reader["promises"][0]["answer"]="An example costs 10 units."
        self.assertEqual(inspect(d,draft)['state'],'held')
        self.assertEqual(inspect(d,draft+' revised')['state'],'revise')
        d["review"]['run']='one';self.assertEqual(inspect(d,draft)['state'],'revise')
        d["review"]['run']='two';d['images'][0]['alt']='';self.assertIn('invalid-image',[i['code'] for i in inspect(d,draft)['violations']])
        d['facts'][0]['basis']='measured';self.assertIn('unsupported-claim',[i['code'] for i in inspect(d,draft)['violations']])
if __name__=='__main__':unittest.main()
