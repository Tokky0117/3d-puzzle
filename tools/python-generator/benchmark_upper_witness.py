"""Compare verified upper-witness pruning without a production search cap."""
import json
import tempfile
import time
from pathlib import Path
from generate import prepare_candidate,load_config,HERE
from natural_rules import initial,labeled_successors
from root_codec import RootCodec,CODEC_ID
from search_adapter import RelaxedRotations
from vendor.disk_astar_proof import solve


def measure(root,witness,events,limit=None):
    start=time.perf_counter()
    codec=RootCodec(root)
    h=RelaxedRotations(root,access_aware=True)
    result={}
    def progress(report):
        result.update(report)
        if limit is not None and report["status"]=="running" and report["expanded"]>=limit:
            raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"proof.sqlite"
        try:
            answer=solve(p,root,signature="upper-benchmark",key=codec.key,
                         goal=lambda s:s["clear"],successors=labeled_successors,
                         heuristic=h,required_events=events,batch_size=128,progress=progress,
                         state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID,
                         upper_witness=witness)
            result.update(answer)
            result["shortest"]=len(result.pop("path")) if answer["status"]=="solved" else None
        except KeyboardInterrupt:
            pass
        result["seconds"]=round(time.perf_counter()-start,3)
        result["db_bytes"]=sum(f.stat().st_size for f in p.parent.iterdir())
    return result


def compare(c,limit=None):
    c={**c,"construction":"witness-chain"}
    for i in range(1,40,2):
        s,w=prepare_candidate(c,i)
        if w is not None:
            root=initial(s)
            break
    else:
        return {"status":"no-witness-in-sample"}
    events=c["required_events"]
    r={name:measure(root,path,events,limit) for name,path in (("unbounded",None),("bounded",w))}
    if limit is None:
        for k in ("status","shortest","avoidable_events"):
            assert r["unbounded"].get(k)==r["bounded"].get(k),(k,r)
    return dict(candidate=i,witness_length=len(w),results=r)


if __name__=="__main__":
    c=load_config(HERE/"example.toml")
    print("upper small",json.dumps(compare(c)),flush=True)
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1),
           required_events=["ice-break","wind"],min_moves=15)
    print("upper 8x8",json.dumps(compare(c,2048)),flush=True)
