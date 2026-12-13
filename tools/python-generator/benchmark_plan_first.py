"""Controlled comparison of solution-first and forward generation.

Same geometry, minimum moves and required ice/wind events; old dense and
matched sparse controls use the existing targeted construction. Sample and
time budgets are benchmark-only, never production search cutoffs. Report
paused separately from rejected. No tuning of samples after the result.
"""
import argparse
import json
import tempfile
import time
from pathlib import Path
from generate import prepare_candidate,digest,atomic_json
from natural_rules import initial,UnstableStart,actions,apply,labeled_successors
from plan_first import construct
from search_adapter import GateRotations,candidate_priority
from fast_root_codec import FastRootCodec,CODEC_ID
from vendor.disk_astar_proof import solve
from witness_shortening import shorten,trace

EVENTS=["ice-break","wind"]
MODES=("dense-forward","sparse-forward","plan-first")


def config(n,depth,minimum,mode):
    fill=(n*n*35+50)//100
    if mode=="dense-forward":
        ordinary=[fill]*depth
        movable=[(fill*70+50)//100]*depth
    else:
        # Match the constructive motif's ordinary cells and movable cells.
        ordinary=[4]*(depth-1)+[0]
        movable=[3]*(depth-1)+[0]
    return dict(size=n,layers=depth,count=1,seed=24,ordinary_cells=ordinary,
                movable_cells=movable,shapes=["single","domino","line3","L3"],
                gimmicks=dict(ice=1,water=0,stone=0,cave=0,wind=1),
                required_events=EVENTS,min_moves=minimum,construction="witness-targeted")


def certificate(stage,result,c,i):
    root=initial(stage)
    state=root
    events=set()
    for a in result["path"]:
        assert a in actions(state)
        state,new=apply(state,a)
        events.update(new)
    assert state["clear"] and not state["failed"]
    assert set(EVENTS)<=events
    d=len(result["path"])
    return dict(stage=stage,stage_id=digest(stage),candidate=i,path=result["path"],
        shortest=d,search={k:v for k,v in result.items() if k!="path"},
        proofs=[dict(event=e,maxMoves=d,without=dict(status="no-solution-within-depth",
            method="shared-shortest-prefix",expanded=result["expanded"],visited=result["visited"]))
            for e in EVENTS],events=sorted(events),
        conditions={**c,"search_mode":"gate-bounded-astar-proof"},quality="not-evaluated")


def evaluate(n,depth,minimum,mode,i,seconds,folder):
    start=time.perf_counter()
    c=config(n,depth,minimum,mode)
    plan=None
    if mode=="plan-first":
        # Prefer different ice coordinates before reflected variants.
        variants=list(range(0,2*(n-3),2))+list(range(1,2*(n-3),2))
        stage,witness,plan,proposal=construct(n,depth,variants[i])
    else:
        stage,witness=prepare_candidate(c,i)
        proposal="witness-verified" if witness is not None else "no-witness"
    row=dict(index=i,proposal=proposal,witness_length=None if witness is None else len(witness),
             shortened_length=None,shortest=None,expanded=0,visited=0,db_bytes=0)
    if plan is not None:
        row["motif_variant"]=plan["variant"]
        row["ice_coordinate"]=plan["ice_x"]
        row["reflected"]=plan["mirror"]
    row["construction_seconds"]=round(time.perf_counter()-start,4)
    def finish(status):
        row["status"]=status
        row["total_seconds"]=round(time.perf_counter()-start,4)
        return row
    if stage is None:
        return finish("packing")
    row["ordinary_cells"]=sum(len(b["cells"]) for l in stage["layers"] for b in l["blocks"] if not b.get("ice"))
    row["movable_pieces"]=sum(not b["fixed"] for l in stage["layers"] for b in l["blocks"])
    row["stage_id"]=digest(stage)
    try:
        root=initial(stage)
    except UnstableStart:
        return finish("unstable")
    # A failed designed path is not a proof of unsolvability. Keep the
    # board and search without an upper bound, just like the controls.
    _,rejected=candidate_priority(root,c)
    if rejected is not None:
        return finish(rejected)
    upper=shorten(stage,witness)
    if upper is not None:
        row["shortened_length"]=len(upper)
        if len(upper)<minimum:
            trace(stage,upper)
            return finish("too-short-witness")
    h=GateRotations(root)
    codec=FastRootCodec(root)
    proof_start=time.perf_counter()
    progress={}
    with tempfile.TemporaryDirectory() as tmp:
        db=Path(tmp)/"proof.sqlite"
        def checkpoint(r):
            progress.update(r)
            if r["status"]=="running" and time.perf_counter()-proof_start>=seconds:
                raise KeyboardInterrupt()
        try:
            result=solve(db,root,signature="plan-first-experiment-v1",key=codec.key,
                goal=lambda s:s["clear"],successors=labeled_successors,
                heuristic=h,required_events=EVENTS,batch_size=32,progress=checkpoint,
                state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID,
                upper_witness=upper)
            progress.update(result)
        except KeyboardInterrupt:
            result=None
        row["db_bytes"]=sum(p.stat().st_size for p in db.parent.glob("proof.sqlite*"))
    row.update(expanded=progress.get("expanded",0),visited=progress.get("visited",0),
               proof_seconds=round(time.perf_counter()-proof_start,4))
    if result is None:
        return finish("paused-benchmark")
    if result["status"]!="solved":
        return finish(result["status"])
    row["shortest"]=len(result["path"])
    row["avoidable_events"]=result["avoidable_events"]
    if row["shortest"]<minimum:
        return finish("too-short")
    if result["avoidable_events"]:
        return finish("avoidable-event")
    record=certificate(stage,result,c,i)
    dest=folder/f"accepted-{n}x{n}-{depth}-{mode}-{i}.json"
    atomic_json(dest,record)
    row["certificate"]=dest.name
    return finish("accepted")


def aggregate(rows):
    from collections import Counter
    counts=dict(Counter(r["status"] for r in rows))
    accepted=[r for r in rows if r["status"]=="accepted"]
    total=sum(r["total_seconds"] for r in rows)
    return dict(samples=len(rows),witnesses=sum(r["witness_length"] is not None for r in rows),
                exact_solved=sum(r["shortest"] is not None for r in rows),
                accepted=len(accepted),unique_accepted=len({r["stage_id"] for r in accepted}),
                paused=counts.get("paused-benchmark",0),status_counts=counts,
                total_seconds=round(total,3),
                seconds_per_accepted=round(total/len(accepted),3) if accepted else None,
                expanded=sum(r["expanded"] for r in rows),visited=sum(r["visited"] for r in rows),
                accepted_shortest=[r["shortest"] for r in accepted],
                accepted_expanded=[r["expanded"] for r in accepted],
                accepted_motif_variants_without_reflection=len({r["ice_coordinate"] for r in accepted if "ice_coordinate" in r}))


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--samples",type=int,default=4)
    p.add_argument("--proof-seconds",type=float,default=5)
    p.add_argument("--case",choices=("small","large","both"),default="both")
    a=p.parse_args()
    if not 1<=a.samples<=4 or a.proof_seconds<=0:
        p.error("samples 1..4 and positive proof seconds required")
    a.output.mkdir(parents=True,exist_ok=True)
    if any(a.output.iterdir()):
        p.error("use an empty benchmark output folder")
    cases=[(5,3,10),(8,3,15)]
    if a.case=="small": cases=cases[:1]
    elif a.case=="large": cases=cases[1:]
    reports=[]
    for n,depth,minimum in cases:
        for mode in MODES:
            rows=[]
            for i in range(a.samples):
                row=evaluate(n,depth,minimum,mode,i,a.proof_seconds,a.output)
                rows.append(row)
                print("plan comparison row",json.dumps(dict(size=n,layers=depth,mode=mode,**row)),flush=True)
            summary=dict(size=n,layers=depth,minimum=minimum,mode=mode,**aggregate(rows))
            reports.append(dict(summary=summary,rows=rows))
            print("plan comparison summary",json.dumps(summary),flush=True)
            atomic_json(a.output/"comparison.json",dict(format="plan-first-experiment-v1",
                proof_seconds_per_candidate=a.proof_seconds,required_events=EVENTS,reports=reports))

if __name__=="__main__":
    main()
