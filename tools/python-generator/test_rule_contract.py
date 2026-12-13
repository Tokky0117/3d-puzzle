"""Rule contract 0.46: independently asserted cases and cross-runtime parity.
Fixtures are settlement inputs, not necessarily legal initial stages.
"""
import json
import subprocess
import unittest
from pathlib import Path
from copy import deepcopy
from natural_rules import settle, validate, actions, initial, apply

HERE=Path(__file__).resolve().parent
FIXTURES=json.loads((HERE/"rule_contract_cases.json").read_text(encoding="utf-8"))

def observe(s, events):
    return dict(ball=s["ball"],
                ice=[[b["cells"][0] for b in l["blocks"] if b.get("ice")] for l in s["layers"]],
                events=sorted(events),waters=s["waters"],stones=s["stones"],
                held=s.get("heldBy"),support=s.get("riseSupport"),
                failed=s["failed"],clear=s["clear"])

class RuleContract(unittest.TestCase):
    def test_settlement_contract_and_js_parity(self):
        js=json.loads(subprocess.check_output(["node",str(HERE/"rule_contract.mjs")],encoding="utf-8"))
        self.assertEqual(set(js),{f["id"] for f in FIXTURES})
        for f in FIXTURES:
            with self.subTest(case=f["id"]):
                state=deepcopy(f["state"])
                validate(state)
                result,events=settle(state)
                self.assertEqual(observe(result,events),f["expected"])
                self.assertEqual(result,js[f["id"]]["state"])
                self.assertEqual(sorted(events),js[f["id"]]["events"])
                self.assertTrue(all(b["fixed"] and len(b["cells"])==1 for l in result["layers"] for b in l["blocks"] if b.get("ice")))

    def test_operation_domain(self):
        state=dict(n=4,ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[],
                   layers=[dict(holes=[[3,0]],blocks=[dict(fixed=True,ice=True,cells=[[2,2]]),
                       dict(fixed=False,cells=[[1,2]])],caves=[]),
                       dict(holes=[[3,0]],blocks=[],caves=[])])
        root=initial(state)
        moves=list(actions(root))
        self.assertTrue(all(a["z"]==0 for a in moves))
        self.assertFalse(any(a["kind"]=="move" and a["i"]==0 for a in moves))
        self.assertNotIn(dict(kind="move",z=0,i=1,d=1),moves)
        self.assertIn(dict(kind="move",z=0,i=1,d=0),moves)
        self.assertNotIn(dict(kind="rotate",z=1,d=1),moves)
        self.assertEqual(apply(root,dict(kind="rotate",z=0,d=1))[0]["layers"][1],root["layers"][1])

if __name__=="__main__":
    unittest.main(verbosity=2)
