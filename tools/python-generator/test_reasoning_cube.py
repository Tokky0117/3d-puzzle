import unittest
from reasoning_cube import generalize,footprint,relaxed_lower,assignment_from_clause
from reasoning_cegis import certify
from vendor.reasoning_cegis import CandidateStream

class CubeTests(unittest.TestCase):
    def test_partial_assignment(self):
        stream=CandidateStream("a. {b;c}. #show a/0. #show b/0. #show c/0.",{}, {("a",0),("b",0),("c",0)})
        self.assertIsNotNone(stream.next())
        with self.assertRaises(ValueError): stream.record("accepted",["a"])
        with self.assertRaises(ValueError): stream.record("rejected",["not a"])
        stream.record("rejected",["a"])
        self.assertIsNone(stream.next())
    def test_shortcut_footprint(self):
        # Clockwise rotation moves ball to (0,0), then it slides to exit.
        stage=dict(n=4,ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[],
                   layers=[dict(holes=[[3,3]],blocks=[],caves=[])])
        proof=certify(stage,"ice-vacancy",cap=1000)
        self.assertEqual(proof["status"],"counterexample")
        self.assertEqual(proof["normal"]["depth"],1)
        self.assertEqual(relaxed_lower(stage),1)
        cells=footprint(stage,proof["avoid"]["path"])
        outside=next((0,x,y) for x in range(4) for y in range(4) if (0,x,y) not in cells)
        lit="not fixed("+",".join(map(str,outside))+")"
        cert=generalize(stage,"ice-vacancy",proof,["at(b,0,0,0)",lit])
        self.assertEqual(cert["omitted_fixed"],[lit])
        self.assertEqual(cert["literals"],["at(b,0,0,0)"])
        # Every subset of the omitted ordinary fixed cells has the
        # same replayed one-action shortest counterexample.
        from itertools import combinations
        from copy import deepcopy
        from natural_rules import initial
        from reasoning_cegis import replay_avoid
        outside=[(x,y) for x in range(4) for y in range(4) if (0,x,y) not in cells]
        for k in range(3):
            for variant in combinations(outside,k):
                other=deepcopy(stage)
                other["layers"][0]["blocks"]=[dict(fixed=True,cells=[[y,3-x]]) for x,y in variant]
                self.assertEqual(relaxed_lower(other),1)
                self.assertTrue(replay_avoid(initial(other),"ice-vacancy",cert["witness"],1))
    def test_clause_parser(self):
        self.assertEqual(assignment_from_clause(":- at(b,0,1,2), not fixed(0,1,3)."),("at(b,0,1,2)","not fixed(0,1,3)"))

if __name__=="__main__": unittest.main(verbosity=2)
