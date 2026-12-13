"""Scale verification: full controlled fixtures plus a real generated candidate.

Time is a benchmark checkpoint, not a production search limit. Dense
candidate DB remains in --output and can be resumed with the same settings.
"""
import argparse
import json
import time
from pathlib import Path
from generate import prepare_candidate,load_config,HERE,digest
from natural_rules import initial,labeled_successors,apply
from fast_root_codec import FastRootCodec,CODEC_ID
from search_adapter import RelaxedRotations
from vendor.disk_astar_proof import solve
from witness_shortening import shorten,trace


def controlled(n,depth):
    # Same nontrivial forced slide/ice-break and one rotation per layer,
    # independent of the board dimensions. Sparse fixture, not a random stage.
    layers=[dict(holes=[[n-1,n-1]],blocks=[],caves=[]) for _ in range(depth)]
    layers[0]["blocks"]=[dict(fixed=True,ice=True,cells=[[2,n-1]])]
    return dict(n=n,layers=layers,ball=dict(z=0,p=[0,n-1]),
                waters=[],stones=[],winds=[])


def run(stage,witness,required,folder,seconds=None):
    folder.mkdir(parents=True,exist_ok=True)
    root=initial(stage)
    codec=FastRootCodec(root)
    h=RelaxedRotations(root,access_aware=True)
    report={}
    start=time.perf_counter()
    def progress(r):
        report.update(r)
        if seconds is not None and r["status"]=="running" and time.perf_counter()-start>=seconds:
            raise KeyboardInterrupt()
    try:
        r=solve(folder/"proof.sqlite",root,signature="scale-v19",key=codec.key,
                goal=lambda s:s["clear"],successors=labeled_successors,
                heuristic=h,required_events=required,batch_size=128,
                progress=progress,state_pack=codec.pack,state_unpack=codec.unpack,
                codec_id=CODEC_ID,upper_witness=witness)
        report.update(r)
    except KeyboardInterrupt:
        report["status"]="paused-benchmark"
    report["seconds"]=round(time.perf_counter()-start,3)
    report["db_bytes"]=sum(p.stat().st_size for p in folder.glob("proof.sqlite*"))
    return report


def certificate(stage,r,required,path):
    assert r["status"]=="solved" and not r["avoidable_events"]
    solution=r["path"]
    state=initial(stage)
    events=set()
    for a in solution:
        state,new=apply(state,a)
        events.update(new)
    assert state["clear"] and set(required)<=events
    shortest=len(solution)
    record=dict(stage=stage,stage_id=digest(stage),path=solution,shortest=shortest,
                search={k:v for k,v in r.items() if k!="path"},
                proofs=[dict(event=e,maxMoves=shortest,without=dict(
                    status="no-solution-within-depth",method="shared-shortest-prefix",
                    expanded=r["expanded"],visited=r["visited"])) for e in required],
                events=sorted(events),conditions=dict(required_events=required,
                    search_mode="shortened-bounded-astar-proof"),
                quality="not-evaluated")
    path.write_text(json.dumps(record,indent=2),encoding="utf-8")


def dense_config(n,depth):
    fill=n*n*35//100
    return dict(size=n,layers=depth,count=10,seed=24,ordinary_cells=[fill]*depth,
                movable_cells=[fill*70//100]*depth,
                shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
                gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1),
                required_events=["ice-break","wind"],min_moves=15,
                construction="witness-targeted")


def dense_sample(folder,seconds):
    c=dense_config(8,3)
    samples=[]
    start=time.perf_counter()
    for i in range(1,40,2):
        stage,w=prepare_candidate(c,i)
        if w is None:
            continue
        short=shorten(stage,w)
        assert len(short)<=len(w) and trace(stage,short)[-1]["clear"]
        samples.append((len(short),i,stage,w,short))
    print("short witness sample",json.dumps(dict(samples=len(samples),
        lengths=[dict(candidate=i,before=len(w),after=len(s)) for _,i,_,w,s in samples],
        seconds=round(time.perf_counter()-start,3))),flush=True)
    if not samples:
        print("dense 8x8: no witness in benchmark sample",flush=True)
        return
    _,i,stage,w,short=min(samples,key=lambda x:(x[0],x[1]))
    # The shortened upper may establish too-short candidates; never label
    # one accepted without the full exact result and required events.
    dest=folder/f"dense-8x8-{i}"
    r=run(stage,short,c["required_events"],dest,seconds)
    result=dict(candidate=i,requested_min=c["min_moves"],witness_before=len(w),
                witness_after=len(short),**r)
    if r["status"]=="solved":
        result["shortest"]=len(r["path"])
        result["eligible"]=len(r["path"])>=c["min_moves"] and not r["avoidable_events"]
        if result["eligible"]:
            certificate(stage,r,c["required_events"],folder/"dense-certificate.json")
    result.pop("path",None)
    (dest/"report.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
    print("dense 8x8",json.dumps(result),flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--dense-seconds",type=int,default=None,
                   help="explicit opt-in to separate dense candidate benchmark")
    a=p.parse_args()
    for n,depth in ((8,3),(10,4),(12,5)):
        stage=controlled(n,depth)
        witness=[dict(kind="rotate",z=z,d=1) for z in range(depth)]
        assert trace(stage,witness)[-1]["clear"]
        folder=a.output/f"controlled-{n}x{n}-{depth}"
        # Only the 8x8 fixture is known to require ice-break at optimum.
        # Larger sparse fixtures test complete search and path correctness,
        # not an unverified assumption about ice necessity.
        required=["ice-break"] if n==8 else []
        r=run(stage,witness,required,folder)
        certificate(stage,r,required,a.output/f"controlled-{n}x{n}.json")
        print("controlled scale",json.dumps(dict(size=n,layers=depth,
            shortest=len(r["path"]),required_events=required,**{k:v for k,v in r.items() if k!="path"})),flush=True)
    if a.dense_seconds is not None:
        if a.dense_seconds<=0:
            p.error("--dense-seconds must be positive")
        dense_sample(a.output,a.dense_seconds)
