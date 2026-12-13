"""Bounded *benchmark*, not a limit on production generation."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

HERE=Path(__file__).resolve().parent
def measure(engine,expanded):
    sys.path.insert(0,str(engine))
    from generate import candidate
    from natural_rules import initial,key,successors
    from vendor.disk_bfs import solve
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,
           movable_cells=[15]*3,shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1))
    root=initial(candidate(c,1))
    report={}
    def progress(r):
        report.update(r)
        if r["expanded"]>=expanded: raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as folder:
        p=Path(folder)/"normal.sqlite"; start=time.perf_counter()
        try:
            result=solve(p,root,signature="benchmark",key=key,goal=lambda s:s["clear"],
                         successors=successors,batch_size=128,progress=progress)
            report.update({k:v for k,v in result.items() if k!="path"})
        except KeyboardInterrupt: pass
        report["seconds"]=round(time.perf_counter()-start,3)
        report["bytes"]=sum(f.stat().st_size for f in Path(folder).glob("*") if f.is_file())
    print(json.dumps(report))
def main():
    p=argparse.ArgumentParser(); p.add_argument("--baseline",type=Path)
    p.add_argument("--engine",type=Path); p.add_argument("--expanded",type=int,default=2048)
    a=p.parse_args()
    if a.engine: measure(a.engine.resolve(),a.expanded); return
    if not a.baseline: p.error("--baseline required")
    def run(engine):
        return json.loads(subprocess.check_output([sys.executable,str(Path(__file__).resolve()),
            "--engine",str(engine.resolve()),"--expanded",str(a.expanded)],encoding="utf-8"))
    # Put engine first, even for old imports; separate processes avoid module cache.
    old=run(a.baseline); new=run(HERE)
    for k in ("status","expanded","visited"):
        if old[k]!=new[k]: raise AssertionError((k,old,new))
    print(json.dumps(dict(baseline=old,optimized=new,
        speed_ratio=round(old["seconds"]/max(new["seconds"],0.001),3),
        size_ratio=round(old["bytes"]/max(new["bytes"],1),3)),indent=2))
if __name__=="__main__": main()
