"""Compare exact serial and speculative parallel A-star on identical states."""
import json
import tempfile
import time
from contextlib import nullcontext
from pathlib import Path
from generate import candidate,load_config,HERE
from natural_rules import initial,labeled_successors
from fast_root_codec import FastRootCodec,CODEC_ID
from search_adapter import RelaxedRotations
from vendor.disk_astar_proof import solve
from vendor.transition_pool import TransitionPool


def measure(root,required,workers,limit=None):
    start=time.perf_counter()
    codec=FastRootCodec(root)
    h=RelaxedRotations(root,access_aware=True)
    result={}
    def progress(report):
        result.update(report)
        if limit is not None and report["status"]=="running" and report["expanded"]>=limit:
            raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as d:
        folder=Path(d)
        ctx=TransitionPool(labeled_successors,workers) if workers>1 else nullcontext(None)
        with ctx as pool:
            try:
                r=solve(folder/"proof.sqlite",root,signature="benchmark",key=codec.key,heuristic=h,
                        goal=lambda s:s["clear"],successors=labeled_successors,
                        required_events=required,batch_size=128,progress=progress,
                        state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID,
                        batch_successors=pool.expand if pool else None)
                result.update(r)
                result["shortest"]=len(result.pop("path"))
            except KeyboardInterrupt:
                # Measurement checkpoint only, not a production proof.
                pass
        result["seconds"]=round(time.perf_counter()-start,3)
        result["db_bytes"]=sum(p.stat().st_size for p in folder.iterdir())
    return result


def main():
    c=load_config(HERE/"example.toml")
    root=initial(candidate(c,0))
    r={str(w):measure(root,c["required_events"],w) for w in (1,2,4)}
    assert len({(x["status"],x["shortest"],tuple(x["avoidable_events"]),x["expanded"],x["visited"],x["reopened"],x["db_bytes"]) for x in r.values()})==1
    print("parallel astar small complete",json.dumps(r),flush=True)
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1))
    root=initial(candidate(c,1))
    r={str(w):measure(root,["ice-break","wind"],w,2048) for w in (1,2,4)}
    assert len({(x["status"],x["expanded"],x["visited"]) for x in r.values()})==1
    print("parallel astar large partial",json.dumps(r),flush=True)


if __name__=="__main__":
    main()
