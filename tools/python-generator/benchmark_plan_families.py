"""Exploratory paired family/scale experiment (not production generation)."""
import argparse
import json
import tempfile
import time
from pathlib import Path
from benchmark_scale_completion import run, certificate
from generate import prepare_candidate, atomic_json, digest
from natural_rules import initial, UnstableStart
from plan_families import SPECS, construct
from witness_shortening import shorten

def control_config(stage,plan):
    layers=stage["layers"]
    ordinary=[sum(len(b["cells"]) for b in l["blocks"] if not b.get("ice")) for l in layers]
    movable=[sum(len(b["cells"]) for b in l["blocks"] if not b["fixed"] and not b.get("ice")) for l in layers]
    return dict(size=stage["n"],layers=len(layers),count=1,seed=25,
                ordinary_cells=ordinary,movable_cells=movable,
                shapes=["single","domino","line3","L3"],
                gimmicks=dict(ice=sum(bool(b.get("ice")) for l in layers for b in l["blocks"]),
                              water=len(stage["waters"]),stone=len(stage["stones"]),
                              cave=sum(len(l["caves"]) for l in layers),wind=len(stage["winds"])),
                required_events=plan["required_events"],min_moves=plan["minimum"],
                construction="witness-targeted")

def evaluate(stage,witness,plan,mode,proposal,trace,folder,start,seconds):
    row=dict(family=plan["family"],size=plan["n"],layers=plan["depth"],
             minimum=plan["minimum"],scale_target=plan["scale_target"],required_events=plan["required_events"],
             mode=mode,proposal=proposal,trace=trace,
             witness_length=None if witness is None else len(witness),
             construction_seconds=round(time.perf_counter()-start,4))
    def finish(status):
        row["status"]=status
        row["total_seconds"]=round(time.perf_counter()-start,4)
        return row
    if stage is None:
        return finish("packing")
    row["stage_id"]=digest(stage)
    row["movable_pieces"]=sum(not b["fixed"] for l in stage["layers"] for b in l["blocks"])
    try:
        initial(stage)
    except UnstableStart:
        return finish("unstable")
    upper=shorten(stage,witness)
    row["upper_length"]=None if upper is None else len(upper)
    label=f'{plan["family"]}-{plan["n"]}-{mode}'
    if upper is not None:
        atomic_json(folder/f"feasible-{label}.json",
                    dict(stage=stage,path=upper,shortest=None,proof_status="feasible-only"))
    # Measure full proof even if the witness is too short, to identify which
    # motifs retain their required events. The time limit is experimental only.
    with tempfile.TemporaryDirectory() as tmp:
        result=run(stage,upper,plan["required_events"],Path(tmp),seconds)
    row.update({k:v for k,v in result.items() if k!="path"})
    if result["status"]!="solved":
        return finish(result["status"])
    row["shortest"]=len(result["path"])
    eligible=not result["avoidable_events"] and row["shortest"]>=plan["minimum"]
    row["meets_scale_target"]=not result["avoidable_events"] and row["shortest"]>=plan["scale_target"]
    atomic_json(folder/f"solved-{label}.json",
                dict(stage=stage,path=result["path"],shortest=row["shortest"],
                     avoidable_events=result["avoidable_events"],proof_status="shortest-verified"))
    if result["avoidable_events"]:
        return finish("avoidable-event")
    # Preserve a complete proof even when the target minimum is not met.
    dest=folder/f"certified-{label}.json"
    certificate(stage,result,plan["required_events"],dest)
    row["certificate"]=dest.name
    return finish("accepted" if eligible else "too-short")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--proof-seconds",type=float,default=8)
    p.add_argument("--native-only",action="store_true")
    a=p.parse_args()
    if a.proof_seconds<=0: p.error("positive proof seconds required")
    a.output.mkdir(parents=True,exist_ok=True)
    if any(a.output.iterdir()): p.error("use an empty output folder")
    rows=[]
    for family,(native,_,_,_) in SPECS.items():
        for n in ([native] if a.native_only else [native,8,12]):
            start=time.perf_counter()
            stage,w,plan,proposal,trace=construct(family,n)
            if n==native and proposal!="witness-verified":
                raise AssertionError(f"reference plan failed: {family}: {proposal}")
            config=control_config(stage,plan)
            for mode in ("plan-first","matched-forward"):
                if mode=="plan-first":
                    s,path,kind,steps=stage,w,proposal,trace
                else:
                    start=time.perf_counter()
                    s,path=prepare_candidate(config,1)
                    kind="witness-verified" if path is not None else "no-witness"
                    steps=[]
                row=evaluate(s,path,plan,mode,kind,steps,a.output,start,a.proof_seconds)
                if n==native and mode=="plan-first":
                    if row["status"]!="accepted" or row["shortest"]!=plan["minimum"]:
                        raise AssertionError(f"reference proof changed: {row}")
                rows.append(row)
                print("family comparison",json.dumps(row),flush=True)
                atomic_json(a.output/"comparison.json",dict(format="plan-families-v25",
                    proof_seconds=a.proof_seconds,rows=rows))

if __name__=="__main__":
    main()
