"""Proof-first asset composition experiment, dry single-layer assets only.

Assets are independently certified at their exact entrance; their actual
exit coordinate is recorded from the shortest witness. ASP selects an
ordered chain by interface compatibility, diversity and intended length,
not by enlarging the board. The assembled stage is replayed and every
layer's required effect is independently checked against ALL shortest
solutions of the actual stage. Local certificates are not inherited.
"""
import argparse,json,time
from collections import Counter
from copy import deepcopy
from pathlib import Path
from natural_rules import initial,actions,apply,key,pos,UnstableStart
from reasoning_observation import transition
from reasoning_cegis import certify,vacancy_monitor
from reasoning_spatial import proposals
from search_adapter import GateRotations
from vendor.reasoning_cegis import a_star

FAMILIES=("ice-vacancy","cave-retreat")

def signature(s):
    return json.dumps(s,sort_keys=True,separators=(",",":"))

def dry(s):
    return not (s.get("waters") or s.get("stones") or s.get("winds") or
                any(l.get("winds") for l in s["layers"]))

def replay(s,path):
    for a in path:
        if a not in actions(s): return None
        s,_=apply(s,a)
        if s["failed"]:return None
    return s

def reflect(stage):
    s=deepcopy(stage);n=s["n"]
    def p(q):return [n-1-q[0],q[1]]
    s["ball"]["p"]=p(s["ball"]["p"])
    for l in s["layers"]:
        l["holes"]=[p(q) for q in l["holes"]]
        for b in l["blocks"]:b["cells"]=[p(q) for q in b["cells"]]
        for g in l.get("caves",[]):
            for c in g["cells"]:
                c["p"]=p(c["p"])
                c["openings"]=[[-x,y] for x,y in c["openings"]]
    return s

def seed_ice():
    # Previously inspected local 8-move example; not an inherited proof.
    return dict(n=4,layers=[dict(holes=[[0,1]],blocks=[
        dict(fixed=True,ice=True,cells=[[1,1]]),
        dict(fixed=False,cells=[[0,1]]),dict(fixed=False,cells=[[1,3]]),
        dict(fixed=True,cells=[[2,2]]),dict(fixed=True,cells=[[0,2]]),
        dict(fixed=True,cells=[[0,0]])],caves=[])],
        ball=dict(z=0,p=[0,3]),waters=[],stones=[],winds=[])

def seed_cave():
    """Independent JS search regression, not an automatic ASP output."""
    return dict(n=4,layers=[dict(holes=[[0,0]],blocks=[
        dict(fixed=False,cells=[[0,0]]),dict(fixed=True,cells=[[0,2]])],
        caves=[dict(cells=[dict(p=[2,3],openings=[[-1,0]])])])],
        ball=dict(z=0,p=[1,3]),waters=[],stones=[],winds=[])

def reference_stage():
    a=seed_ice();a["ball"]["p"]=[1,0]
    a["layers"].extend([seed_cave()["layers"][0],seed_ice()["layers"][0]])
    return a

BRIDGE="""
coord(0..n-1).
cell(X,Y) :- coord(X),coord(Y).
1 { cave(X,Y):cell(X,Y) } 1.
1 { gate(X,Y):cell(X,Y) } 1.
1 { obstacle(X,Y):cell(X,Y) } 1.
:- cave(X,Y), gate(X,Y).
:- cave(X,Y), obstacle(X,Y).
:- gate(X,Y), obstacle(X,Y).
:- entrance(X,Y), cave(X,Y).
:- entrance(X,Y), gate(X,Y).
:- entrance(X,Y), obstacle(X,Y).
adj(X,Y,U,V) :- cell(X,Y),cell(U,V), |X-U|+|Y-V|=1.
:- entrance(X,Y), cave(U,V), not adj(X,Y,U,V).
% Initial gravity is down; stability is checked by the real engine.
:- entrance(X,Y), Y<n-1, not gate(X,Y+1), not obstacle(X,Y+1), not cave(X,Y+1).
orbit(X,Y,X,Y) :- cell(X,Y).
orbit(X,Y,n-1-Y,X) :- cell(X,Y).
orbit(X,Y,n-1-X,n-1-Y) :- cell(X,Y).
orbit(X,Y,Y,n-1-X) :- cell(X,Y).
possible :- gate(X,Y), orbit(X,Y,U,V), target(U,V).
:- not possible.
#show cave/2.
#show gate/2.
#show obstacle/2.
"""

def bridge_proposals(n,entries,exits,budget):
    """Search entrance-compatible cave structures, not a board enlargement.
    Exits are only rotation-orbit constraints until exact local proof.
    The fixed count/shape is a bounded experiment, not a general generator.
    """
    import clingo
    for entry in sorted(set(map(tuple,entries))):
        facts=f"entrance({entry[0]},{entry[1]}).\n"
        facts+="\n".join(f"target({x},{y})." for x,y in sorted(set(map(tuple,exits))))
        ctl=clingo.Control(["--warn=none","0","-c",f"n={n}"])
        ctl.add("base",[],BRIDGE+"\n"+facts);ctl.ground([("base",[])])
        with ctl.solve(yield_=True) as h:
            for index,m in enumerate(h):
                if index>=budget:break
                p={a.name:[v.number for v in a.arguments] for a in m.symbols(shown=True)}
                x,y=p["cave"];dx,dy=entry[0]-x,entry[1]-y
                yield dict(n=n,layers=[dict(holes=[p["gate"][:]],blocks=[
                    dict(fixed=False,cells=[p["gate"][:]]),
                    dict(fixed=True,cells=[p["obstacle"][:]])],
                    caves=[dict(cells=[dict(p=p["cave"],openings=[[dx,dy]])])])],
                    ball=dict(z=0,p=list(entry)),waters=[],stones=[],winds=[])

def asset(stage,family,cap):
    if len(stage["layers"])!=1 or not dry(stage):
        raise ValueError("asset domain")
    proof=certify(stage,family,cap,method="astar")
    if proof["status"]!="effect-certified":
        return None,proof["status"]
    root=initial(stage); final=replay(root,proof["normal"]["path"])
    if final is None or not final["clear"]:
        raise RuntimeError("invalid local certificate")
    return dict(stage=stage,family=family,entry=list(root["ball"]["p"]),
                exit=list(final["ball"]["p"]),path=proof["normal"]["path"],
                depth=proof["normal"]["depth"],proof=proof),"effect-certified"

def library(n,budget,cap,interface_budget=160):
    start=time.perf_counter(); assets=[]; seen=set();counts=Counter();sources=Counter()
    def consider(s,family,source):
        token=(family,signature(s))
        if token in seen:return
        seen.add(token)
        item,status=asset(s,family,cap)
        counts[status]+=1;sources[source+":"+status]+=1
        if item:
            item.update(id=len(assets),source=source);assets.append(item)
    for family in FAMILIES:
        if family=="ice-vacancy" and n==4:
            # Geometry from known seed; enumerate stable entry alternatives,
            # and prove each separately. Do not assume a different entrance
            # has the original shortest length or required effect.
            for geometry in (seed_ice(),reflect(seed_ice())):
                for y in range(n):
                    for x in range(n):
                        variant=deepcopy(geometry);variant["ball"]["p"]=[x,y]
                        consider(variant,family,"seed-entrance-variant")
        for s,_ in proposals(family,n,2,budget):
            for variant in (s,reflect(s)):
                consider(variant,family,"generic-asp")
        if family=="cave-retreat":
            ice=[a for a in assets if a["family"]=="ice-vacancy"]
            entries=[a["exit"] for a in ice];exits=[a["entry"] for a in ice]
            if entries and exits:
                for s in bridge_proposals(n,entries,exits,interface_budget):
                    consider(s,family,"interface-asp")
    return assets,dict(counts=dict(counts),sources=dict(sources),seconds=time.perf_counter()-start,
                       total=len(seen),certified=len(assets))

CHAIN="""
slot(0..depth-1).
1 { use(T,A):asset(A) } 1 :- slot(T).
:- use(T,A), use(T,B), A!=B.
:- use(T,A), use(T+1,B), not compatible(A,B).
% Repetition of a family is allowed; prefer different effects.
used(F) :- use(_,A), family(A,F).
:- not 2 { used(F):family(_,F) }.
total(S) :- S=#sum { D,T,A: use(T,A),cost(A,D) }.
#maximize { D@1,T,A:use(T,A),cost(A,D) }.
#show use/2.
#show total/1.
"""

def chains(assets,depth,budget):
    import clingo
    if not assets:return
    facts=[]
    for a in assets:
        i=a["id"];f=FAMILIES.index(a["family"])
        facts.extend((f"asset({i}).",f"family({i},{f}).",f"cost({i},{a['depth']})."))
        for b in assets:
            if a["exit"]==b["entry"]:
                facts.append(f"compatible({i},{b['id']}).")
    ctl=clingo.Control(["--warn=none","0","--opt-mode=opt","-c",f"depth={depth}"])
    ctl.add("base",[],CHAIN+"\n"+"\n".join(facts));ctl.ground([("base",[])])
    for i in range(budget):
        best=None
        with ctl.solve(yield_=True) as h:
            for m in h:
                best=tuple(a.arguments[1].number for a in sorted(
                    (a for a in m.symbols(shown=True) if a.name=="use"),
                    key=lambda a:a.arguments[0].number))
            result=h.get()
        if result.interrupted or not result.exhausted:
            raise RuntimeError("chain solver incomplete")
        if best is None:break
        yield [assets[j] for j in best]
        name=f"block_{i}"
        ctl.add(name,[],":- "+", ".join(f"use({t},{a})" for t,a in enumerate(best))+".")
        ctl.ground([(name,[])])

def assemble(chain):
    if not chain or len(chain)>3:raise ValueError("chain depth")
    n=chain[0]["stage"]["n"]
    if any(a["stage"]["n"]!=n or not dry(a["stage"]) for a in chain):
        raise ValueError("incompatible asset sizes or physics")
    if any(a["exit"]!=b["entry"] for a,b in zip(chain,chain[1:])):
        raise ValueError("incompatible interfaces")
    stage=dict(n=n,layers=[deepcopy(a["stage"]["layers"][0]) for a in chain],
               ball=dict(z=0,p=chain[0]["entry"][:]),waters=[],stones=[],winds=[])
    return stage

def replay_chain(stage,chain):
    """Check exact boundary state, not merely a legal final clear."""
    try:s=initial(stage)
    except ValueError:return None
    path=[];milestones=[]
    for z,a in enumerate(chain):
        if pos(s["ball"])!=(z,*a["entry"]) or s["layers"][z]!=a["stage"]["layers"][0]:
            return None
        for j,op in enumerate(a["path"]):
            move={**op,"z":z}
            if move not in actions(s):return None
            s,_=apply(s,move);path.append(move)
            if s["failed"]:return None
            if j+1<len(a["path"]) and (s["clear"] or s["ball"]["z"]!=z):return None
        if z+1<len(chain):
            if s["clear"] or pos(s["ball"])!=(z+1,*a["exit"]):return None
        elif not s["clear"]:return None
        milestones.append(dict(step=len(path),layer=z,exit=a["exit"]))
    return dict(path=path,milestones=milestones)

def projected_key(s):
    """Dry stages cannot rise. The past-layer geometry is observationally
    irrelevant to all future legal active-layer transitions."""
    return key({**s,"layers":s["layers"][s["ball"]["z"]:]})

def prove(stage,requirements,cap,witness=None,project=True):
    """Each (layer,family) must be necessary on all globally shortest paths.
    Monitors only accept marks/uses in their designated layer. The dry
    domain prevents the cross-layer capture/freeze comparator issue.
    """
    if not dry(stage) or any(f not in FAMILIES for _,f in requirements):
        raise ValueError("projection proof requires dry ice/cave domain")
    root=initial(stage); lower=GateRotations(root)
    state_key=projected_key if project else key
    def options(s):
        return (a for a in actions(s) if not project or a["z"]==s["ball"]["z"])
    def plain(s,m):
        for a in options(s):
            c,_=apply(s,a)
            if not c["failed"]:yield a,c,None
    normal=a_star(root,state_key,lambda s:s["clear"],plain,
                  max_depth=len(witness) if witness is not None else None,
                  max_states=cap,heuristic=lower)
    if normal["status"]!="solved":
        if witness is not None and normal["status"]!="incomplete":
            raise RuntimeError("verified witness excluded")
        return dict(status=normal["status"],normal=normal)
    checks=[]
    for z,family in requirements:
        def avoiding(s,m):
            for a in options(s):
                c,_,tr=transition(s,a)
                if c["failed"]:continue
                nxt,used=vacancy_monitor(family,s,a,tr,m)
                if not (used and a["z"]==z):
                    yield a,c,(frozenset() if project and c["ball"]["z"]>z else frozenset(q for q in nxt if q[0]==z))
        result=a_star(root,state_key,lambda s:s["clear"],avoiding,frozenset(),
                      max_depth=normal["depth"],max_states=cap,heuristic=lower)
        checks.append(dict(layer=z,family=family,**result))
        if result["status"]=="solved":
            return dict(status="counterexample",normal=normal,checks=checks)
        if result["status"]=="incomplete":
            return dict(status="incomplete",normal=normal,checks=checks)
        if result["status"]!="no-solution-within-depth":raise RuntimeError("unexpected proof status")
    return dict(status="effect-certified",normal=normal,checks=checks)

def run(output,n=4,asset_budget=40,chain_budget=8,cap=12000,interface_budget=160):
    from benchmark_reasoning_scale import add_layer
    output=Path(output);output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()):raise ValueError("use empty output")
    assets,stats=library(n,asset_budget,cap,interface_budget)
    (output/"assets.json").write_text(json.dumps(dict(stats=stats,assets=assets),indent=2),encoding="utf-8")
    print("asset library",json.dumps(stats),flush=True)
    if n==4:
        fixture=reference_stage()
        ref=prove(fixture,[(0,"ice-vacancy"),(1,"cave-retreat"),(2,"ice-vacancy")],cap)
        (output/"reference-28.json").write_text(json.dumps(dict(stage=fixture,proof=ref),indent=2),encoding="utf-8")
        print("reference composition",json.dumps(dict(status=ref["status"],shortest=ref.get("normal",{}).get("depth"),checks=[c["status"] for c in ref.get("checks",[])])),flush=True)
    reports=[]
    for depth in (2,3):
        rows=[];counts=Counter();baseline_counts=Counter();started=time.perf_counter()
        for chain in chains(assets,depth,chain_budget):
            stage=assemble(chain);w=replay_chain(stage,chain)
            if w is None: proof=dict(status="interface-mismatch")
            else:proof=prove(stage,[(z,a["family"]) for z,a in enumerate(chain)],cap,w["path"])
            # Matched first asset and depth, old append-a-gate control.
            # Control need only preserve its original effect, so do not
            # compare it as if it had the same multiple-effect target.
            control=deepcopy(chain[0]["stage"])
            while len(control["layers"])<depth:control=add_layer(control)
            try:baseline=prove(control,[(0,chain[0]["family"])],cap)
            except UnstableStart:baseline=dict(status="invalid-stage")
            counts[proof["status"]]+=1;baseline_counts[baseline["status"]]+=1
            row=dict(ids=[a["id"] for a in chain],families=[a["family"] for a in chain],
                     stage=stage,planned_moves=sum(a["depth"] for a in chain),
                     witness=w,proof=proof,control_stage=control,control_proof=baseline)
            rows.append(row)
            print("asset chain",json.dumps(dict(depth=depth,ids=row["ids"],planned=row["planned_moves"],
                  status=proof["status"],shortest=proof.get("normal",{}).get("depth"),
                  control=baseline["status"],control_shortest=baseline.get("normal",{}).get("depth"))),flush=True)
        summary=dict(depth=depth,counts=dict(counts),control_counts=dict(baseline_counts),
                     seconds=time.perf_counter()-started,total=len(rows),
                     min15=sum(r["proof"]["status"]=="effect-certified" and
                              r["proof"]["normal"]["depth"]>=15 for r in rows),
                     max_certified=max((r["proof"]["normal"]["depth"] for r in rows
                                    if r["proof"]["status"]=="effect-certified"),default=0))
        reports.append(summary)
        (output/f"chains-{depth}.json").write_text(json.dumps(dict(summary=summary,rows=rows),indent=2),encoding="utf-8")
        print("asset composition",json.dumps(summary),flush=True)
    (output/"summary.json").write_text(json.dumps(dict(library=stats,composition=reports),indent=2),encoding="utf-8")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",required=True)
    p.add_argument("--size",type=int,default=4)
    p.add_argument("--asset-budget",type=int,default=40)
    p.add_argument("--chain-budget",type=int,default=8)
    p.add_argument("--state-cap",type=int,default=12000)
    p.add_argument("--interface-budget",type=int,default=160)
    a=p.parse_args()
    run(a.output,a.size,a.asset_budget,a.chain_budget,a.state_cap,a.interface_budget)
