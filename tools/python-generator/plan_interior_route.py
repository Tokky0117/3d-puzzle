"""Plan an interior wind turn and ice-covered goal before board construction.

A turn away from the board edge can redirect wind into an otherwise
unreachable column. This is a hypothesis until replay and exact proof.
The control removes only the cave, retaining every other initial feature.
"""
from copy import deepcopy
from natural_rules import initial,actions,apply,UnstableStart
from plan_first import make_plan as gate_plan,build_stage as gate_stage

def make_plan(n,x,y):
    if not 5<=n<=12 or not 1<=x<=n-2 or not 2<=y<=n-2:
        raise ValueError("interior route coordinates out of range")
    gate=gate_plan(n,3,0)
    return dict(n=n,depth=3,family=f"interior-{x}-{y}",gate=gate,
                turn=[x,0],goal=[x,y],path=gate["path"],
                milestones={m["step"]:m["layer"] for m in gate["milestones"]},
                required_events=["ice-break","wind","cave-exit"],minimum=15)

def build_stage(plan):
    stage,_=gate_stage(plan["gate"])
    e=plan["n"]-1
    x,y=plan["goal"]
    # Final -1 rotation maps (a,b) to (b,e-a).
    # Goal is interior; cave admits wind from +x and redirects to +y.
    goal=[e-y,x]
    layer=stage["layers"][-1]
    layer["holes"]=[goal[:]]
    layer["blocks"]=[dict(fixed=True,ice=True,cells=[goal[:]])]
    layer["caves"]=[dict(cells=[dict(p=[e,x],openings=[[0,1],[-1,0]])])]
    return stage

def without_cave(stage):
    result=deepcopy(stage)
    result["layers"][-1]["caves"]=[]
    return result

def replay(stage,path,milestones=None):
    """Replay fixed operations; a legal early clear supplies a valid prefix."""
    steps=[]; events=set()
    try:
        s=initial(stage)
    except UnstableStart:
        return None,"unstable",steps,events
    missed=False
    for i,a in enumerate(path,1):
        if s["failed"] or a not in actions(s):
            return None,"illegal-or-failed",steps,events
        s,new=apply(s,a); events.update(new)
        steps.append(dict(step=i,layer=s["ball"]["z"],position=s["ball"]["p"][:],
                          events=sorted(new),clear=s["clear"]))
        if milestones and i in milestones and (s["clear"] or s["ball"]["z"]!=milestones[i]):
            missed=True
        if s["failed"]:
            return None,"failed",steps,events
        if s["clear"]:
            status="clear" if i==len(path) and not missed else "clear-plan-mismatch"
            return path[:i],status,steps,events
    return None,"not-clear",steps,events

def construct(n,x,y):
    plan=make_plan(n,x,y); stage=build_stage(plan)
    witness,status,steps,events=replay(stage,plan["path"],plan["milestones"])
    if status=="clear":
        status="witness-verified" if set(plan["required_events"])<=events else "missing-event"
    return stage,witness,plan,status,steps
