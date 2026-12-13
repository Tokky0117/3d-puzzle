"""Compare access-aware and original admissible lower bounds.

Partial benchmark stops are not production limits.
"""
import json
import tempfile
import time
from pathlib import Path
from generate import candidate,load_config,HERE
from natural_rules import initial,labeled_successors,UnstableStart
from search_adapter import RelaxedRotations
from root_codec import RootCodec,CODEC_ID
from vendor.disk_astar_proof import solve

def measure(root,access,events,limit=None):
    start=time.perf_counter()
    h=RelaxedRotations(root,access_aware=access)
    prep=time.perf_counter()-start
    codec=RootCodec(root)
    result={}
    def progress(r):
        result.update(r)
        if limit is not None and r["status"]=="running" and r["expanded"]>=limit:
            raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"proof.sqlite"
        try:
            answer=solve(p,root,signature="access-benchmark",key=codec.key,
                         goal=lambda s:s["clear"],successors=labeled_successors,
                         heuristic=h,required_events=events,batch_size=128,progress=progress,
                         state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID)
            result.update(answer)
            result["shortest"]=len(result.pop("path")) if answer["status"]=="solved" else None
        except KeyboardInterrupt:
            pass
        result["seconds"]=round(time.perf_counter()-start,3)
        result["heuristic_seconds"]=round(prep,3)
        result["root_lower_bound"]=h(root)
        result["db_bytes"]=sum(f.stat().st_size for f in p.parent.iterdir())
    return result

def compare(root,events,limit=None):
    r={name:measure(root,flag,events,limit) for name,flag in (("original",False),("access",True))}
    if limit is None:
        for k in ("status","shortest","avoidable_events"):
            assert r["original"].get(k)==r["access"].get(k),(k,r)
    return r

if __name__=="__main__":
    c=load_config(HERE/"example.toml")
    print("bound small",json.dumps(compare(initial(candidate(c,0)),["ice-break","wind"])),flush=True)
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1))
    print("bound 8x8",json.dumps(compare(initial(candidate(c,1)),["ice-break","wind"],2048)),flush=True)
    c.update(size=12,layers=5,ordinary_cells=[50]*5,movable_cells=[35]*5)
    for i in range(20):
        stage=candidate(c,i)
        if stage is None:
            continue
        try:
            root=initial(stage)
        except UnstableStart:
            continue
        print("bound 12x12",json.dumps(dict(candidate=i,results=compare(root,["ice-break","wind"],512))),flush=True)
        break
    else:
        print("bound 12x12: no stable sample",flush=True)
