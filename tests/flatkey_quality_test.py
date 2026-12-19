import sys, unittest, tempfile, json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts/seo-loop"))
from quality import Journal,SHA,RULES
from editorial import route, inspect
class Delivery(unittest.TestCase):
    def test_empty_sync_is_a_recorded_gap(self):
        import subprocess, shutil
        with tempfile.TemporaryDirectory() as d:
            scripts=Path(d)/'scripts'/'seo-loop'
            scripts.mkdir(parents=True)
            for name in ('quality.py','editorial-rules.json'):
                shutil.copy(Path(__file__).resolve().parents[1]/'scripts'/'seo-loop'/name, scripts/name)
            for _ in range(2):
                result=json.loads(subprocess.check_output([sys.executable,'-B',str(scripts/'quality.py'),'sync','--day','2026-12-19']))
                self.assertEqual(result['sourceStatus'],'missing')
                self.assertEqual(result['rules'],{'empty-workday':1})
            self.assertFalse((Path(d)/'.local'/'seo-rank-loop'/'data').exists())

    def test_private_draft_projection(self):
        from library_drafts import index_draft
        order={"taskId":"original","query":{"raw":"GPU para inferência","language":"pt-BR","country":"BR"},
               "locale":"pt-BR","url":"https://flatkey.ai/pt/blog/gpu","intent":"Choose a GPU", "private":"exclude"}
        result=dict(state="revise",releaseAllowed=False,outputHash=SHA("content"),evidenceHash=SHA("facts"),violations=[{"code":"unreviewed"}])
        with tempfile.TemporaryDirectory() as d:
            path=index_draft(order,result,d)
            self.assertEqual(index_draft(order,result,d),path)
            saved=json.loads(path.read_text())
            self.assertEqual(saved["state"],"pending")
            self.assertEqual(saved["query"],"GPU para inferência")
            self.assertNotIn("private",saved)
            self.assertEqual(path.stat().st_mode & 0o777,0o600)
            self.assertIsNone(index_draft(order,{**result,"violations":[{"code":"wrong-market"}]},d))
            self.assertIsNone(index_draft(order,{**result,"releaseAllowed":True},d))
            reviewed=index_draft({**order,"review":{"receiptHash":SHA("review")}},dict(result,state="held",violations=[]),d)
            self.assertNotEqual(path,reviewed)
            self.assertFalse(json.loads(reviewed.read_text())["releaseAllowed"])
            self.assertEqual(json.loads(reviewed.read_text())["state"],"held")
            self.assertEqual(len(list(Path(d).glob("*.json"))),2)
            path.write_text("{}")
            with self.assertRaises(ValueError): index_draft(order,result,d)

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
    def test_route_order_and_paid_scope(self):
        codex,claude,neon=RULES["writers"]
        self.assertEqual([codex,claude,neon],["Codex","claude-opus-5","flatkey:gemini-4-neon"])
        t=dict(taskId='scoped',factsReady=True,sanitized=True,sourceHash=SHA('brief'),runs=[])
        self.assertEqual(route(t),codex)
        self.assertEqual(route(dict(t,startAt=claude)),claude)
        a=dict(taskId='scoped',writer=codex,sourceHash=t['sourceHash'],status='failed',active=False,reconciled=True,receiptHash=SHA('error'))
        t["runs"]=[a]
        self.assertEqual(route(t),claude)
        for change in [dict(active=True),dict(reconciled=False),dict(status='unknown'),dict(receiptHash=''),dict(billingState='unknown')]:
            self.assertEqual(route(dict(t,runs=[dict(a,**change)])),'missing-receipt')
        b=dict(a,writer=claude,status='unavailable')
        t['runs'].append(b)
        self.assertEqual(route(t),'funding-required')
        t['funding']=dict(taskId='scoped',model='gemini-4-neon',purpose='trial',approvalId='1',sourceHash=t['sourceHash'],verified=True,availableMicros=55,boundedCostMicros=45)
        self.assertEqual(route(t),'funding-required')
        t['funding']['purpose']='single-draft'
        self.assertEqual(route(t),neon)
        self.assertEqual(route(dict(t,runs=[b],startAt=claude)),neon)
        self.assertEqual(route(dict(t,runs=[a,a,b])),'duplicate-attempt')
        for attr in [dict(model=None),dict(taskId=None),dict(approvalId=" "),dict(model="other"),dict(availableMicros=0),dict(boundedCostMicros=-1),dict(sourceHash=SHA('other'))]:
            self.assertEqual(route(dict(t,funding={**t["funding"],**attr})),'funding-required')
        success=dict(b,status="success",actualModel=claude,offlineCheck=True,outputHash=SHA("a"),verified=True)
        self.assertEqual(route(dict(t,runs=[success])),'reuse:'+claude)
        self.assertEqual(route(dict(t,runs=[dict(success,offlineCheck=False)])),'missing-receipt')
        c=dict(a,writer=neon,status='success',verified=True,actualModel='gemini-4-neon',outputHash=SHA("result"),
               via="flatkey-cli",run="test-run",billingState="settled",finish="stop",usage={"prompt_tokens":23,"completion_tokens":92})
        self.assertEqual(route(dict(t,runs=[c])),'reuse:'+neon)
        for change in (dict(run=None), dict(usage={"count":12}), dict(billingState=None), dict(billingState="pending")):
            self.assertEqual(route(dict(t,runs=[dict(c,**change)])), "missing-receipt")
        self.assertEqual(route(dict(t,runs=[c,success])),'duplicate-attempt')
        self.assertEqual(route(dict(t,runs=[dict(c,status='blocked')])),'editorial-stop')
        self.assertEqual(route(dict(t,runs=[dict(c,status='truncated')])),'providers-exhausted')
        self.assertEqual(route(dict(t,runs=[dict(c,actualModel='other')])),'missing-receipt')
        self.assertEqual(route(dict(t,runs=[dict(c,finish='length')])),'missing-receipt')
        self.assertEqual(route(dict(t,runs=[dict(c,via='curl')])),'missing-receipt')
        self.assertEqual(route(dict(t,runs=[dict(success,writer=codex)])),'reuse:'+codex)
        self.assertEqual(route(dict(t,sanitized=False)),'missing-data')
        self.assertEqual(route(dict(t,factsReady=False)),'missing-data')
    def test_all_ai_stages_use_only_exact_grants_and_never_repeat_a_completed_stage(self):
        from ai_router import CODEX,CLAUDE,NEON,PURPOSES
        for stage,purpose in PURPOSES.items():
            order=dict(stage=stage,sourceHash=SHA(stage),taskId="one",factsReady=True,sanitized=True,
                       outputHash=SHA('article'),evidenceHash=SHA("facts"),writingRun="one",runs=[])
            self.assertEqual(route(order),CODEX)
            order['runs'].append(dict(stage=stage,sourceHash=SHA(stage),taskId="one",writer=CODEX,
                                      status="failed",active=False,reconciled=True,receiptHash=SHA('error')))
            self.assertEqual(route(order),CLAUDE)
            order["runs"].append(dict(order["runs"][0],writer=CLAUDE))
            self.assertEqual(route(order),"funding-required")
            order['funding']=dict(model="gemini-4-neon",purpose=purpose,taskId="one",sourceHash=SHA(stage),
                                  verified=True,approvalId='grant-1',boundedCostMicros=500,availableMicros=800)
            self.assertEqual(route(order),NEON)
            for attr in (dict(approvalId=""),dict(purpose='trial'),dict(taskId="two"),dict(sourceHash=SHA('old'))):
                self.assertEqual(route(dict(order,funding={**order["funding"],**attr})),"funding-required")
            for previous in (None,[None],[{}],[dict(order["runs"][0],billingState="unchecked")]):
                self.assertEqual(route(dict(order,runs=previous)),"missing-receipt")

    def test_review_routing_is_independent(self):
        t=dict(factsReady=True,sanitized=True,sourceHash=SHA('brief'),stage="review",
               outputHash=SHA("article"),evidenceHash=SHA('facts'),writingRun="01",runs=[])
        entry=dict(writer="Codex",sourceHash=t["sourceHash"],stage="review",status="success",verified=True,
                   outputHash=SHA("review"),active=False,reconciled=True,receiptHash=SHA('response'),independentAI=True,
                   run="01",articleHash=t["outputHash"],evidenceHash=t["evidenceHash"])
        self.assertEqual(route(dict(t,runs=[entry])),"unreviewed")
        self.assertEqual(route(dict(t,runs=[dict(entry,run="02",articleHash=SHA("before"))])),"unreviewed")
        self.assertEqual(route(dict(t,runs=[dict(entry,run="02")])),"reuse:Codex")
        self.assertEqual(route(dict(t,runs=[dict(entry,stage="draft")])),"Codex")
        self.assertEqual(route(dict(t,writingRun=None)),"missing-data")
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
