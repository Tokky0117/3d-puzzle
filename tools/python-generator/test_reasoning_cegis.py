import unittest
from natural_rules import initial,actions,apply
from reasoning_cegis import certify,vacancy_monitor,rotate_cell
from reasoning_observation import transition
from vendor.reasoning_cegis import breadth_first,CandidateStream

class CegisTests(unittest.TestCase):
    def test_assignment_exclusion(self):
        stream=CandidateStream("{a;b}. #show a/0. #show b/0.",{}, {("a",0),("b",0)})
        seen=set()
        for _ in range(4):
            model=stream.next()
            self.assertIsNotNone(model)
            seen.add(tuple(sorted(map(str,model))))
            stream.record("rejected")
        self.assertEqual(len(seen),4)
        self.assertIsNone(stream.next())
    def test_memory_is_part_of_key(self):
        def edges(s,m):
            if s==0:
                yield "used",1,True
                yield "unused",1,False
            if s==1 and not m: yield "goal",2,m
        result=breadth_first(0,lambda s:s,lambda s:s==2,edges,False,max_depth=2)
        self.assertEqual(result["path"],["unused","goal"])
    def test_ice_monitor_and_counterexample(self):
        stage=dict(n=4,ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[],
                   layers=[dict(holes=[[2,2]],blocks=[dict(fixed=False,cells=[[2,2]]),
                       dict(fixed=True,ice=True,cells=[[2,3]])],caves=[])])
        s=initial(stage);a=dict(kind="rotate",z=0,d=1)
        child,_,trace=transition(s,a)
        marks,used=vacancy_monitor("ice-vacancy",s,a,trace,frozenset())
        self.assertFalse(used)
        self.assertIn((0,0,2),marks)
        a=dict(kind="move",z=0,i=0,d=3)
        _,_,trace=transition(child,a)
        self.assertTrue(vacancy_monitor("ice-vacancy",child,a,trace,marks)[1])
        result=certify(stage,"ice-vacancy",cap=1000)
        self.assertIn(result["status"],("counterexample","effect-certified","incomplete","unsolvable"))
        if result["status"]=="counterexample":
            s=initial(stage)
            for a in result["avoid"]["path"]: s,_=apply(s,a)
            self.assertTrue(s["clear"])
    def test_limit_is_unknown(self):
        stage=dict(n=3,layers=[dict(holes=[[0,0]],blocks=[])],
                   ball=dict(z=0,p=[0,2]),waters=[],stones=[],winds=[])
        self.assertEqual(certify(stage,"ice-vacancy",cap=1)["status"],"incomplete")
if __name__=="__main__": unittest.main(verbosity=2)
