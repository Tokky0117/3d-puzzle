"""Shorten feasible upper witnesses without changing the stage or proof.

A construction witness may satisfy all requested events and minimum length;
an upper witness need only be an actual clearing path. Keep these separate.
Only exact full-state equality permits splice operations, so block indices
and all actor/geometry details remain valid. No approximation is used.
"""
import random
from natural_rules import initial,actions,apply
from vendor.disk_bfs import encode


def trace(stage,path):
    state=initial(stage)
    states=[state]
    for action in path:
        if state["clear"] or state["failed"] or action not in actions(state):
            raise ValueError("invalid witness action")
        state,_=apply(state,action)
        states.append(state)
    if not state["clear"] or state["failed"]:
        raise ValueError("witness must clear")
    return states


def remove_loops(path,states):
    kept=[]
    seen={}
    for i,s in enumerate(states):
        k=encode(s)
        prior=seen.get(k)
        if prior is not None:
            for j in kept[prior+1:]:
                del seen[encode(states[j])]
            del kept[prior+1:]
        else:
            seen[k]=len(kept)
            kept.append(i)
    # If a loop ended at a later occurrence, use the action immediately
    # preceding the next retained state, not the old state's outgoing edge.
    return [path[j-1] for j in kept[1:]]


def shorten(stage,path):
    """Return a verified goal path no longer than the supplied path.

    Exact loop erasure followed by sampled one-action shortcuts into the
    existing suffix. The finite proposal effort does not limit the proof.
    """
    if path is None:
        return None
    original=list(path)
    states=trace(stage,original)
    path=remove_loops(original,states)
    states=trace(stage,path)
    rng=random.Random(1901)
    # Trace once per pass, use exact full-state lookup to find shortcuts.
    # Restart after a pass with changes. At most two proposal passes.
    for _ in range(2):
        where={encode(s):i for i,s in enumerate(states)}
        result=[]
        i=0
        while i<len(path):
            best=i+1
            action=path[i]
            legal=[a for a in actions(states[i]) if a!=action]
            rotations=[a for a in legal if a["kind"]=="rotate" and a["z"]==states[i]["ball"]["z"]]
            other=[a for a in legal if a not in rotations]
            for a in rotations+rng.sample(other,min(8,len(other))):
                child,_=apply(states[i],a)
                if child["failed"]:
                    continue
                j=where.get(encode(child),-1)
                if j>best:
                    best,action=j,a
                    if j==len(path):
                        break
            result.append(action)
            i=best
        if len(result)>=len(path):
            break
        path=result
        states=trace(stage,path)
    trace(stage,path)
    assert len(path)<=len(original)
    return path
