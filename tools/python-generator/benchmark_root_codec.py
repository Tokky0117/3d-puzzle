"""Compare exact candidate-scoped templates against the previous codec.

The partial expansion target is a benchmark stop, never a production limit.
"""
import json
import tempfile
import time
from pathlib import Path
from generate import candidate,load_config,HERE
from natural_rules import initial,labeled_successors,UnstableStart
from search_adapter import RelaxedRotations
from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
from root_codec import RootCodec,CODEC_ID as ROOT_CODEC_ID
from vendor.disk_astar_proof import solve


def measure(root,mode,events,limit=None):
    start=time.perf_counter()
    h=RelaxedRotations(root)
    args=dict(key=binary_key,state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID)
    if mode=="compact":
        codec=RootCodec(root)
        args.update(key=codec.key,state_pack=codec.pack,state_unpack=codec.unpack,codec_id=ROOT_CODEC_ID)
    result={}
    def progress(r):
        result.update(r)
        if limit is not None and r["status"]=="running" and r["expanded"]>=limit:
            raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as d:
        folder=Path(d)
        try:
            answer=solve(folder/"proof.sqlite",root,signature=mode,goal=lambda s:s["clear"],
                successors=labeled_successors,heuristic=h,required_events=events,
                batch_size=128,progress=progress,**args)
            result.update(answer)
            result["shortest"]=len(result.pop("path")) if answer["status"]=="solved" else None
        except KeyboardInterrupt:
            pass
        result["seconds"]=round(time.perf_counter()-start,3)
        result["db_bytes"]=sum(p.stat().st_size for p in folder.iterdir())
        result["root_key_bytes"]=len(args["key"](root))
        result["root_state_bytes"]=len(args["state_pack"](root))
    return result


def compare(root,events,limit=None):
    results={m:measure(root,m,events,limit) for m in ("binary","compact")}
    for k in ("status","expanded","visited","reopened","shortest","avoidable_events"):
        assert results["binary"].get(k)==results["compact"].get(k),(k,results)
    return results


if __name__=="__main__":
    c=load_config(HERE/"example.toml")
    print("codec small",json.dumps(compare(initial(candidate(c,0)),["ice-break","wind"])),flush=True)
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1))
    print("codec 8x8",json.dumps(compare(initial(candidate(c,1)),["ice-break","wind"],2048)),flush=True)
