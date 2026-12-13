"""Compose planned gate/arrival and gimmick modules, then replay.

All geometry is proposed before search. The global wind is shared, and
coordinates in a subsequent layer must be checked after settling. A
planned event is not a proof of necessity.
"""
from natural_rules import initial, actions, apply, UnstableStart
from plan_first import make_plan as gate_plan, build_stage as gate_stage
from plan_families import make_plan as family_plan, build_stage as family_stage, move, rotate

FAMILIES=("gate-cave-wind","gate-cave-slide","gate-rise")

def make_plan(n,family):
    if not 5<=n<=12 or family not in FAMILIES:
        raise ValueError("unsupported compound plan")
    e=n-1
    if family=="gate-rise":
        module=family_plan("rise",n)
        path=[move(0,0,0),rotate(0,1)]
        path.extend({**a,"z":a["z"]+1} for a in module["path"])
        return dict(n=n,family=family,path=path,required_events=["rise"],
                    milestones={2:1},minimum=15)
    gate=gate_plan(n,3,0)
    # The final clockwise-coordinate layout is expressed in physical
    # coordinates after the planned -1 rotation, and inverted below.
    # The wind ray is y=0; the slide corridor is x=0 before the ice.
    if family=="gate-cave-wind":
        final_p=[e//2,0]; final_openings=[[-1,0],[1,0]]
    else:
        final_p=[0,1]; final_openings=[[0,-1],[0,1]]
    return dict(n=n,family=family,path=gate["path"],gate=gate,
                final_p=final_p,final_openings=final_openings,
                required_events=["ice-break","wind","cave-exit"],
                milestones={m["step"]:m["layer"] for m in gate["milestones"]},
                minimum=15)

def build_stage(plan):
    n=plan["n"]; e=n-1
    if plan["family"]=="gate-rise":
        stage=family_stage(family_plan("rise",n))
        # Open the upper gate, then rotate it clockwise. Its exit and the
        # next module's intended treasure position both become (0,e).
        entrance=stage["ball"]["p"][:]
        assert entrance==[0,e]
        top=dict(holes=[[e,e]],blocks=[dict(fixed=False,cells=[[e,e]])],caves=[])
        stage["layers"].insert(0,top)
        for w in stage["waters"]: w["z"]+=1
        return stage
    stage,_=gate_stage(plan["gate"])
    x,y=plan["final_p"]
    # Inverse of the existing -1 rotation: (x,y) -> (e-y,x).
    cave=dict(p=[e-y,x],openings=[[-dy,dx] for dx,dy in plan["final_openings"]])
    stage["layers"][-1]["caves"].append(dict(cells=[cave]))
    return stage

def construct(n,family):
    plan=make_plan(n,family); stage=build_stage(plan)
    steps=[]; events=set()
    try:
        s=initial(stage)
    except UnstableStart:
        return stage,None,plan,"unstable",steps
    for i,a in enumerate(plan["path"],1):
        if s["clear"] or s["failed"] or a not in actions(s):
            return stage,None,plan,"plan-illegal",steps
        s,new=apply(s,a); events.update(new)
        steps.append(dict(step=i,layer=s["ball"]["z"],position=s["ball"]["p"][:],
                          events=sorted(new),clear=s["clear"]))
        if i in plan["milestones"] and (s["clear"] or s["ball"]["z"]!=plan["milestones"][i]):
            return stage,None,plan,"milestone-mismatch",steps
    if s["failed"] or not s["clear"]:
        return stage,None,plan,"plan-not-clear",steps
    if not set(plan["required_events"])<=events:
        return stage,plan["path"],plan,"missing-event",steps
    return stage,plan["path"],plan,"witness-verified",steps
