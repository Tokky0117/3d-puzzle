"""Compare ordered BFS, canonical BFS and A* on identical candidate.
Benchmarks may stop after a fixed number of expansions; production has no cap."""
import argparse
import json
import tempfile
import time
from pathlib import Path
from generate import candidate
from natural_rules import initial,key,successors
from search_adapter import canonical_key,RelaxedRotations
from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
from vendor.disk_bfs import solve
from vendor.disk_astar import solve as astar

def measure(root,mode,limit=None,avoid=None,depth=None):
    result={}; start=time.perf_counter()
    h=RelaxedRotations(root) if mode.endswith("astar") else None
    precompute=time.perf_counter()-start
    def progress(r):
        result.update(r)
        if limit is not None and r["expanded"]>=limit and r["status"]=="running":
            raise KeyboardInterrupt
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"search.sqlite"
        args=dict(signature=mode,key=key if mode=="bfs" else canonical_key,
                  goal=lambda s:s["clear"],successors=lambda s:successors(s,avoid),
                  max_depth=depth,record_path=avoid is None,batch_size=128,progress=progress)
        if mode.startswith("binary-"):
            args.update(key=binary_key,state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID)
        try:
            final=astar(p,root,heuristic=h,**args) if h else solve(p,root,**args)
            result.update(final)
            result["shortest"]=len(final["path"]) if final["status"]=="solved" and avoid is None else None
            result.pop("path")
        except KeyboardInterrupt: pass
        result["seconds"]=round(time.perf_counter()-start,3)
        result["heuristic_seconds"]=round(precompute,3)
        result["bytes"]=sum(f.stat().st_size for f in Path(d).iterdir())
    return result

def main():
    p=argparse.ArgumentParser(); p.add_argument("--expanded",type=int,default=2048); a=p.parse_args()
    from generate import load_config,HERE
    small=initial(candidate(load_config(HERE/"example.toml"),0))
    results={m:measure(small,m) for m in ("bfs","canonical-bfs","astar","binary-bfs","binary-astar")}
    assert {r["shortest"] for r in results.values()}=={6}
    print("small complete",json.dumps(results),flush=True)
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1))
    root=initial(candidate(c,1))
    print("large partial",json.dumps({m:measure(root,m,a.expanded) for m in ("bfs","canonical-bfs","astar","binary-bfs","binary-astar")}),flush=True)
if __name__=="__main__": main()
