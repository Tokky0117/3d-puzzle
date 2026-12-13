"""Compare deterministic witness proposals on the same candidate indices.

Counts are replay-verified existence of an eligible-length witness,
not certified shortest length or necessity. No production proof is capped.
"""
import json
import time
from generate import candidate,prepare_candidate,load_config,HERE
from natural_rules import initial,UnstableStart
from witness_generation import replay


def compare(c,indices):
    out={}
    witnesses={}
    for mode in ("witness-chain","witness-targeted"):
        config={**c,"construction":mode}
        start=time.perf_counter()
        stable=found=changed=multi=0
        ids=[]
        for i in indices:
            original=candidate(config,i)
            stage,path=prepare_candidate(config,i)
            if stage is None:
                continue
            try:
                initial(stage)
            except UnstableStart:
                continue
            stable+=1
            if path is None:
                continue
            assert replay(stage,path,set(config["required_events"]),config["min_moves"])==path
            found+=1
            ids.append(i)
            n=sum(a["holes"]!=b["holes"] for a,b in zip(stage["layers"],original["layers"]))
            changed+=n>0
            multi+=n>1
        witnesses[mode]=set(ids)
        out[mode]=dict(sampled=len(indices),stable=stable,verified_witnesses=found,
                       changed_holes_candidates=changed,multiple_holes_candidates=multi,
                       seconds=round(time.perf_counter()-start,3))
    assert witnesses["witness-chain"]<=witnesses["witness-targeted"]
    return out


if __name__=="__main__":
    small=load_config(HERE/"example.toml")
    print("targeted small",json.dumps(compare(small,list(range(1,40,2)))),flush=True)
    large=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
               shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
               gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1),
               required_events=["ice-break","wind"],min_moves=15)
    print("targeted 8x8",json.dumps(compare(large,list(range(1,40,2)))),flush=True)
    largest={**large,"size":12,"layers":5,"ordinary_cells":[50]*5,"movable_cells":[35]*5}
    print("targeted 12x12",json.dumps(compare(largest,list(range(1,12,2)))),flush=True)
