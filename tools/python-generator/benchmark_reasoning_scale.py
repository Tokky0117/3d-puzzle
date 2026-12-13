"""Matched BFS/A* experiment and sparse multi-scale/three-layer trials.

All limits are CI budgets. No speed or difficulty claim from a partial
proof. Local replay is a screen, not an acceptance condition on its own.
"""
import argparse,json,time
from collections import Counter
from copy import deepcopy
from pathlib import Path
from reasoning_cegis import certify
from reasoning_spatial import FAMILY,proposals,replay
from natural_rules import initial,actions,apply

def add_layer(stage):
    """Append an accessible-entry layer with a covered, distinct exit.
    Existing physics is used again; prior certificates are not inherited.
    """
    s=deepcopy(stage)
    n=s["n"]
    x,y=s["layers"][-1]["holes"][0]
    q=[n-1-x,n-1-y]
    if q==[x,y]: q=[(x+1)%n,y]
    s["layers"].append(dict(holes=[q],blocks=[dict(fixed=False,cells=[q[:]])],caves=[]))
    return s

def totals(rows):
    return dict(counts=dict(Counter(r["proof"]["status"] for r in rows)),
                seconds=round(sum(r["seconds"] for r in rows),4),
                expanded=sum(sum(r["proof"].get(k,{}).get("expanded",0)
                                 for k in ("normal","avoid","alternative")) for r in rows),
                certified_min15=sum(r["proof"]["status"]=="effect-certified" and
                                    r["proof"]["normal"]["depth"]>=15 for r in rows),
                max_certified_depth=max((r["proof"]["normal"]["depth"] for r in rows
                    if r["proof"]["status"]=="effect-certified"),default=0))

def evaluate(stage,family,method,cap):
    start=time.perf_counter()
    result=certify(stage,family,cap,method=method)
    elapsed=time.perf_counter()-start
    for name in ("normal","avoid","alternative"):
        p=result.get(name,{})
        if p.get("status")!="solved":continue
        s=initial(stage)
        for a in p["path"]:
            if a not in actions(s):raise RuntimeError("illegal witness")
            s,_=apply(s,a)
        if not s["clear"]:raise RuntimeError("nonclearing witness")
    return dict(stage=stage,family=family,proof=result,seconds=elapsed)

def compare(output,budget=8,cap=2500):
    output=Path(output);output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()):raise ValueError("use empty output")
    summary=[]
    for n in (4,8,12):
        for depth_mode in ("native","three-layer"):
            for family in FAMILY:
                rows=[];baseline=[];screen=Counter()
                for stage,target in proposals(family,n,2,budget):
                    if depth_mode=="three-layer":
                        while len(stage["layers"])<3: stage=add_layer(stage)
                    local=replay(stage,target,family)
                    screen[local["status"]]+=1
                    if local["status"] not in ("local-effect-verified","partial-effect-verified"):
                        continue
                    r=evaluate(stage,family,"astar",cap);rows.append(r)
                    if n==4 and depth_mode=="native":
                        b=evaluate(stage,family,"bfs",cap);baseline.append(b)
                        x,y=b["proof"],r["proof"]
                        if x.get("normal",{}).get("status")=="solved" and y.get("normal",{}).get("status")=="solved":
                            if x["normal"]["depth"]!=y["normal"]["depth"]:raise RuntimeError("shortest disagreement")
                        if x["status"]!="incomplete" and y["status"]!="incomplete" and x["status"]!=y["status"]:
                            # Two equally short non-rise paths can differ in
                            # whether a movable wall is used. Treat that
                            # witness-dependent acceptance as unverified.
                            if family!="rise-around" or {x["status"],y["status"]}!={"effect-certified","alternative-unverified"}:
                                raise RuntimeError("proof disagreement")
                row=dict(n=n,depth_mode=depth_mode,family=family,screen=dict(screen),
                         astar=totals(rows),bfs=totals(baseline) if baseline else None)
                (output/f"{n}-{depth_mode}-{family}.json").write_text(
                    json.dumps(dict(summary=row,astar=rows,bfs=baseline),indent=2),encoding="utf-8")
                print("scale proof",json.dumps(row),flush=True)
                summary.append(row)
    (output/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf-8")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",required=True)
    p.add_argument("--budget",type=int,default=8)
    p.add_argument("--state-cap",type=int,default=2500)
    a=p.parse_args()
    compare(a.output,a.budget,a.state_cap)
