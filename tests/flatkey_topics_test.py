import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts/seo-loop"))
from topic_coverage import coverage,exact,infer
class TopicAudit(unittest.TestCase):
    def test_version(self):
        self.assertTrue(exact("claude-sonnet-5","Claude Sonnet 5 review"))
        self.assertFalse(exact("claude-sonnet-5","Claude Sonnet 5.5 review"))
        self.assertEqual(infer("LM Studio ou Ollama"),"comparison")
        self.assertEqual(infer("¿Cuál es la mejor alternativa a OpenRouter?"),"alternative")
    def test_variants(self):
        post=dict(language="en",slug="test",title="GPT 6.3 Astra vs Claude Sonnet 5",
            inSitemap=True,url="https://flatkey.ai/blog/test",bodySha256='a'*64)
        query=dict(country="US",blogPageLanguage="en",queryLanguage="en",query=post['title'])
        models={"gpt-6.3-astra":dict(watch=True,rival="Claude Sonnet 5",predecessor="GPT 6.2 Astra")}
        sample=coverage([post],{"signals":[query,dict(query,queryLanguage=None)]},models,{})
        self.assertFalse(sample["releaseAllowed"])
        self.assertEqual(len(sample["matrix"]),33)
        self.assertEqual(sample["pendingClassification"],["test"])
        self.assertEqual(sample['matrix'][0]['status'],'check-existing')
        self.assertEqual(len(sample['matrix'][0]['rawQueries']),1)
        self.assertFalse(sample['matrix'][1]['urls'])
        self.assertFalse(sample['matrix'][11]['rawQueries'])
        self.assertEqual(len(coverage([post],{},models,{'test':dict(title=post['title'],hash='a'*64,type="comparison")})["pendingClassification"]),0)
if __name__=="__main__":unittest.main()