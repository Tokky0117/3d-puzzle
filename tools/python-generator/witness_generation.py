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
