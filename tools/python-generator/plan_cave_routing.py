"""Backward placement of cave passages on a planned wind/slide route.

No inverse physics is assumed: replay each design with the existing rules
before admitting it to the exact proof experiment. The desired route is
a hypothesis, not proof of a causal connection or necessity.
"""
from natural_rules import initial, actions, apply, UnstableStart
from plan_first import make_plan as gate_plan, build_stage as gate_stage

ROUTES=("wind-straight","slide-straight","wind-turn","wind-turn-two")

def make_plan(n,route,ice_x=2):
    if not 5<=n<=12 or route not in ROUTES or not 2<=ice_x<=n-2:
        raise ValueError("unsupported route")
    # Wind after the final rotation arrives from +x along y=0.
    # The desired goal is (0,n-1-ice_x). Select openings in that
    # final frame, then invert the known final layer rotation.
    if route=="wind-straight":
        cells=[([1,0],[[1,0],[-1,0]])]
    elif route=="slide-straight":
        cells=[([0,1],[[0,-1],[0,1]])]
    elif route=="wind-turn":
        cells=[([0,0],[[1,0],[0,1]])]
    else:
        cells=[([1,0],[[1,0],[-1,0]]),([0,0],[[1,0],[0,1]])]
    gate=gate_plan(n,3,2*(ice_x-2))
    return dict(n=n,depth=3,family=route,ice_x=ice_x,
                final_cells=cells,gate=gate,path=gate["path"],
                minimum=15,required_events=["ice-break","wind","cave-exit"],
                milestones={m["step"]:m["layer"] for m in gate["milestones"]})

def build_stage(plan):
    stage,_=gate_stage(plan["gate"])
    e=plan["n"]-1
    layer=stage["layers"][-1]
    # Inverse of (x,y) -> (y,e-x), and of (dx,dy) -> (dy,-dx).
    cells=[dict(p=[e-y,x],openings=[[-dy,dx] for dx,dy in openings])
           for (x,y),openings in plan["final_cells"]]
    used={tuple(p) for b in layer["blocks"] for p in b["cells"]}
    if any(tuple(c["p"]) in used for c in cells):
        return None
    layer["caves"].append(dict(cells=cells))
    return stage

def construct(n,route,ice_x=2):
    plan=make_plan(n,route,ice_x)
    stage=build_stage(plan)
    trace=[]; events=set()
    if stage is None:
        return stage,None,plan,"geometry-conflict",trace
    try:
        state=initial(stage)
    except UnstableStart:
        return stage,None,plan,"unstable",trace
    for i,a in enumerate(plan["path"],1):
        if state["clear"] or state["failed"] or a not in actions(state):
            return stage,None,plan,"plan-illegal",trace
        state,new=apply(state,a); events.update(new)
        trace.append(dict(step=i,layer=state["ball"]["z"],
                          position=state["ball"]["p"][:],events=sorted(new),
                          clear=state["clear"]))
        if i in plan["milestones"] and (state["clear"] or
                                      state["ball"]["z"]!=plan["milestones"][i]):
            return stage,None,plan,"milestone-mismatch",trace
    if state["failed"] or not state["clear"]:
        return stage,None,plan,"plan-not-clear",trace
    if not set(plan["required_events"])<=events:
        return stage,plan["path"],plan,"missing-event",trace
    return stage,plan["path"],plan,"witness-verified",trace
