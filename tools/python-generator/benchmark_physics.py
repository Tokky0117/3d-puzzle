"""Differential audit and timing versus v0.16 physics.

Load the historical physics module in the same process, using identical
search infrastructure. Bounded samples are tests, not production limits.
"""
import argparse
import importlib.util
import json
import random
import tempfile
import time
from pathlib import Path

import natural_rules as current
from generate import candidate,load_config,HERE
from fast_root_codec import FastRootCodec,CODEC_ID
from search_adapter import RelaxedRotations
from vendor.disk_astar_proof import solve


def load_baseline(path):
    spec=importlib.util.spec_from_file_location("baseline_physics",path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def configs():
    small=load_config(HERE/"example.toml")
    large=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
        shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
        gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1),required_events=["ice-break","wind"])
    largest={**large,"size":12,"layers":5,"ordinary_cells":[50]*5,"movable_cells":[35]*5}
    return small,large,largest


def differential(baseline):
    rng=random.Random(73815)
    total_states=total_edges=stable=0
    observed=set()
    for config in configs():
        for i in range(12):
            stage=candidate(config,i)
            if stage is None:
                continue
            try:
                root=baseline.initial(stage)
            except baseline.UnstableStart:
                try:
                    current.initial(stage)
                except current.UnstableStart:
                    continue
                raise AssertionError("initial stability changed")
            assert root==current.initial(stage)
            stable+=1
            state=root
            for _ in range(12):
                expected=list(baseline.actions(state))
                assert expected==list(current.actions(state))
                original=current.key(state)
                total_states+=1
                if not expected:
                    break
                children=[]
                for a in expected:
                    old=baseline.apply(state,a)
                    new=current.apply(state,a)
                    assert old==new,(config["size"],i,a,old,new)
                    assert current.key(state)==original
                    total_edges+=1
                    observed.update(new[1])
                    if not new[0]["failed"]:
                        children.append(new[0])
                if not children:
                    break
                state=rng.choice(children)
                if state["clear"]:
                    break
    assert stable and total_edges
    print("physics differential",json.dumps(dict(stable=stable,states=total_states,
        transitions=total_edges,events=sorted(observed))),flush=True)


def measure(root,rules,limit):
    codec=FastRootCodec(root)
    h=RelaxedRotations(root,access_aware=True)
    report={}
    def progress(r):
        report.update(r)
        if limit is not None and r["status"]=="running" and r["expanded"]>=limit:
            raise KeyboardInterrupt()
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"proof.sqlite"
        start=time.perf_counter()
        try:
            r=solve(p,root,signature="physics-benchmark",key=codec.key,heuristic=h,
                goal=lambda s:s["clear"],successors=rules.labeled_successors,
                required_events=["ice-break","wind"],batch_size=128,progress=progress,
                state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID)
            report.update(r)
        except KeyboardInterrupt:
            pass
        report["seconds"]=round(time.perf_counter()-start,3)
        report["db_bytes"]=sum(f.stat().st_size for f in p.parent.iterdir())
    return report


def compare(root,baseline,limit):
    old=measure(root,baseline,limit)
    new=measure(root,current,limit)
    assert {k:v for k,v in old.items() if k!="seconds"}=={k:v for k,v in new.items() if k!="seconds"},(old,new)
    for r in (old,new):
        if "path" in r:
            r["shortest"]=len(r.pop("path"))
    return dict(baseline=old,optimized=new)


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--baseline",type=Path,required=True)
    args=p.parse_args()
    baseline=load_baseline(args.baseline)
    differential(baseline)
    small,large,largest=configs()
    print("physics small",json.dumps(compare(current.initial(candidate(small,0)),baseline,None)),flush=True)
    print("physics 8x8",json.dumps(compare(current.initial(candidate(large,1)),baseline,2048)),flush=True)
    for i in range(20):
        stage=candidate(largest,i)
        if stage is None:
            continue
        try:
            root=current.initial(stage)
        except current.UnstableStart:
            continue
        print("physics 12x12",json.dumps(dict(candidate=i,results=compare(root,baseline,512))),flush=True)
        break
