"""Compare replay screening and exact proof of preplanned cave routes.

All proposals are counted. Rejected designs are not labeled unsolvable.
Only the experiment's proof admission is screened; the production engine
is not modified and its search is never subject to this time checkpoint.
"""
import argparse
import json
import time
from pathlib import Path
from generate import atomic_json, digest
from plan_cave_routing import ROUTES,construct
from benchmark_plan_compound import evaluate

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--proof-seconds",type=float,default=8)
    p.add_argument("--sizes",type=int,nargs="+",default=[5,8,12])
    a=p.parse_args()
    if a.proof_seconds<=0 or any(not 5<=n<=12 for n in a.sizes) or len(set(a.sizes))!=len(a.sizes):
        p.error("positive checkpoint and distinct sizes 5..12 required")
    a.output.mkdir(parents=True,exist_ok=True)
    if any(a.output.iterdir()): p.error("use empty output folder")
    rows=[]
    for n in a.sizes:
        for route in ROUTES:
            # Fixed collision distance across the four geometries, before
            # examining any witness. This is not a randomized experiment.
            start=time.perf_counter()
            stage,witness,plan,proposal,trace=construct(n,route)
            if proposal=="witness-verified":
                row=evaluate(stage,witness,plan,"plan-first",proposal,trace,
                             a.output,a.proof_seconds,start)
                row["proof_admitted"]=True
            else:
                row=dict(family=route,size=n,layers=3,proposal=proposal,
                         status="design-rejected",proof_admitted=False,
                         witness_length=None if witness is None else len(witness),
                         steps=trace,total_seconds=round(time.perf_counter()-start,4))
                if stage is not None:
                    row["stage_id"]=digest(stage)
                if witness is not None:
                    atomic_json(a.output/f"feasible-{route}-{n}-rejected.json",
                         dict(stage=stage,path=witness,shortest=None,
                              proof_status="feasible-only"))
            rows.append(row)
            print("cave route comparison",json.dumps(row),flush=True)
            atomic_json(a.output/"comparison.json",dict(format="cave-routing-v27",
                proof_seconds=a.proof_seconds,rows=rows))
    summary=dict(proposals=len(rows),verified_plans=sum(r["proof_admitted"] for r in rows),
                 accepted=sum(r["status"]=="accepted" for r in rows),
                 paused=sum(r["status"]=="paused-benchmark" for r in rows),
                 design_rejected=sum(r["status"]=="design-rejected" for r in rows),
                 seconds=round(sum(r["total_seconds"] for r in rows),4))
    print("cave route summary",json.dumps(summary),flush=True)

if __name__=="__main__":
    main()
