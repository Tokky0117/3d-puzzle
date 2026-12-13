"""Experimental ASP spatial compiler for eight symbolic planning families.

Geometry is expressed in the frame immediately after the planned first
clockwise rotation of layer 0. Layer 1 is in world coordinates. The
actual initial stage is inverse-rotated and replayed by natural_rules.
This finite template domain is deliberately incomplete, not a full
ASP physics model. It never certifies shortestness or necessity.
"""
import json
from collections import Counter
from pathlib import Path
from natural_rules import initial, actions, apply, UnstableStart, pos, cave
from reasoning_model import FAMILIES, infer
from reasoning_observation import transition, ice_cells, occupied

BASE = """
coord(0..n-1).
layer(0..depth-1).
cell(Z,X,Y) :- layer(Z),coord(X),coord(Y).
1 { at(R,Z,X,Y):cell(Z,X,Y) } 1 :- role(R).
:- at(R,Z,X,Y), at(S,Z,X,Y), R<S.
:- at(R,Z,_,_), top(R), Z!=0.
:- at(w,0,_,_), family(rise).
:- at(w,1,_,_), not family(rise).
0 { fixed(Z,X,Y):cell(Z,X,Y) } maxfixed.
:- fixed(Z,X,Y),at(_,Z,X,Y).
solid(Z,X,Y) :- fixed(Z,X,Y).
solid(Z,X,Y) :- at(R,Z,X,Y),piece(R).
occupied(Z,X,Y) :- at(_,Z,X,Y).
occupied(Z,X,Y) :- fixed(Z,X,Y).
actorcell(Z,X,Y) :- at(R,Z,X,Y),actor(R).
% In the inverse-rotated initial top layer gravity points left in this frame.
:- actorcell(0,X,Y), X>0, not occupied(0,X-1,Y).
:- actorcell(1,X,Y), Y<n-1, not occupied(1,X,Y+1).
1 { h(H,Z,X,Y):cell(Z,X,Y) } 1 :- hole_role(H).
:- h(H,Z,X,Y),h(K,Z,X,Y),H<K.
:- h(H,Z,_,_), top_hole(H),Z!=0.
:- h(exit,Z,_,_),Z!=depth-1.
:- h(_,Z,X,Y), actorcell(Z,X,Y).
:- h(exit,Z,X,Y), fixed(Z,X,Y).
% Hole overlap with movable blocks is allowed and intentional.
#show at/4.
#show h/4.
#show fixed/3.
#show target/2.
"""
FAMILY={
"ice-vacancy":"""
role(i). role(m). piece(i). piece(m). top(i). top(m).
target(X,Y) :- at(i,0,X,Y).
:- at(b,0,X,Y),at(i,0,U,V), X!=U.
:- at(b,0,_,Y),at(i,0,_,V), V<Y+2.
:- at(i,0,_,Y), Y>=n-1.
:- at(b,0,X,Y),at(i,0,X,V),solid(0,X,W), Y<W,W<V.
""",
"capture-vacancy":"""
role(w). role(m). actor(w). piece(m). top(m).
target(X,Y) :- at(b,0,X,Y).
:- at(b,0,X,Y),at(w,0,U,V), X!=U.
:- at(b,0,_,Y),Y!=n-2.
:- at(w,0,_,Y),Y!=n-1.
""",
"water-drop":"""
role(w). role(m). actor(w). piece(m). top(m).
hole_role(drop). top_hole(drop).
target(X,Y) :- h(drop,0,X,Y).
:- at(w,0,X,Y),h(drop,0,U,V), X!=U.
:- at(w,0,_,Y),h(drop,0,_,V),V!=Y+1.
:- h(drop,0,X,Y),occupied(1,X,Y).
""",
"rock-drop":"""
role(r). role(m). actor(r). piece(m). top(r). top(m).
hole_role(drop). top_hole(drop).
target(X,Y) :- h(drop,0,X,Y).
:- at(r,0,X,Y),h(drop,0,U,V),X!=U.
:- at(r,0,_,Y),h(drop,0,_,V),V!=Y+1.
:- h(drop,0,X,Y),occupied(1,X,Y).
""",
"cave-retreat":"""
role(c). role(m). piece(c). piece(m). top(c). top(m).
target(X,Y) :- at(b,0,X,Y).
:- at(b,0,X,Y),at(c,0,U,V),X!=U.
:- at(b,0,_,Y),at(c,0,_,V),V!=Y+1.
""",
"rise-around":"""
family(rise). role(w). actor(w).
hole_role(down). hole_role(up). top_hole(down). top_hole(up).
1 { wall(Y):coord(Y),Y>0,Y<n-1 } 1.
fixed(0,X,Y) :- wall(Y),coord(X).
:- at(b,0,X,Y), h(down,0,U,V),X!=U.
:- at(b,0,_,Y),h(down,0,_,V),Y>=V.
:- h(down,0,_,Y),wall(V),Y>=V.
:- h(up,0,_,Y),wall(V),Y<=V.
:- h(down,0,X,Y),h(up,0,U,V),X!=U.
:- h(up,0,X,Y),at(w,1,U,V),X!=U.
:- h(up,0,_,Y),at(w,1,_,V),Y!=V.
:- at(w,1,_,Y),Y!=n-1.
% Lower path is unobstructed between the two holes.
:- h(down,0,X,Y),h(up,0,X,V),fixed(1,X,W),Y<=W,W<=V.
target(X,Y) :- h(up,0,X,Y).
""",
"rock-control":"""
role(r). role(m). role(p). actor(r). piece(m). piece(p). top(r). top(m). top(p).
target(X,n-1) :- at(r,0,X,_).
:- at(r,0,_,Y),Y>=n-2.
:- at(r,0,X,Y),at(p,0,U,V),U!=X+1.
:- at(r,0,_,Y),at(p,0,_,V),V<=Y.
:- at(p,0,_,Y),Y>=n-1.
:- at(p,0,X,Y),occupied(0,X-1,Y).
:- at(r,0,X,Y),solid(0,X,V),V>Y.
:- at(r,0,X,Y),at(b,0,X,V),V>Y.
:- h(_,0,X,Y),at(r,0,X,V),Y>=V.
""",
"freeze-control":"""
role(w). role(i). role(m). actor(w). piece(i). piece(m). top(i). top(m).
:- at(w,0,X,Y),at(i,0,U,V),X!=U.
:- at(w,0,_,Y),at(i,0,_,V),V!=Y+1.
:- at(w,0,X,_),X>=n-1.
% Target is the bottom cell of the water lane AFTER a second clockwise rotation.
% In the first-rotation frame that is (n-1,water_y).
target(n-1,Y) :- at(w,0,_,Y).
:- at(m,0,X,Y),target(U,V),X!=U.
:- at(m,0,X,Y),target(U,V),Y!=V-1.
:- target(X,Y),occupied(0,X,Y).
:- at(w,0,X,Y),solid(0,U,Y),X<U.
"""
}
VACANCY={"ice-vacancy","capture-vacancy","water-drop","rock-drop","cave-retreat"}

def program(family,n,maxfixed):
    if family not in FAMILY or not 3<=n<=12 or maxfixed<0:
        raise ValueError("unsupported spatial template")
    depth=2 if family in ("water-drop","rock-drop","rise-around") else 1
    extra="role(b). top(b). actor(b). hole_role(exit).\n"
    if family in VACANCY|{"rock-control"}:
        extra+=":- target(X,Y),at(m,0,U,V),U!=X+1.\n:- target(X,Y),at(m,0,U,V),V!=Y.\n"
    if family!="rise-around":
        if depth==1:
            extra+=":- h(exit,0,X,Y),at(m,0,U,V),X!=U.\n:- h(exit,0,X,Y),at(m,0,U,V),Y!=V.\n"
        else:
            extra+="hole_role(gate). top_hole(gate).\n:- h(gate,0,X,Y),at(m,0,U,V),X!=U.\n:- h(gate,0,X,Y),at(m,0,U,V),Y!=V.\n"
    # A wall is a movable polyomino, not fixed obstacles: the comparison
    # route may translate it. Replace the wall's fixed facts with a separate
    # occupancy predicate and leave optional ordinary fixed cells separate.
    rule=FAMILY[family]
    if family=="rise-around":
        rule=rule.replace("fixed(0,X,Y) :- wall(Y),coord(X).",
          "solid(0,X,Y) :- wall(Y),coord(X).\noccupied(0,X,Y) :- wall(Y),coord(X).\n:- at(_,0,_,Y),wall(Y).\n:- h(_,0,_,Y),wall(Y).\n:- fixed(0,_,Y),wall(Y).\n#show wall/1.")
    return depth,BASE+extra+rule

def decode(symbols,n,depth,family):
    at={}; holes=[]; fixed=[]; target=None; wall=None
    for a in symbols:
        v=a.arguments
        if a.name=="at": at[v[0].name]=tuple(x.number for x in v[1:])
        elif a.name=="h": holes.append(tuple(x.number for x in v[1:]))
        elif a.name=="fixed": fixed.append(tuple(x.number for x in v))
        elif a.name=="target": target=tuple(x.number for x in v)
        elif a.name=="wall": wall=v[0].number
    def inv(q):
        z,x,y=q
        return [y,n-1-x] if z==0 else [x,y]
    def block(q,static,ice=False):
        return dict(fixed=static,ice=ice,cells=[inv(q)])
    layers=[dict(holes=[],blocks=[],caves=[]) for _ in range(depth)]
    for q in sorted(holes): layers[q[0]]["holes"].append(inv(q))
    for r in ("m","p","i"):
        if r in at: layers[at[r][0]]["blocks"].append(block(at[r],r=="i",r=="i"))
    for q in sorted(fixed): layers[q[0]]["blocks"].append(block(q,True))
    if wall is not None:
        layers[0]["blocks"].append(dict(fixed=False,cells=[inv((0,x,wall)) for x in range(n)]))
    if "c" in at:
        # Post-rotation opening is upward. Inverse rotation gives left.
        layers[0]["caves"].append(dict(cells=[dict(p=inv(at["c"]),openings=[[-1,0]])]))
    def actor(r):
        q=at[r]; return dict(z=q[0],p=inv(q),id=1)
    stage=dict(n=n,layers=layers,ball=dict(z=0,p=inv(at["b"])),
               waters=[actor("w")] if "w" in at else [],
               stones=[actor("r")] if "r" in at else [],winds=[])
    return stage,target

def proposals(family,n,maxfixed,budget):
    import clingo
    depth,source=program(family,n,maxfixed)
    ctl=clingo.Control(["--warn=none","0","-c",f"n={n}","-c",f"depth={depth}",
                        "-c",f"maxfixed={maxfixed}"])
    ctl.add("base",[],source)
    ctl.ground([("base",[])])
    with ctl.solve(yield_=True) as handle:
        for index,model in enumerate(handle,1):
            if index>budget: break
            yield decode(model.symbols(shown=True),n,depth,family)

def move_to(s,target):
    """Find a legal move of the first (ordinary target) block into target."""
    for a in actions(s):
        if a["kind"]!="move" or a["z"]!=0 or a["i"]!=0: continue
        from natural_rules import DIRS
        dx,dy=DIRS[a["d"]]
        old={tuple(p) for p in s["layers"][0]["blocks"][0]["cells"]}
        new={(x+dx,y+dy) for x,y in old}
        if tuple(target) in new-old: return a
    return None

ROT=dict(kind="rotate",z=0,d=1)
def replay(stage,target,family):
    try: s=initial(stage)
    except (ValueError,UnstableStart): return dict(status="unstable-or-invalid")
    path=[]; trace=[]
    def step(a):
        nonlocal s
        if a not in actions(s): return False
        s,ev,t=transition(s,a)
        path.append(a)
        trace.extend(t)
        return not s["failed"] and not s["clear"]
    def facts(t):
        return [f for item in t if item["phase"]!="action" for f in item["facts"]]
    bad=None
    if family=="rock-control":
        bad,_=apply(s,ROT)
        prep=dict(kind="move",z=0,i=1,d=2) # inverse clockwise of left
        if not step(prep): return dict(status="preparation-failed")
    if not step(ROT): return dict(status="first-rotation-terminal",path=path)
    first=facts(trace)
    q=(0,*target)
    if family=="ice-vacancy":
        matched=any(f["kind"]=="ice-removed" and f["cell"]==q for f in first)
    elif family=="capture-vacancy":
        matched=s.get("heldBy") is not None and any(f["kind"]=="heldBy-changed" and f["after"] is not None for f in first)
        matched=matched and any(f["kind"]=="vacated" and f["cell"]==q for f in first)
    elif family in ("water-drop","rock-drop"):
        prefix="w:" if family=="water-drop" else "s:"
        matched=any(f["kind"]=="actor-moved" and f["actor"].startswith(prefix)
                    and f["source"]==q and f["target"][0]==1 for f in first)
    elif family=="cave-retreat":
        matched=cave(s,pos(s["ball"])) is not None and any(f["kind"]=="vacated" and f["cell"]==q for f in first)
    elif family=="rise-around":
        descended=any(f["kind"]=="actor-moved" and f["actor"]=="ball" and f["source"][0]==0 and f["target"][0]==1 for f in first)
        ascended=any(t["phase"]=="rise" and pos(t["after"]["ball"])==q for t in trace)
        return dict(status="local-effect-verified" if descended and ascended else "effect-mismatch",
                    path=path,unresolved=["clearing-path","shortest-necessity","ordinary-block-alternative"])
    elif family=="rock-control":
        matched=(not bad["clear"] and not bad["failed"] and
                 any(pos(o)==q for o in bad["stones"]) and
                 all(pos(o)!=q for o in s["stones"]))
    else:
        frozen=[f["cell"] for f in first if f["kind"]=="frozen"]
        if not frozen: return dict(status="effect-mismatch",path=path)
        if not step(ROT): return dict(status="second-rotation-terminal",path=path)
        if any((z,stage["n"]-1-y,x) not in ice_cells(s) for z,x,y in frozen):
            return dict(status="frozen-ice-not-persistent",path=path)
        q=(0,stage["n"]-1-target[1],target[0])
        target=q[1:]
        matched=True
    if not matched: return dict(status="effect-mismatch",path=path)
    if q in occupied(s): return dict(status="target-occupied",path=path)
    move=move_to(s,target)
    if move is None: return dict(status="block-move-illegal",path=path)
    if family=="rock-control" and move in actions(bad):
        return dict(status="control-move-also-legal",path=path)
    if not step(move) and not s["clear"]: return dict(status="block-move-failed",path=path)
    if family=="freeze-control":
        # Deliberately do not label the untested no-freeze alternative verified.
        return dict(status="partial-effect-verified",path=path,
                    unresolved=["unfrozen-water-would-block-target","clearing-path","shortest-necessity"])
    return dict(status="local-effect-verified",path=path,
                unresolved=["clearing-path","shortest-necessity"])

def experiment(output,n=4,budget=40,maxfixed=2):
    output=Path(output); output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()): raise ValueError("use empty output")
    summary=[]
    for family in FAMILY:
        hypothesis=infer(family)
        if hypothesis is None: raise RuntimeError("missing abstract plan")
        # Ensure the chosen template is compatible with the symbolic plan.
        if tuple(hypothesis["steps"])!=FAMILIES[family][2]:
            raise RuntimeError("unhandled abstract plan")
        counts=Counter(); rows=[]
        for stage,target in proposals(family,n,maxfixed,budget):
            result=replay(stage,target,family)
            counts[result["status"]]+=1
            rows.append(dict(stage=stage,target=target,**result))
        report=dict(family=family,hypothesis=hypothesis,counts=dict(counts),candidates=rows,
                    domain="single-template-bounded-experiment",shortest_certified=False)
        (output/(family+".json")).write_text(json.dumps(report,indent=2),encoding="utf-8")
        row=dict(family=family,counts=dict(counts),total=len(rows))
        summary.append(row)
        print("spatial experiment",json.dumps(row),flush=True)
    (output/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf-8")
    return summary

if __name__=="__main__":
    import argparse
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",required=True)
    p.add_argument("--size",type=int,default=4)
    p.add_argument("--budget",type=int,default=40)
    p.add_argument("--max-fixed",type=int,default=2)
    a=p.parse_args()
    if a.budget<1: p.error("positive experimental budget required")
    experiment(a.output,a.size,a.budget,a.max_fixed)
