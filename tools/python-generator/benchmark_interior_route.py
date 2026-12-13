"""Paired exact proof of an interior wind turn and cave-removal control.

The construction and removal are experimental stages only. Neither
resource checkpoints nor the intervention affect production rules.
"""
import argparse
import json
import time
from pathlib import Path
from generate import atomic_json,digest
from plan_interior_route import construct,without_cave,replay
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
        for x,y in ((1,2),(2,3)):
            start=time.perf_counter()
            stage,witness,plan,proposal,steps=construct(n,x,y)
            label=f'{plan["family"]}-{n}'
            record=dict(size=n,turn=plan["turn"],goal=plan["goal"],
                        family=plan["family"],stage_id=digest(stage),
                        proposal=proposal,steps=steps)
            if proposal!="witness-verified":
                record["status"]="design-rejected"
                record["construction_seconds"]=round(time.perf_counter()-start,4)
                if witness is not None:
                    atomic_json(a.output/f"feasible-{label}-rejected.json",
                                dict(stage=stage,path=witness,shortest=None,
                                     proof_status="feasible-only"))
            else:
                original=evaluate(stage,witness,plan,"plan-first",proposal,steps,
                                  a.output,a.proof_seconds,start)
                record["original"]=original
                start=time.perf_counter()
                control=without_cave(stage)
                path,status,trace,_=replay(control,witness)
                control_plan={**plan,"required_events":["ice-break","wind"]}
                removed=evaluate(control,path,control_plan,"cave-removed",status,trace,
                                 a.output,a.proof_seconds,start)
                record["control"]=removed
                record["design_path_clears_without_cave"]=path is not None
                record["status"]="paired-proof"
                original_file=a.output/f"solved-{label}-plan-first.json"
                if original_file.is_file():
                    shortest_path=json.loads(original_file.read_text(encoding="utf-8"))["path"]
                    transfer,transfer_status,_,_=replay(control,shortest_path)
                    record["shortest_witness_transfer"]=transfer_status
                    record["shortest_witness_clears_without_cave"]=transfer is not None
                if "shortest" in original and "shortest" in removed:
                    record["shortest_delta"]=original["shortest"]-removed["shortest"]
                # Unsolvable is an exact search result, not a replay failure.
                record["control_proved_unsolvable"]=removed["status"]=="unsolvable"
                record["control_proof_incomplete"]=removed["status"]=="paused-benchmark"
            rows.append(record)
            print("interior route comparison",json.dumps(record),flush=True)
            atomic_json(a.output/"comparison.json",dict(format="interior-route-v28",
                proof_seconds=a.proof_seconds,rows=rows))
    print("interior route summary",json.dumps(dict(
        proposals=len(rows),verified_plans=sum("original" in r for r in rows),
        accepted=sum(r.get("original",{}).get("status")=="accepted" for r in rows),
        removed_unsolvable=sum(r.get("control_proved_unsolvable",False) for r in rows),
        removed_incomplete=sum(r.get("control_proof_incomplete",False) for r in rows))),
        flush=True)

if __name__=="__main__":
    main()
