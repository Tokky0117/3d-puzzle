"""Compare shared A-star with shared BFS at identical partial budgets.

The measurement stops are not production search limits.
"""
import json
import tempfile
import time
from pathlib import Path
from generate import candidate
from natural_rules import initial,labeled_successors
from search_adapter import RelaxedRotations
from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
from vendor.disk_proof import solve as bfs
from vendor.disk_astar_proof import solve as astar

def measure(root,mode,limit):
    start=time.perf_counter()
    h=RelaxedRotations(root) if mode=="astar" else None
    prep=time.perf_counter()-start
    result={}
    def progress(report):
        result.update(report)
        if report["status"]=="running" and report["expanded"]>=limit:
            raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"search.sqlite"
        args=dict(signature=mode,key=binary_key,goal=lambda s:s["clear"],
                  successors=labeled_successors,required_events=["ice-break","wind"],
                  state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID,
                  progress=progress,batch_size=128)
        try:
            r=astar(p,root,heuristic=h,**args) if h else bfs(p,root,**args)
            result.update(r)
            result["shortest"]=len(result.pop("path")) if r["status"]=="solved" else None
        except KeyboardInterrupt:
            pass
        result["seconds"]=round(time.perf_counter()-start,3)
        result["heuristic_seconds"]=round(prep,3)
        result["bytes"]=sum(f.stat().st_size for f in Path(d).iterdir())
    return result

if __name__=="__main__":
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1))
    root=initial(candidate(c,1))
    print("shared 8x8 partial",json.dumps({m:measure(root,m,2048) for m in ("bfs","astar")}),flush=True)
