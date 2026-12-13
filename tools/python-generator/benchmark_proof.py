"""Repeatable performance comparison, not production exploration limits."""
import json
import tempfile
import time
from pathlib import Path
from generate import candidate, load_config, HERE, prepare_candidate
from natural_rules import initial, actions, apply, successors, UnstableStart
from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
from vendor.disk_proof import solve as shared
from vendor.disk_astar_proof import solve as shared_astar
from vendor.disk_bfs import solve
from vendor.disk_astar import solve as astar
from search_adapter import RelaxedRotations

def labeled(s):
    for action in actions(s):
        child,events=apply(s,action)
        if not child["failed"]:
            yield action,child,events

def compare(root,events,mode):
    start=time.perf_counter()
    with tempfile.TemporaryDirectory() as d:
        folder=Path(d)
        common=dict(key=binary_key,goal=lambda s:s["clear"],state_pack=pack_state,
                    state_unpack=unpack_state,codec_id=CODEC_ID)
        if mode in ("shared","shared-astar"):
            args=dict(signature=mode,successors=labeled,required_events=events,**common)
            if mode=="shared-astar":
                r=shared_astar(folder/"shared.sqlite",root,heuristic=RelaxedRotations(root),**args)
            else:
                r=shared(folder/"shared.sqlite",root,**args)
            avoidable=r["avoidable_events"]
            total=r["expanded"]
        else:
            h=RelaxedRotations(root) if mode=="astar" else None
            def search(label,avoid=None,depth=None):
                args=dict(signature=label,successors=lambda s:successors(s,avoid),
                          max_depth=depth,record_path=avoid is None,**common)
                p=folder/(label+".sqlite")
                return astar(p,root,heuristic=h,**args) if h else solve(p,root,**args)
            r=search("normal")
            total=r["expanded"]; avoidable=[]
            if r["status"]=="solved":
                for event in events:
                    x=search(event,event,len(r["path"]))
                    total+=x["expanded"]
                    if x["status"]=="solved": avoidable.append(event)
        return dict(status=r["status"],shortest=len(r["path"]),avoidable=avoidable,
                    total_expanded=total,seconds=round(time.perf_counter()-start,3),
                    retained_db_bytes=sum(p.stat().st_size for p in folder.iterdir()))

def probe(c,indices):
    start=time.perf_counter(); stable=0; guided=0; changed=0
    c={**c,"construction":"witness"}
    for i in indices:
        raw=candidate(c,i)
        s,w=prepare_candidate(c,i)
        if s is None: continue
        try: initial(s)
        except UnstableStart: continue
        stable+=1
        guided+=w is not None
        changed+=s!=raw
    return dict(sampled=len(indices),stable=stable,verified_witnesses=guided,
                changed_goals=changed,seconds=round(time.perf_counter()-start,3))

if __name__=="__main__":
    c=load_config(HERE/"example.toml")
    root=initial(candidate(c,0))
    events=["ice-break","wind"]
    results={m:compare(root,events,m) for m in ("bfs","astar","shared","shared-astar")}
    assert len({(r["status"],r["shortest"],tuple(r["avoidable"])) for r in results.values()})==1
    print("proof comparison",json.dumps(results),flush=True)
    print("witness small",json.dumps(probe(c,list(range(1,40,2)))),flush=True)
    large=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
               shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
               gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1),
               required_events=["ice-break","wind"],min_moves=15)
    print("witness large",json.dumps(probe(large,list(range(1,40,2)))),flush=True)
