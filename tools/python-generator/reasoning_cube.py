"""Conservative shortcut nogoods for wind-free spatial templates.

Vary only optional ordinary fixed cells outside every actor column and
manual move destination along a certified avoiding path. The same
physical transitions and observed vacancy pattern follow by induction:
without wind automatic movement has no horizontal x change; every
fall, rise, collision and support query is in an actor column. The
rotation-aware footprint includes ALL layers, not just current ones.
A common optimistic lower bound proves the path remains shortest.
No generalization of comparator histories (rock/freeze) unless their
three-action pattern is impossible by the path length.
"""
import json
import time
from copy import deepcopy
from pathlib import Path
from collections import Counter
from natural_rules import initial,actions,pos,DIRS
from reasoning_observation import transition,actors
from reasoning_cegis import VACANCY,certify,replay_avoid
from reasoning_spatial import FAMILY,program,decode
from search_adapter import GateRotations
from vendor.reasoning_cegis import CandidateStream

PREDICATES={("at",4),("h",4),("fixed",3),("wall",1)}

def relaxed_lower(stage):
    relaxed=deepcopy(stage)
    for layer in relaxed["layers"]:
        layer["blocks"]=[b for b in layer["blocks"] if not b["fixed"] or b.get("ice")]
    # The relaxed board need not be a stable playable initial state.
    # Removed ordinary fixed obstacles only widen the optimistic graph.
    return GateRotations(relaxed)(relaxed)

def footprint(stage,path):
    n=stage["n"];depth=len(stage["layers"]);turns=[0]*depth;cells=set()
    def add(z,x,y):
        for _ in range(turns[z]%4):
            x,y=y,n-1-x
        # ASP frame: clockwise relative to initial world on layer zero.
        if z==0: x,y=n-1-y,x
        cells.add((z,x,y))
    def lanes(state):
        for x in {q[1] for q in actors(state).values()}:
            for z in range(depth):
                for y in range(n): add(z,x,y)
    s=initial(stage);lanes(s)
    for a in path:
        if a not in actions(s): raise ValueError("illegal witness")
        child,_,trace=transition(s,a)
        z=a["z"]
        if a["kind"]=="rotate": turns[z]=(turns[z]+a["d"])%4
        else:
            for x,y in trace[0]["after"]["layers"][z]["blocks"][a["i"]]["cells"]:
                add(z,x,y)
        lanes(trace[0]["after"])
        s=child
    if not s["clear"]: raise ValueError("nonclearing witness")
    return cells

def generalize(stage,family,proof,pending):
    if proof["status"]!="counterexample" or stage.get("winds") or any(l.get("winds") for l in stage["layers"]):
        return None
    path=proof["avoid"]["path"]
    # Only families with fixed movable-piece indices, no comparison
    # history, or path too short for that history pattern.
    if family not in VACANCY and not (family in ("rock-control","freeze-control") and len(path)<3):
        return None
    if proof["normal"]["depth"]!=len(path) or relaxed_lower(stage)!=len(path):
        return None
    if not replay_avoid(initial(stage),family,path,len(path)):
        raise RuntimeError("invalid counterexample witness")
    cells=footprint(stage,path)
    retained=[]; dropped=[]
    for literal in pending:
        atom=literal.removeprefix("not ")
        if atom.startswith("fixed("):
            q=tuple(map(int,atom[6:-1].split(",")))
            if q not in cells:
                dropped.append(literal);continue
        retained.append(literal)
    if not dropped: return None
    return dict(literals=retained,omitted_fixed=dropped,
                footprint=sorted(cells),lower=len(path),witness=path,
                method="wind-free-column-footprint-and-common-lower-bound")

def assignment_from_clause(clause):
    if not clause.startswith(":- ") or not clause.endswith("."):
        raise ValueError("unexpected assignment clause")
    # Atoms have commas within parentheses, but separator includes space.
    return tuple(clause[3:-1].split(", "))

def compare_pool(output,baseline,n=4,maxfixed=2,cap=2500):
    """Same finite pool, already individually verified in baseline.
    Re-run actual solver with partial nogoods and cross-check every skipped
    model against the reference. Pool construction is an audit harness,
    not part of production timing or proof of large-board performance.
    """
    output=Path(output);baseline=Path(baseline)
    output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()): raise ValueError("use empty output")
    summaries=[]
    for family in FAMILY:
        old=json.loads((baseline/(family+".json")).read_text(encoding="utf-8"))
        records=old["rows"]
        assignments={frozenset(assignment_from_clause(r["exact_assignment_exclusion"])):r for r in records}
        if len(assignments)!=len(records): raise RuntimeError("duplicate input")
        if not records: continue
        depth,source=program(family,n,maxfixed)
        # Bound both treatments to exactly the reference pool.
        restrict="\n".join("in_pool :- "+", ".join(sorted(x))+"." for x in assignments)+"\n:- not in_pool.\n"
        started=time.perf_counter()
        stream=CandidateStream(source+restrict,dict(n=n,depth=depth,maxfixed=maxfixed),PREDICATES)
        processed=set(); covered=set(); learned=[]; rows=[]; cache=[];known=set()
        while True:
            model=stream.next()
            if model is None: break
            identity=frozenset(stream.pending)
            if identity in processed or identity in covered or identity not in assignments:
                raise RuntimeError("unexpected model after nogood")
            stage,target=decode(model,n,depth,family)
            from reasoning_spatial import replay
            local=replay(stage,target,family)
            if local["status"] in ("local-effect-verified","partial-effect-verified"):
                proof=certify(stage,family,cap,cache)
            else: proof=dict(status="template-mismatch")
            ref=assignments[identity]["proof"]
            if proof["status"]!=ref["status"] and "incomplete" not in (proof["status"],ref["status"]):
                raise RuntimeError("reference disagreement")
            processed.add(identity)
            status=proof["status"]
            if status=="counterexample":
                path=proof["avoid"]["path"]; token=json.dumps(path,sort_keys=True)
                if token not in known: known.add(token);cache.append(path)
            verdict="accepted" if status=="effect-certified" else ("deferred" if status in ("incomplete","alternative-unverified") else "rejected")
            certificate=generalize(stage,family,proof,stream.pending)
            if certificate:
                lits=frozenset(certificate["literals"])
                matched={x for x in assignments if lits<=x and x not in processed and x not in covered}
                # Independently replay the generalized witness against every
                # covered member of this audit pool. Not used to derive cube.
                for x in matched:
                    other=assignments[x]
                    op=other["proof"]
                    if op["status"] not in ("counterexample","template-mismatch","incomplete"):
                        raise RuntimeError("unsafe generalized exclusion")
                    if op.get("normal",{}).get("depth",certificate["lower"])!=certificate["lower"]:
                        raise RuntimeError("generalized shortest mismatch")
                    if relaxed_lower(other["stage"])!=certificate["lower"] or not replay_avoid(
                            initial(other["stage"]),family,certificate["witness"],certificate["lower"]):
                        raise RuntimeError("generalized witness mismatch")
                covered.update(matched)
                learned.append(dict(certificate=certificate,pool_skipped=len(matched)))
                stream.record("rejected",certificate["literals"])
            else:
                stream.record(verdict)
            rows.append(dict(stage=stage,proof=proof))
        if processed|covered!=set(assignments):
            raise RuntimeError("pool not fully accounted for")
        row=dict(family=family,pool=len(records),processed=len(processed),skipped=len(covered),
                 generalized_clauses=len(learned),seconds=round(time.perf_counter()-started,4),
                 baseline_seconds=old["summary"]["seconds"],
                 certified=sum(r["proof"]["status"]=="effect-certified" for r in rows),
                 baseline_certified=sum(r["proof"]["status"]=="effect-certified" for r in records),
                 normal_expanded=sum(r["proof"].get("normal",{}).get("expanded",0) for r in rows),
                 avoid_expanded=sum(r["proof"].get("avoid",{}).get("expanded",0) for r in rows))
        print("cube comparison",json.dumps(row),flush=True)
        (output/(family+".json")).write_text(json.dumps(dict(summary=row,learned=learned,rows=rows),indent=2),encoding="utf-8")
        summaries.append(row)
    (output/"summary.json").write_text(json.dumps(summaries,indent=2),encoding="utf-8")
    return summaries

if __name__=="__main__":
    import argparse
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",required=True)
    p.add_argument("--baseline",required=True)
    args=p.parse_args()
    compare_pool(args.output,args.baseline)
