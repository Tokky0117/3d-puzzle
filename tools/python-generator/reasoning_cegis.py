"""Small-board exact concept verification and ASP counterexample loop.

History monitors describe explicit observable effects, not subjective
quality or arbitrary counterfactual causality. Freeze interference is
not certified by an event-only proof. Production search is unchanged.
"""
import json
import time
from collections import Counter
from pathlib import Path
from natural_rules import initial, actions, apply, key, pos, cave, DIRS, UnstableStart
from reasoning_observation import transition, occupied
from reasoning_spatial import FAMILY, program, decode, replay
from vendor.reasoning_cegis import CandidateStream,breadth_first

VACANCY={"ice-vacancy","capture-vacancy","water-drop","rock-drop","cave-retreat"}

def rotate_cell(q,n,a):
    z,x,y=q
    if a["kind"]!="rotate" or z!=a["z"]: return q
    return (z,n-1-y,x) if a["d"]==1 else (z,y,n-1-x)

def entered(s,a):
    if a["kind"]!="move": return set()
    b=s["layers"][a["z"]]["blocks"][a["i"]]
    dx,dy=DIRS[a["d"]]
    old={tuple(p) for p in b["cells"]}
    return {(a["z"],x+dx,y+dy) for x,y in old if (x+dx,y+dy) not in old}

def vacancy_monitor(family,s,a,trace,memory):
    marks={rotate_cell(q,s["n"],a) for q in memory}
    used=bool(entered(s,a)&marks)
    for t in trace[1:]:
        before,after=t["before"],t["after"]
        freed=occupied(before)-occupied(after)
        for f in t["facts"]:
            kind=f["kind"]
            if kind=="ice-created":
                marks.discard(tuple(f["cell"]))
            if family=="ice-vacancy" and kind=="ice-removed":
                marks.add(tuple(f["cell"]))
            elif family in ("water-drop","rock-drop") and kind=="actor-moved":
                prefix="w:" if family=="water-drop" else "s:"
                q,r=f["source"],f["target"]
                if f["actor"].startswith(prefix) and q[0]<r[0] and q in freed:
                    marks.add(tuple(q))
        if family=="capture-vacancy" and before.get("heldBy") is None and after.get("heldBy") is not None:
            carrier=next((w for w in before["waters"] if w["id"]==after["heldBy"]),None)
            candidates={pos(before["ball"])}
            if carrier is not None: candidates.add(pos(carrier))
            marks.update(candidates & freed)
        if family=="cave-retreat":
            q,r=pos(before["ball"]),pos(after["ball"])
            if cave(before,q) is None and cave(after,r) is not None and q in freed:
                marks.add(q)
    return frozenset(marks),used

def wall_side(s,q):
    if q[0]!=0: return None
    n=s["n"]
    for b in s["layers"][0]["blocks"]:
        if b["fixed"] or len(b["cells"])!=n: continue
        xs={p[0] for p in b["cells"]}; ys={p[1] for p in b["cells"]}
        axis,values=(1,ys) if len(ys)==1 else (0,xs)
        if len(values)!=1: continue
        delta=q[axis+1]-next(iter(values))
        if delta: return 1 if delta>0 else -1
    return None

def rise_monitor(trace):
    start=trace[0]["after"]
    side=wall_side(start,pos(start["ball"]))
    if side is None: return False
    descended=False
    for t in trace[1:]:
        before,after=t["before"],t["after"]
        if pos(before["ball"])[0]==0 and pos(after["ball"])[0]==1:
            descended=True
        if descended and t["phase"]=="rise" and wall_side(after,pos(after["ball"]))==-side:
            return True
    return False

def rock_monitor(s,a,child,memory):
    # Strict observed pattern: one preparation move, same rotation with
    # and without prep, then an actual move into a cell blocked by rock.
    previous,pending=memory or (None,())
    blocked=()
    if a["kind"]=="rotate" and previous is not None:
        prior=json.loads(previous)
        if a in actions(prior):
            bad,_=apply(prior,a)
            if not bad["clear"] and not bad["failed"]:
                blocked=tuple(sorted({pos(o) for o in bad["stones"]}-{pos(o) for o in child["stones"]}))
    # Require the same target piece and same coordinates in the comparator;
    # prep must have moved a different piece. Store candidate cells only
    # when the target block geometry itself agrees.
    if blocked:
        candidates=[]
        for move in actions(child):
            if move["kind"]!="move" or move in actions(bad): continue
            z,i=move["z"],move["i"]
            if i>=len(bad["layers"][z]["blocks"]): continue
            if child["layers"][z]["blocks"][i]!=bad["layers"][z]["blocks"][i]: continue
            candidates.append((z,i,move["d"],tuple(sorted(entered(child,move)&set(blocked)))))
        blocked=tuple(c for c in candidates if c[3])
    # Pending items are specific legal moves, not just cells.
    used=a["kind"]=="move" and any((a["z"],a["i"],a["d"])==item[:3] for item in pending)
    next_previous=json.dumps(s,sort_keys=True,separators=(",",":")) if a["kind"]=="move" else None
    return (next_previous,blocked),used

def certify(stage,family,cap=2500):
    try: root=initial(stage)
    except (ValueError,UnstableStart): return dict(status="invalid-stage")
    def plain(s,m):
        for a in actions(s):
            child,ev=apply(s,a)
            if not child["failed"]: yield a,child,m
    normal=breadth_first(root,key,lambda s:s["clear"],plain,max_states=cap)
    if normal["status"]!="solved":
        return dict(status=normal["status"],normal=normal)
    d=normal["depth"]
    def avoid(s,m):
        for a in actions(s):
            child,ev,tr=transition(s,a)
            if child["failed"]: continue
            if family in VACANCY:
                nxt,used=vacancy_monitor(family,s,a,tr,m)
            elif family=="rise-around":
                nxt,used=None,rise_monitor(tr)
            elif family=="rock-control":
                nxt,used=rock_monitor(s,a,child,m)
            elif family=="freeze-control":
                nxt,used=None,"freeze" in ev
            else: raise ValueError(family)
            if not used: yield a,child,nxt
    memory=frozenset() if family in VACANCY else None
    counter=breadth_first(root,key,lambda s:s["clear"],avoid,memory,max_depth=d,max_states=cap)
    if counter["status"]=="incomplete":
        return dict(status="incomplete",normal=normal,avoid=counter)
    if counter["status"]=="solved":
        return dict(status="counterexample",normal=normal,avoid=counter)
    if family=="freeze-control":
        return dict(status="freeze-event-only",normal=normal,avoid=counter)
    if family=="rise-around":
        def no_rise(s,m):
            for a in actions(s):
                child,ev=apply(s,a)
                if not child["failed"] and "rise" not in ev:
                    yield a,child,m or a["kind"]=="move"
        alternative=breadth_first(root,key,lambda s:s["clear"],no_rise,False,max_states=cap)
        # Verify an actual longer non-rise solution using the movable wall.
        if alternative["status"]!="solved":
            return dict(status="alternative-unverified",normal=normal,avoid=counter,alternative=alternative)
        s=root; moved_wall=False
        for a in alternative["path"]:
            if a["kind"]=="move":
                b=s["layers"][a["z"]]["blocks"][a["i"]]
                moved_wall |= a["z"]==0 and len(b["cells"])==s["n"]
            s,_=apply(s,a)
        if not moved_wall or alternative["depth"]<=d:
            return dict(status="alternative-unverified",normal=normal,avoid=counter,alternative=alternative)
        return dict(status="effect-certified",normal=normal,avoid=counter,alternative=alternative)
    return dict(status="effect-certified",normal=normal,avoid=counter)

def run(output,n=4,budget=24,maxfixed=2,cap=2500):
    output=Path(output);output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()): raise ValueError("use empty output")
    summary=[]
    for family in FAMILY:
        started=time.perf_counter()
        depth,source=program(family,n,maxfixed)
        stream=CandidateStream(source,dict(n=n,depth=depth,maxfixed=maxfixed),
                               {("at",4),("h",4),("fixed",3),("wall",1)})
        rows=[]; counts=Counter(); exhausted=False
        for i in range(budget):
            model=stream.next()
            if model is None:
                exhausted=True;break
            stage,target=decode(model,n,depth,family)
            local=replay(stage,target,family)
            if local["status"] in ("local-effect-verified","partial-effect-verified"):
                proof=certify(stage,family,cap)
            else:
                proof=dict(status="template-mismatch")
            status=proof["status"]
            verdict=("accepted" if status=="effect-certified" else
                     "deferred" if status in ("incomplete","freeze-event-only","alternative-unverified") else "rejected")
            clause=stream.record(verdict)
            counts[status]+=1
            rows.append(dict(stage=stage,target=target,local=local,proof=proof,
                             verdict=verdict,exact_assignment_exclusion=clause))
        row=dict(family=family,counts=dict(counts),total=len(rows),domain_exhausted=exhausted,
                 seconds=round(time.perf_counter()-started,4),
                 normal_expanded=sum(r["proof"].get("normal",{}).get("expanded",0) for r in rows),
                 avoid_expanded=sum(r["proof"].get("avoid",{}).get("expanded",0) for r in rows))
        (output/(family+".json")).write_text(json.dumps(dict(summary=row,rows=rows),indent=2),encoding="utf-8")
        summary.append(row)
        print("cegis experiment",json.dumps(row),flush=True)
    (output/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf-8")
    return summary

if __name__=="__main__":
    import argparse
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",required=True)
    p.add_argument("--size",type=int,default=4)
    p.add_argument("--budget",type=int,default=24)
    p.add_argument("--max-fixed",type=int,default=2)
    p.add_argument("--state-cap",type=int,default=2500)
    a=p.parse_args()
    if min(a.budget,a.state_cap)<1:p.error("positive experimental budgets")
    run(a.output,a.size,a.budget,a.max_fixed,a.state_cap)
