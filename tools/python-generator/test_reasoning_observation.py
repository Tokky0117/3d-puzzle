"""Opt-in observations preserve ordinary transition results."""
import unittest
import json
from pathlib import Path
from copy import deepcopy
from natural_rules import initial, apply, actions, key, settle
from reasoning_observation import transition, ice_vacancy_advance, changes

HERE=Path(__file__).resolve().parent

class ReasoningObservationTests(unittest.TestCase):
    def test_trace_on_reachable_transitions(self):
        data=json.loads((HERE/"../layered-test/natural-generated-stages.json").read_text(encoding="utf-8"))
        count=0
        for batch in data:
            for example in batch["stages"][:1]:
                s=initial(example["stage"])
                for a in example["path"]:
                    for option in actions(s):
                        saved=key(s)
                        plain=apply(s,option)
                        child,events,trace=transition(s,option)
                        self.assertEqual(plain,(child,events))
                        self.assertEqual(key(s),saved)
                        self.assertEqual(trace[0]["phase"],"action")
                        self.assertEqual(trace[0]["before"],s)
                        self.assertEqual(trace[-1]["after"],child)
                        count+=1
                    s,_=apply(s,a)
        self.assertGreater(count,20)

    def test_frozen_ice_is_not_permanent(self):
        fixtures=json.loads((HERE/"rule_contract_cases.json").read_text(encoding="utf-8"))
        for name,broken in (("frozen-static",False),("frozen-run",True)):
            f=next(f for f in fixtures if f["id"]==name)
            records=[]
            def observe(phase,before,after,mb,ma):
                records.extend(changes(phase,before,after,mb,ma))
            s,events=settle(deepcopy(f["state"]),observer=observe)
            self.assertTrue(any(r["kind"]=="frozen" for r in records))
            self.assertEqual(any(r["kind"]=="ice-removed" and r["cell"]==(0,1,2) for r in records),broken)
            if broken:
                kinds=[r["kind"] for r in records]
                self.assertLess(kinds.index("frozen"),kinds.index("ice-removed"))

    def test_ice_vacancy_coordinates_follow_rotation(self):
        s=initial(dict(n=4,layers=[dict(holes=[[1,1]],blocks=[
            dict(fixed=True,ice=True,cells=[[2,3]]),dict(fixed=False,cells=[[2,2]])])],
            ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[]))
        a=dict(kind="rotate",z=0,d=1)
        child,events,trace=transition(s,a)
        marks,used=ice_vacancy_advance(s,a,trace,())
        self.assertEqual(marks,frozenset({(0,0,2)}))
        self.assertFalse(used)
        move=dict(kind="move",z=0,i=0,d=3)
        _,_,trace2=transition(child,move)
        self.assertTrue(ice_vacancy_advance(child,move,trace2,marks)[1])
        rotate=dict(kind="rotate",z=0,d=-1)
        _,_,trace3=transition(child,rotate)
        self.assertIn((0,2,3),ice_vacancy_advance(child,rotate,trace3,marks)[0])
        self.assertFalse(ice_vacancy_advance(child,rotate,trace3,marks)[1])

if __name__=="__main__":
    unittest.main(verbosity=2)
