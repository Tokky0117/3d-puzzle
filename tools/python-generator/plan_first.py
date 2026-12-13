"""Experimental solution-first gate/ice/wind motif.

Plan the action sequence and event milestones BEFORE placing cells. The
motif is derived from the existing gated-elbow-3 design, not a general
inverse physics solver. Other motif families remain future work.
"""
from natural_rules import initial,actions,apply,UnstableStart

def make_plan(n,depth,index):
    if not (5<=n<=12 and 2<=depth<=3):
        raise ValueError("plan-first prototype supports 5..12 cells and 2..3 layers")
    # Enumerate predetermined variants, not successful search outputs.
    # Start with the previously validated gate motif, vary the final
    # collision distance and horizontal reflection.
    if type(index) is not int or index<0 or index>=2*(n-3):
        raise ValueError("motif variant index out of range")
    ice_x=2+(index//2)
    mirror=bool(index%2)
    right_steps=n-2
    milestones=[]
    path=[]
    for z in range(depth-1):
        path.extend([dict(kind="move",z=z,i=0,d=2)])
        path.extend(dict(kind="move",z=z,i=0,d=1) for _ in range(right_steps))
        path.extend(dict(kind="rotate",z=z,d=-1) for _ in range(2))
        milestones.append(dict(step=len(path),layer=z+1))
    path.append(dict(kind="rotate",z=depth-1,d=-1))
    return dict(n=n,depth=depth,variant=index,mirror=mirror,ice_x=ice_x,
                right_steps=right_steps,path=path,milestones=milestones,
                required_events=["ice-break","wind"])

def build_stage(plan):
    n,depth=plan["n"],plan["depth"]
    # Work backwards from the planned translation. At the penultimate
    # rotation the elbow tip is required to stop the wind ray at (2,0).
    # Undo that rotation and the prescribed translations to place the gate.
    r=plan["right_steps"]
    after_rotation=[(1,n-1-r),(2,n-1-r),(2,n-2-r)]
    cells=[[n-1-y-r,x-1] for x,y in after_rotation]
    layers=[]
    for z in range(depth-1):
        layers.append(dict(holes=[[0,0]],blocks=[
            dict(fixed=False,cells=[p[:] for p in cells]),
            dict(fixed=True,cells=[[1,0]])],caves=[]))
    x=plan["ice_x"]
    layers.append(dict(holes=[[x,0]],blocks=[
        dict(fixed=True,ice=True,cells=[[x,0]])],caves=[]))
    stage=dict(n=n,layers=layers,ball=dict(z=0,p=[n-1,n-1]),
               waters=[],stones=[],winds=[dict(p=[n-1,0],d=[-1,0])])
    path=[dict(a) for a in plan["path"]]
    if plan["mirror"]:
        def p(v): return [n-1-v[0],v[1]]
        for layer in stage["layers"]:
            layer["holes"]=[p(v) for v in layer["holes"]]
            for block in layer["blocks"]:
                block["cells"]=[p(v) for v in block["cells"]]
        stage["ball"]["p"]=p(stage["ball"]["p"])
        for w in stage["winds"]:
            w["p"]=p(w["p"]); w["d"]=[-w["d"][0],w["d"][1]]
        for a in path:
            if a["kind"]=="rotate": a["d"]=-a["d"]
            elif a["d"] in (1,3): a["d"]=4-a["d"]
    return stage,path

def construct(n,depth,index):
    plan=make_plan(n,depth,index)
    stage,path=build_stage(plan)
    try:
        state=initial(stage)
    except UnstableStart:
        return stage,None,plan,"unstable"
    events=set()
    checks={m["step"]:m["layer"] for m in plan["milestones"]}
    for step,a in enumerate(path,1):
        if state["clear"] or state["failed"] or a not in actions(state):
            return stage,None,plan,"plan-illegal"
        state,new=apply(state,a)
        events.update(new)
        if step in checks and (state["clear"] or state["ball"]["z"]!=checks[step]):
            return stage,None,plan,"milestone-mismatch"
    if state["failed"] or not state["clear"]:
        return stage,None,plan,"plan-not-clear"
    if not set(plan["required_events"])<=events:
        return stage,None,plan,"missing-event"
    return stage,path,plan,"witness-verified"
