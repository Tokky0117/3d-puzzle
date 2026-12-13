"""Measure composed plans, with a matched forward control.

The fixed time checkpoint is for the comparison only. A failed design or
incomplete proof is never treated as an accepted stage. A successful
certificate may still miss the minimum-moves target.
"""
import argparse
import json
import tempfile
import time
from pathlib import Path
from generate import prepare_candidate,atomic_json,digest
from natural_rules import initial,UnstableStart,labeled_successors
from plan_compound import FAMILIES,construct
from benchmark_plan_families import control_config
from benchmark_scale_completion import certificate
from search_adapter import GateRotations
from fast_root_codec import FastRootCodec,CODEC_ID
from vendor.disk_astar_proof import solve
from witness_shortening import shorten

def evaluate(stage,witness,plan,mode,proposal,steps,output,seconds,start):
    row=dict(family=plan["family"],size=plan["n"],layers=3,mode=mode,
             proposal=proposal,steps=steps,minimum=plan["minimum"],
             required_events=plan["required_events"],
             witness_length=None if witness is None else len(witness),
             construction_seconds=round(time.perf_counter()-start,4))
    def finish(status):
        row["status"]=status
        row["total_seconds"]=round(time.perf_counter()-start,4)
        return row
    if stage is None:
        return finish("packing")
    row["stage_id"]=digest(stage)
    label=f'{plan["family"]}-{plan["n"]}-{mode}'
    try:
        root=initial(stage)
    except UnstableStart:
        return finish("unstable")
    upper=shorten(stage,witness)
    row["upper_length"]=None if upper is None else len(upper)
    if upper is not None:
        atomic_json(output/f"feasible-{label}.json",
                    dict(stage=stage,path=upper,shortest=None,proof_status="feasible-only"))
    h=GateRotations(root); codec=FastRootCodec(root)
    progress={}; proof_start=time.perf_counter()
    with tempfile.TemporaryDirectory() as tmp:
        db=Path(tmp)/"proof.sqlite"
        def checkpoint(r):
            progress.update(r)
            if r["status"]=="running" and time.perf_counter()-proof_start>=seconds:
                raise KeyboardInterrupt()
        try:
            result=solve(db,root,signature="compound-v26",key=codec.key,
                         goal=lambda s:s["clear"],successors=labeled_successors,
                         heuristic=h,required_events=plan["required_events"],
                         batch_size=32,progress=checkpoint,state_pack=codec.pack,
                         state_unpack=codec.unpack,codec_id=CODEC_ID,upper_witness=upper)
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
    atomic_json(output/f"solved-{label}.json",dict(stage=stage,path=result["path"],
                shortest=row["shortest"],avoidable_events=result["avoidable_events"],
                proof_status="shortest-verified"))
    if row["avoidable_events"]:
        return finish("avoidable-event")
    dest=output/f"certified-{label}.json"
    certificate(stage,result,plan["required_events"],dest)
    record=json.loads(dest.read_text(encoding="utf-8"))
    record["conditions"]["search_mode"]="gate-bounded-astar-proof"
    record["conditions"]["minimum"]=plan["minimum"]
    atomic_json(dest,record)
    row["certificate"]=dest.name
    return finish("accepted" if row["shortest"]>=plan["minimum"] else "too-short")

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
        for family in FAMILIES:
            start=time.perf_counter()
            stage,witness,plan,proposal,steps=construct(n,family)
            plan["depth"]=3
            config=control_config(stage,plan)
            for mode in ("plan-first","matched-forward"):
                if mode=="plan-first":
                    s,w,kind,trace=stage,witness,proposal,steps
                else:
                    start=time.perf_counter()
                    s,w=prepare_candidate(config,1)
                    kind="witness-verified" if w is not None else "no-witness"
                    trace=[]
                row=evaluate(s,w,plan,mode,kind,trace,a.output,a.proof_seconds,start)
                rows.append(row)
                print("compound comparison",json.dumps(row),flush=True)
                atomic_json(a.output/"comparison.json",dict(format="compound-v26",
                     proof_seconds=a.proof_seconds,rows=rows))

if __name__=="__main__":
    main()
