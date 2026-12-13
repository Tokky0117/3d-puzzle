"""Game-specific forward witness guided candidate construction.

The proposal walk is not an exhaustive search or a proof. If no proposal
works, retain the original candidate. Moving the last hole can change
earlier physics: always reinitialize and replay legal operations.
"""
import random
from natural_rules import actions, apply, initial, key, clone_json, UnstableStart


def replay(stage, path, required, min_moves):
    try:
        state = initial(stage)
    except UnstableStart:
        return None
    events = set()
    for i, action in enumerate(path):
        if action not in actions(state):
            return None
        state, new = apply(state, action)
        events.update(new)
        if state["failed"]:
            return None
        if state["clear"]:
            if i+1 >= min_moves and required <= events:
                return path[:i+1]
            return None
    return None


def propose_goal(stage, point, turns):
    """Map a reached last-layer cell to its original orientation."""
    n = stage["n"]
    x, y = point
    for _ in range(turns % 4):
        x, y = y, n-1-x
    p = [x, y]
    layer = stage["layers"][-1]
    if any(b["fixed"] and not b.get("ice") and p in b["cells"] for b in layer["blocks"]):
        return None
    if any(p == c["p"] for g in layer.get("caves", []) for c in g["cells"]):
        return None
    last = len(stage["layers"])-1
    if any(o["z"] == last and o["p"] == p for o in [stage["ball"], *stage["waters"], *stage["stones"]]):
        return None
    proposal = clone_json(stage)
    proposal["layers"][-1]["holes"] = [p]
    return proposal


def guide(stage, config, index):
    """Return (stage, verified witness or None). Never discard a candidate.

    The finite proposal effort is separate from the unbounded exact proof.
    A deterministic sampled walk biases toward new states and deeper layers.
    It may find no witness even for a solvable board.
    """
    if stage is None:
        return None, None
    try:
        state = initial(stage)
    except UnstableStart:
        return stage, None
    rng = random.Random(f'{config["seed"]}:{index}:witness-v1')
    required = set(config["required_events"])
    minimum = config["min_moves"]
    last = len(stage["layers"])-1
    turns = 0
    path = []
    events = set()
    seen = {key(state)}
    # Proposal effort scales with geometry, not a proof/search limit.
    for _ in range(2 * stage["n"] * len(stage["layers"])):
        legal = list(actions(state))
        if not legal:
            break
        options = []
        for action in rng.sample(legal, min(8, len(legal))):
            child, new = apply(state, action)
            if child["failed"]:
                continue
            z = child["ball"]["z"]
            x, y = child["ball"]["p"]
            distance = min(abs(x-a)+abs(y-b) for a,b in child["layers"][z]["holes"])
            token = key(child)
            score = (int(child["clear"]), int(token not in seen), z,
                     len((events | new) & required), -distance, rng.random())
            options.append((score, action, child, new, token))
        if not options:
            break
        _, action, state, new, token = max(options, key=lambda o:o[0])
        path.append(action)
        events.update(new)
        seen.add(token)
        if action["kind"] == "rotate" and action["z"] == last:
            turns = (turns + action["d"]) % 4
        if state["clear"]:
            witness = replay(stage, path, required, minimum)
            if witness is not None:
                return stage, witness
            break
        if state["ball"]["z"] == last and len(path) >= minimum and required <= events:
            proposal = propose_goal(stage, state["ball"]["p"], turns)
            if proposal is not None:
                witness = replay(proposal, path, required, minimum)
                if witness is not None:
                    return proposal, witness
    return stage, None


def replay_prefix(stage, path):
    """Return actual state/events after the whole legal prefix, or None."""
    try:
        state=initial(stage)
    except UnstableStart:
        return None
    events=set()
    for action in path:
        if state["clear"] or state["failed"] or action not in actions(state):
            return None
        state,new=apply(state,action)
        events.update(new)
        if state["failed"]:
            return None
    return state,events


def propose_layer_hole(stage, layer_index, point, turns):
    """Relocate one original hole using inverse rotation; keep exact counts."""
    n=stage["n"]
    x,y=point
    for _ in range(turns % 4):
        x,y=y,n-1-x
    p=[x,y]
    layer=stage["layers"][layer_index]
    if len(layer["holes"])!=1 or layer["holes"]==[p]:
        return None
    if any(b["fixed"] and not b.get("ice") and p in b["cells"] for b in layer["blocks"]):
        return None
    if any(p==c["p"] for g in layer.get("caves",[]) for c in g["cells"]):
        return None
    if any(o["z"]==layer_index and o["p"]==p for o in
           [stage["ball"],*stage["waters"],*stage["stones"]]):
        return None
    proposal=clone_json(stage)
    proposal["layers"][layer_index]["holes"]=[p]
    return proposal


def guide_chain(stage, config, index):
    """Construct candidate holes along a forward walk, retaining only replayed
    progress. Any final witness is checked against the modified initial board.

    Multiple deterministic proposal walks are permitted. Failure leaves the
    original random candidate available to exact search.
    """
    if stage is None:
        return None,None
    try:
        root=initial(stage)
    except UnstableStart:
        return stage,None
    required=set(config["required_events"])
    minimum=config["min_moves"]
    depth=len(stage["layers"])
    # Different action rankings increase diversity. None are proof cutoffs.
    for attempt in range(3):
        rng=random.Random(f'{config["seed"]}:{index}:chain-v1:{attempt}')
        current=stage
        state=root
        events=set()
        path=[]
        turns=[0]*depth
        seen={key(state)}
        changed=set()
        for _ in range(3*stage["n"]*depth):
            legal=list(actions(state))
            if not legal:
                break
            options=[]
            for action in rng.sample(legal,min(12,len(legal))):
                child,new=apply(state,action)
                if child["failed"]:
                    continue
                accumulated=events|new
                if child["clear"] and (len(path)+1<minimum or not required<=accumulated):
                    continue
                z=child["ball"]["z"]
                x,y=child["ball"]["p"]
                distance=min(abs(x-a)+abs(y-b) for a,b in child["layers"][z]["holes"])
                token=key(child)
                novelty=int(token not in seen)
                evidence=len(accumulated&required)
                rank=((novelty,evidence,z) if attempt==0 else
                      (evidence,novelty,z) if attempt==1 else (z,novelty,evidence))
                options.append(((int(child["clear"]),*rank,-distance,rng.random()),
                                action,child,new,token))
            if not options:
                break
            _,action,state,new,token=max(options,key=lambda o:o[0])
            path.append(action)
            events.update(new)
            seen.add(token)
            if action["kind"]=="rotate":
                z=action["z"]
                turns[z]=(turns[z]+action["d"])%4
            if state["clear"]:
                witness=replay(current,path,required,minimum)
                if witness is not None:
                    return current,witness
                break
            z=state["ball"]["z"]
            if z in changed:
                continue
            if z==depth-1 and (len(path)<minimum or not required<=events):
                continue
            # Spread the construction steps over layers; this is only a
            # proposal heuristic, not a constraint on certified solutions.
            if z<depth-1 and len(path)<max(2,minimum*(z+1)//depth):
                continue
            proposal=propose_layer_hole(current,z,state["ball"]["p"],turns[z])
            if proposal is None:
                continue
            check=replay_prefix(proposal,path)
            if check is None:
                continue
            child,actual_events=check
            if child["clear"]:
                if len(path)>=minimum and required<=actual_events:
                    witness=replay(proposal,path,required,minimum)
                    if witness is not None:
                        return proposal,witness
                continue
            if z<depth-1 and child["ball"]["z"]>z:
                current,state,events=proposal,child,actual_events
                changed.add(z)
                # Changed geometry defines a different state graph.
                seen={key(state)}
    # Preserve the previously available single-hole proposal as a fallback.
    return guide(stage,config,index)


def can_drop(state):
    """Nonbinding preference for a treasure cell with room in the next layer."""
    z=state["ball"]["z"]
    p=state["ball"]["p"]
    if z==len(state["layers"])-1:
        return True
    below=state["layers"][z+1]
    if any(p in b["cells"] and not b.get("ice") for b in below["blocks"]):
        return False
    if any(p==c["p"] for g in below.get("caves",[]) for c in g["cells"]):
        return False
    return not any(o["z"]==z+1 and o["p"]==p for o in state["stones"])


def guide_targeted(stage,config,index):
    """Try several legal next actions before committing the hole placement.

    Proposals only: a failed probe never discards an exact-search candidate.
    The previous chain guide remains a fallback, including its successful
    witnesses. Every accepted modified stage is replayed from the start.
    """
    if stage is None:
        return None,None
    try:
        state=initial(stage)
    except UnstableStart:
        return stage,None
    rng=random.Random(f'{config["seed"]}:{index}:targeted-v1')
    required=set(config["required_events"])
    minimum=config["min_moves"]
    depth=len(stage["layers"])
    n=stage["n"]
    current=stage
    path=[]
    events=set()
    turns=[0]*depth
    seen={key(state)}
    for _ in range(3*n*depth):
        legal=list(actions(state))
        if not legal:
            break
        z0=state["ball"]["z"]
        # Do not let dozens of irrelevant block moves hide the rotations
        # of the current layer. Also sample legal moves across all layers.
        rotations=[a for a in legal if a["kind"]=="rotate" and a["z"]==z0]
        other=[a for a in legal if a not in rotations]
        sample=rotations+rng.sample(other,min(10,len(other)))
        options=[]
        for a in sample:
            child,new=apply(state,a)
            if child["failed"]:
                continue
            accumulated=events|new
            if child["clear"]:
                if len(path)+1>=minimum and required<=accumulated:
                    witness=replay(current,path+[a],required,minimum)
                    if witness is not None:
                        return current,witness
                continue
            z=child["ball"]["z"]
            token=key(child)
            x,y=child["ball"]["p"]
            distance=min(abs(x-u)+abs(y-v) for u,v in child["layers"][z]["holes"])
            # Keep missing-event evidence and deeper progress. Prefer a
            # changed actor position over rearrangements with no effect.
            score=(len(accumulated&required),z,int(token not in seen),
                   int(can_drop(child)),int(child["ball"]!=state["ball"]),
                   -distance,rng.random())
            nt=turns[:]
            if a["kind"]=="rotate":
                nt[a["z"]]=(nt[a["z"]]+a["d"])%4
            options.append((score,a,child,accumulated,token,nt))
        if not options:
            break
        options.sort(key=lambda o:o[0],reverse=True)
        advanced=False
        probes=0
        for _,a,child,accumulated,token,nt in options:
            z=child["ball"]["z"]
            if z<z0 or not can_drop(child):
                continue
            if z==depth-1:
                if len(path)+1<minimum or not required<=accumulated:
                    continue
            elif len(path)+1<max(2,minimum*(z+1)//depth):
                continue
            proposed=propose_layer_hole(current,z,child["ball"]["p"],nt[z])
            if proposed is None:
                continue
            probes+=1
            prefix=path+[a]
            check=replay_prefix(proposed,prefix)
            if check is not None:
                actual,actual_events=check
                if actual["clear"] and len(prefix)>=minimum and required<=actual_events:
                    witness=replay(proposed,prefix,required,minimum)
                    if witness is not None:
                        return proposed,witness
                if not actual["clear"] and actual["ball"]["z"]>z:
                    current,state,events,turns=proposed,actual,actual_events,nt
                    path=prefix
                    seen={key(state)}
                    advanced=True
                    break
            if probes>=3:
                break
        if not advanced:
            _,a,state,events,token,turns=options[0]
            path.append(a)
            seen.add(token)
    return guide_chain(stage,config,index)
