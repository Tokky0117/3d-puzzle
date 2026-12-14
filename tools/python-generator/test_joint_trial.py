"""Independent Python verification of the JS-generated trial catalogue."""
import json
from pathlib import Path
from natural_rules import initial,actions,apply,key,pos,cave,passage,hole
from reasoning_observation import transition
from vendor.reasoning_cegis import breadth_first

def stone_stop(s,child,tr):
    if child["clear"] or child["failed"] or child.get("heldBy") is not None:
        return False
    moved=any(t["phase"]=="rise" or any(f.get("kind")=="actor-moved" and f.get("actor")=="ball"
                for f in t["facts"]) for t in tr if t["phase"]!="action")
    if not moved: return False
    q=pos(child["ball"]);z,x,y=q
    stones={pos(o) for o in child["stones"]}
    slide=(z,x,y+1);down=(z+1,x,y)
    return ((slide in stones and passage(child,q,slide,"ball")) or
            (down in stones and cave(child,q) is None and hole(child,q)))

def successors(avoid=None):
    def generate(s,m):
        for a in actions(s):
            if avoid=="stone-stop":
                child,ev,tr=transition(s,a)
                used=stone_stop(s,child,tr)
            else:
                child,ev=apply(s,a);used=avoid in ev
            if not child["failed"] and not used:
                yield a,child,m
    return generate

rows=[]
for filename in ("4x4-selected.json","4x4-dense-selected.json","4x4-b3-selected.json"):
    data=json.loads((Path(__file__).resolve().parents[1]/"pc-solver/joint-trials"/filename).read_text(encoding="utf-8"))
    assert len(data["selected"])==(9 if filename=="4x4-b3-selected.json" else 10)
    rows.extend(data["selected"])
for row in rows:
    stage=row["stage"];root=initial(stage);d=len(row["proof"]["normal"]["path"])
    s=root;seen=set()
    for a in row["proof"]["normal"]["path"]:
        assert a in list(actions(s)),row["id"]
        child,events,tr=transition(s,a)
        seen.update(events)
        if stone_stop(s,child,tr): seen.add("stone-stop")
        s=child
    assert s["clear"] and not s["failed"] and set(row["required"])<=seen,row["id"]
    normal=breadth_first(root,key,lambda s:s["clear"],successors(),max_depth=d,max_states=60000)
    assert normal["status"]=="solved" and normal["depth"]==d,(row["id"],normal)
    for event in row["required"]:
        proof=breadth_first(root,key,lambda s:s["clear"],successors(event),max_depth=d,max_states=60000)
        assert proof["status"]=="no-solution-within-depth",(row["id"],event,proof)
print(f"Independent Python 4x4 trial proof: {len(rows)} stages")
