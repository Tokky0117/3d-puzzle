import unittest
from reasoning_cegis import certify
from benchmark_reasoning_scale import add_layer
from vendor.reasoning_cegis import a_star

class ScaleTests(unittest.TestCase):
    def test_matched_shortest(self):
        stage=dict(n=4,layers=[dict(holes=[[3,3]],blocks=[],caves=[])],
                   ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[])
        for _ in range(3):
            b=certify(stage,"ice-vacancy",cap=1000,method="bfs")
            a=certify(stage,"ice-vacancy",cap=1000,method="astar")
            if "incomplete" not in (a["status"],b["status"]):
                self.assertEqual(a["status"],b["status"])
                self.assertEqual(a.get("normal",{}).get("depth"),b.get("normal",{}).get("depth"))
            stage=add_layer(stage)
    def test_reopen(self):
        graph={"s":["a","b"],"a":["c"],"c":["x"],"b":["x"],"x":["y"],"y":["g"],"g":[]}
        h={"s":0,"a":0,"c":0,"b":3,"x":0,"y":1,"g":0}
        def edges(s,m):
            for t in graph[s]: yield t,t,m
        self.assertEqual(a_star("s",lambda s:s,lambda s:s=="g",edges,
                                heuristic=h.__getitem__)["path"],["b","x","y","g"])
    def test_history_bound(self):
        def edges(s,m):
            if s==0:
                yield "used",1,True
                yield "unused",1,False
            if s==1 and not m: yield "goal",2,m
        r=a_star(0,lambda s:s,lambda s:s==2,edges,False,max_depth=2,heuristic=lambda s:2-s)
        self.assertEqual(r["path"],["unused","goal"])
if __name__=="__main__": unittest.main(verbosity=2)
