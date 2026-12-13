import unittest
from reasoning_assets import asset,seed_ice,assemble,replay_chain,chains,prove
from natural_rules import initial

class AssetTests(unittest.TestCase):
    def test_seed_reproved(self):
        a,status=asset(seed_ice(),"ice-vacancy",12000)
        self.assertEqual(status,"effect-certified")
        self.assertEqual(a["depth"],8)
        stage=assemble([a])
        w=replay_chain(stage,[a])
        self.assertIsNotNone(w)
        self.assertEqual(prove(stage,[(0,"ice-vacancy")],12000,w["path"])["status"],"effect-certified")
    def test_asp_composition_interfaces_and_diversity(self):
        a=[dict(id=0,family="ice-vacancy",entry=[0,0],exit=[1,0],depth=8),
           dict(id=1,family="cave-retreat",entry=[1,0],exit=[0,0],depth=5),
           dict(id=2,family="cave-retreat",entry=[2,0],exit=[2,0],depth=99)]
        rows=list(chains(a,3,3))
        self.assertTrue(rows)
        for c in rows:
            self.assertEqual(len(c),3)
            self.assertEqual(len({x["family"] for x in c}),2)
            self.assertTrue(all(x["exit"]==y["entry"] for x,y in zip(c,c[1:])))
            self.assertNotIn(2,[x["id"] for x in c])
    def test_bad_interface_rejected(self):
        a=dict(stage=seed_ice(),entry=[0,3],exit=[1,0])
        with self.assertRaises(ValueError):assemble([a,a])

if __name__=="__main__":unittest.main(verbosity=2)
