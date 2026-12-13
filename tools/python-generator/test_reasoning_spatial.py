import unittest
from reasoning_spatial import FAMILY,proposals,replay
from natural_rules import validate,initial,actions,apply

class SpatialTests(unittest.TestCase):
    def test_decode_all_template_families(self):
        for family in FAMILY:
            with self.subTest(family=family):
                rows=list(proposals(family,4,2,5))
                self.assertTrue(rows,"empty template domain")
                for stage,target in rows:
                    validate(stage)
                    self.assertFalse(stage["winds"])
                    result=replay(stage,target,family)
                    if result["status"] in ("local-effect-verified","partial-effect-verified"):
                        s=initial(stage)
                        for a in result["path"]:
                            self.assertIn(a,list(actions(s)))
                            s,_=apply(s,a)
                        self.assertFalse(s["failed"])
                        self.assertIn("shortest-necessity",result["unresolved"])
    def test_known_ice_local_effect(self):
        stage=dict(n=4,ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[],
                   layers=[dict(holes=[[2,2]],blocks=[dict(fixed=False,cells=[[2,2]]),
                       dict(fixed=True,ice=True,cells=[[2,3]])],caves=[])])
        result=replay(stage,(0,2),"ice-vacancy")
        self.assertEqual(result["status"],"local-effect-verified")
        self.assertEqual(len(result["path"]),2)
    def test_capture_example(self):
        stage=dict(n=4,ball=dict(z=0,p=[2,3]),waters=[dict(z=0,p=[3,3],id=1)],
                   stones=[],winds=[],layers=[dict(holes=[[2,2]],blocks=[
                       dict(fixed=False,cells=[[2,2]])],caves=[])])
        result=replay(stage,(0,2),"capture-vacancy")
        self.assertEqual(result["status"],"local-effect-verified")
if __name__=="__main__": unittest.main(verbosity=2)
