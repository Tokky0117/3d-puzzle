"""Small-board exact concept verification and ASP counterexample loop.

History monitors describe explicit observable effects, not subjective
quality or arbitrary counterfactual causality. Freeze interference is
not certified by an event-only proof. Production search is unchanged.
"""
import json
import time
from copy import deepcopy
from collections import Counter
from pathlib import Path
from natural_rules import initial, actions, apply, key, pos, cave, DIRS, UnstableStart
from reasoning_observation import transition, occupied
from reasoning_spatial import FAMILY, program, decode, replay
from vendor.reasoning_cegis import CandidateStream,breadth_first,a_star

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

def blocker_moves(good,bad,kind):
    """Same target move becomes legal after removing only blocking actors."""
    if bad["clear"] or bad["failed"]: return ()
    if kind=="waters" and bad.get("heldBy") is not None: return ()
    repaired=deepcopy(bad)
    removed={pos(o) for o in bad[kind]}
    repaired[kind]=[]
    bad_actions=list(actions(bad))
    repaired_actions=list(actions(repaired))
    result=[]
    for a in actions(good):
        if a["kind"]!="move" or a in bad_actions or a not in repaired_actions: continue
        z,i=a["z"],a["i"]
        if i>=len(bad["layers"][z]["blocks"]): continue
        if good["layers"][z]["blocks"][i]!=bad["layers"][z]["blocks"][i]: continue
        cells=entered(good,a)&removed
        if cells: result.append((z,i,a["d"],tuple(sorted(cells))))
    return tuple(result)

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
    if blocked:
        blocked=blocker_moves(child,bad,"stones")
    # Pending items are specific legal moves, not just cells.
    used=a["kind"]=="move" and any((a["z"],a["i"],a["d"])==item[:3] for item in pending)
    next_previous=json.dumps(s,sort_keys=True,separators=(",",":")) if a["kind"]=="move" else None
    return (next_previous,blocked),used

def freeze_monitor(s,a,child,ev,trace,memory):
    """Local control: replace the single trigger ice with ordinary fixed
    wood, replay the same actions, require water to block the target move.
    No modified physics or assumed treasure stopping effect.
    """
    from reasoning_observation import ice_cells
    previous,pending,frozen=memory or (None,(),())
    used=a["kind"]=="move" and any((a["z"],a["i"],a["d"])==item[:3] for item in pending)
    next_memory=(None,(),())
    if previous is not None and a["kind"]=="rotate":
        bad=json.loads(previous)
        if a in actions(bad):
            bad,_=apply(bad,a)
            cells=tuple(sorted(rotate_cell(q,s["n"],a) for q in frozen))
            if cells and set(cells)<=ice_cells(child):
                next_memory=(None,blocker_moves(child,bad,"waters"),())
    if "freeze" in ev and len(ice_cells(s))==1 and s.get("heldBy") is None:
        control=deepcopy(s)
        for layer in control["layers"]:
            for block in layer["blocks"]:
                if block.get("ice"): block["ice"]=False
        if a in actions(control):
            bad,_=apply(control,a)
            cells=tuple(sorted(f["cell"] for t in trace[1:] for f in t["facts"] if f["kind"]=="frozen"))
            if cells and set(cells)<=ice_cells(child) and not bad["clear"] and not bad["failed"]:
                next_memory=(json.dumps(bad,sort_keys=True,separators=(",",":")),(),cells)
    return next_memory,used

def monitor(family,s,a,child,ev,tr,m):
    if family in VACANCY: return vacancy_monitor(family,s,a,tr,m)
    if family=="rise-around": return None,rise_monitor(tr)
    if family=="rock-control": return rock_monitor(s,a,child,m)
    if family=="freeze-control": return freeze_monitor(s,a,child,ev,tr,m)
    raise ValueError(family)

def initial_memory(family):
    return frozenset() if family in VACANCY else None

def replay_avoid(root,family,path,d):
    if len(path)!=d: return False
    s=root;m=initial_memory(family)
    for a in path:
        if a not in actions(s): return False
        child,ev,tr=transition(s,a)
        m,used=monitor(family,s,a,child,ev,tr,m)
        if used or child["failed"]: return False
        s=child
    return s["clear"]

def certify(stage,family,cap=2500,counterexamples=(),method='bfs'):
    try: root=initial(stage)
    except (ValueError,UnstableStart): return dict(status="invalid-stage")
    if method=="astar":
        from search_adapter import GateRotations
        lower=GateRotations(root)
        def search(*args,**kwargs): return a_star(*args,heuristic=lower,**kwargs)
    elif method=="bfs": search=breadth_first
    else: raise ValueError(method)
    def plain(s,m):
        for a in actions(s):
            child,ev=apply(s,a)
            if not child["failed"]: yield a,child,m
    normal=search(root,key,lambda s:s["clear"],plain,max_states=cap)
    if normal["status"]!="solved":
        return dict(status=normal["status"],normal=normal)
    d=normal["depth"]
    for path in counterexamples:
        if replay_avoid(root,family,path,d):
            return dict(status="counterexample",normal=normal,
                        avoid=dict(status="solved",path=path,depth=d,expanded=0,visited=0),
                        reused=True)
    def avoid(s,m):
        for a in actions(s):
            child,ev,tr=transition(s,a)
            if child["failed"]: continue
            nxt,used=monitor(family,s,a,child,ev,tr,m)
            if not used: yield a,child,nxt
    counter=search(root,key,lambda s:s["clear"],avoid,initial_memory(family),max_depth=d,max_states=cap)
    if counter["status"]=="incomplete":
        return dict(status="incomplete",normal=normal,avoid=counter)
    if counter["status"]=="solved":
        return dict(status="counterexample",normal=normal,avoid=counter)
    if family=="rise-around":
        def no_rise(s,m):
            for a in actions(s):
                child,ev=apply(s,a)
                if not child["failed"] and "rise" not in ev:
                    yield a,child,m or a["kind"]=="move"
        alternative=search(root,key,lambda s:s["clear"],no_rise,False,max_states=cap)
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

def run(output,n=4,budget=24,maxfixed=2,cap=2500,reuse=False,cubes=False):
    output=Path(output);output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()): raise ValueError("use empty output")
    summary=[]
    for family in FAMILY:
        started=time.perf_counter()
        depth,source=program(family,n,maxfixed)
        stream=CandidateStream(source,dict(n=n,depth=depth,maxfixed=maxfixed),
                               {("at",4),("h",4),("fixed",3),("wall",1)})
        rows=[]; counts=Counter(); exhausted=False; cache=[]; known=set()
        for i in range(budget):
            model=stream.next()
            if model is None:
                exhausted=True;break
            stage,target=decode(model,n,depth,family)
            local=replay(stage,target,family)
            if local["status"] in ("local-effect-verified","partial-effect-verified"):
                proof=certify(stage,family,cap,cache if reuse else ())
                if proof["status"]=="counterexample":
                    path=proof["avoid"]["path"]
                    token=json.dumps(path,sort_keys=True)
                    if token not in known:
                        known.add(token);cache.append(path)
            else:
                proof=dict(status="template-mismatch")
            status=proof["status"]
            verdict=("accepted" if status=="effect-certified" else
                     "deferred" if status in ("incomplete","freeze-event-only","alternative-unverified") else "rejected")
            identity=tuple(stream.pending)
            generalization=None
            if cubes and status=="counterexample":
                from reasoning_cube import generalize
                generalization=generalize(stage,family,proof,identity)
            clause=stream.record(verdict, generalization["literals"] if generalization else None)
            counts[status]+=1
            rows.append(dict(stage=stage,target=target,local=local,proof=proof,
                             verdict=verdict,exact_assignment_exclusion=":- "+", ".join(identity)+".",
                             applied_exclusion=clause,generalization=generalization))
        row=dict(family=family,counts=dict(counts),total=len(rows),domain_exhausted=exhausted,
                 seconds=round(time.perf_counter()-started,4),reuse=reuse,cubes=cubes,
                 generalized_clauses=sum(r["generalization"] is not None for r in rows),
                 reused=sum(bool(r["proof"].get("reused")) for r in rows),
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
    p.add_argument("--reuse",action="store_true")
    p.add_argument("--generalize",action="store_true")
    a=p.parse_args()
    if min(a.budget,a.state_cap)<1:p.error("positive experimental budgets")
    run(a.output,a.size,a.budget,a.max_fixed,a.state_cap,a.reuse,a.generalize)
