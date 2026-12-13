"""Game-specific reasoning observations from the existing physics.
Facts are observations, not a complete causal proof or transition model.
Simultaneous effects are grouped; no artificial within-step order.
"""
from natural_rules import actions, apply, pos

def actors(s):
    return {"ball":pos(s["ball"]), **{
        f"{prefix}:{o['id']}":pos(o)
        for prefix,items in (("w",s["waters"]),("s",s["stones"]))
        for o in items}}

def ice_cells(s):
    return {(z,*p) for z,l in enumerate(s["layers"])
            for b in l["blocks"] if b.get("ice") for p in b["cells"]}

def occupied(s):
    return ({(z,*p) for z,l in enumerate(s["layers"]) for b in l["blocks"] for p in b["cells"]}
            | {(z,*c["p"]) for z,l in enumerate(s["layers"]) for g in l.get("caves",[]) for c in g["cells"]}
            | set(actors(s).values()))

def changes(phase, before, after, momentum_before, momentum_after):
    if phase=="action":
        # Rotations translate coordinates; they do not destroy ice.
        return []
    old,new=actors(before),actors(after)
    removed=ice_cells(before)-ice_cells(after)
    created=ice_cells(after)-ice_cells(before)
    out=[]
    for q in sorted(removed):
        out.append(dict(kind="ice-removed",cell=q))
    for q in sorted(created):
        out.append(dict(kind="ice-created",cell=q))
    for actor in sorted(old):
        if actor not in new:
            kind="frozen" if actor.startswith("w:") and old[actor] in created else "removed"
            out.append(dict(kind=kind,actor=actor,cell=old[actor]))
        elif old[actor]!=new[actor]:
            out.append(dict(kind="actor-moved",actor=actor,source=old[actor],target=new[actor]))
    for field in ("heldBy","riseSupport"):
        if before.get(field)!=after.get(field):
            out.append(dict(kind=field+"-changed",before=before.get(field),after=after.get(field)))
    for q in sorted(occupied(before)-occupied(after)):
        out.append(dict(kind="vacated",cell=q))
    for field in ("clear","failed"):
        if not before.get(field) and after.get(field):
            out.append(dict(kind=field))
    return out

def transition(state, action):
    """Exact child, legacy events, optional reasoning trace."""
    if action not in actions(state):
        raise ValueError("illegal action")
    steps=[]
    def observe(phase,before,after,momentum_before,momentum_after):
        steps.append(dict(phase=phase,before=before,after=after,
                          momentum_before=momentum_before,momentum_after=momentum_after,
                          facts=changes(phase,before,after,momentum_before,momentum_after)))
    child,events=apply(state,action,observer=observe)
    return child,events,steps

def ice_vacancy_advance(state, action, trace, marks):
    """Witness: block enters a cell after its ice was removed.
    Coordinates follow the layer. Marks are historical, not a claim of
    permanent vacancy. Not a general counterfactual or quality proof.
    """
    z=action["z"]
    marks=set(marks)
    if action["kind"]=="rotate":
        n=state["n"]
        def rotate(q):
            l,x,y=q
            if l!=z: return q
            return (l,n-1-y,x) if action["d"]==1 else (l,y,n-1-x)
        marks={rotate(q) for q in marks}
    satisfied=False
    if action["kind"]=="move":
        old=state["layers"][z]["blocks"][action["i"]]["cells"]
        dest=trace[0]["after"]["layers"][z]["blocks"][action["i"]]["cells"]
        entered={tuple(p) for p in dest}-{tuple(p) for p in old}
        satisfied=any((z,*p) in marks for p in entered)
    for step in trace[1:]:
        for f in step["facts"]:
            if f["kind"]=="ice-removed": marks.add(tuple(f["cell"]))
            elif f["kind"]=="ice-created": marks.discard(tuple(f["cell"]))
    return frozenset(marks),satisfied
