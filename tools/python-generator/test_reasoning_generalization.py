import unittest
from reasoning_cegis import certify,replay_avoid,blocker_moves
from natural_rules import initial

class GeneralizationTests(unittest.TestCase):
    def test_counterexample_replay_requires_exact_length(self):
        stage=dict(n=3,layers=[dict(holes=[[0,0]],blocks=[])],
                   ball=dict(z=0,p=[0,2]),waters=[],stones=[],winds=[])
        root=initial(stage)
        proof=certify(stage,"ice-vacancy",1000)
        self.assertEqual(proof["status"],"counterexample")
        path=proof["avoid"]["path"]
        self.assertFalse(replay_avoid(root,"ice-vacancy",path,len(path)+1))
        self.assertTrue(replay_avoid(root,"ice-vacancy",path,len(path)))
        again=certify(stage,"ice-vacancy",1000,[path])
        self.assertTrue(again["reused"])
        self.assertEqual(again["normal"]["depth"],proof["normal"]["depth"])
        self.assertEqual(again["avoid"]["expanded"],0)
    def test_blocker_must_be_actual_cause(self):
        good=initial(dict(n=4,layers=[dict(holes=[[3,0]],blocks=[dict(fixed=False,cells=[[1,3]])])],
                    ball=dict(z=0,p=[3,3]),waters=[],stones=[],winds=[]))
        from copy import deepcopy
        bad=deepcopy(good)
        bad["stones"]=[dict(z=0,p=[0,3],id=1)]
        self.assertTrue(any(x[:3]==(0,0,3) for x in blocker_moves(good,bad,"stones")))
        bad["stones"]=[]
        bad["layers"][0]["blocks"].append(dict(fixed=True,cells=[[0,3]]))
        self.assertFalse(blocker_moves(good,bad,"stones"))
if __name__=="__main__": unittest.main(verbosity=2)
