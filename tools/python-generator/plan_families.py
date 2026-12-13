"""Experimental plan families, derived from certified small reference motifs.

Action lists and expected events are selected first. Layout recipes use
edge-relative coordinates; stretching a board is only a proposal, not a
physics-preserving transformation. No changes to natural_rules.
"""
from natural_rules import initial, actions, apply, UnstableStart

def rotate(z,d):
    return dict(kind="rotate",z=z,d=d)

def move(z,i,d):
    return dict(kind="move",z=z,i=i,d=d)

# A family is a distinct event/operation structure, not a reflected board.
SPECS = {
    "freeze-wind": (3,1,["freeze","wind"],7),
    "rise": (3,2,["rise"],4),
    "cave-wind": (4,1,["cave-exit","wind"],3),
    "cave-ice-wind": (6,3,["ice-break","wind","cave-exit"],6),
}

def make_plan(family,n):
    native,depth,events,minimum=SPECS[family]
    if not native<=n<=12:
        raise ValueError("unsupported geometry")
    if family=="freeze-wind":
        path=[rotate(0,-1),rotate(0,-1),rotate(0,1),move(0,1,1),
              rotate(0,-1),move(0,1,3),rotate(0,-1)]
    elif family=="rise":
        path=[rotate(0,1),rotate(0,1),move(0,0,1),rotate(0,1)]
    elif family=="cave-wind":
        path=[rotate(0,-1),rotate(0,-1),rotate(0,1)]
    else:
        path=[rotate(0,1),rotate(0,-1),move(0,0,2),
              rotate(2,-1),rotate(2,-1),rotate(2,-1)]
    return dict(family=family,n=n,depth=depth,native=native,path=path,
                required_events=list(events),minimum=minimum, scale_target=15 if n>native else minimum)

def build_stage(plan):
    n=plan["n"]; e=n-1
    def block(cells,fixed=False,ice=False):
        return dict(fixed=fixed,ice=ice,cells=cells)
    def layer(hole,blocks=(),caves=()):
        return dict(holes=[hole],blocks=list(blocks),caves=list(caves))
    def cave(p,openings):
        return dict(cells=[dict(p=p,openings=openings)])
    def water(z,p):
        return dict(z=z,p=p,id=1)
    def wind(p,d):
        return dict(p=p,d=d)
    family=plan["family"]; waters=[]; winds=[]
    if family=="freeze-wind":
        layers=[layer([e,0],[block([[e,0]],True,True),block([[0,0]])])]
        ball=[1,e]; waters=[water(0,[0,e])]; winds=[wind([e,1],[-1,0])]
    elif family=="rise":
        layers=[layer([e,0],[block([[e,0]])]),
                layer([0,0],[block([[e,0]],True)])]
        ball=[0,e]; waters=[water(1,[0,e])]
    elif family=="cave-wind":
        layers=[layer([e-1,e-1],[block([[e,1]]),block([[e-1,0]],True)],
                      [cave([e,e],[[0,-1],[-1,0]])])]
        ball=[0,e]; winds=[wind([e,0],[-1,0])]
    else:
        layers=[layer([e,0],[block([[e,0],[e,1]])],
                      [cave([e-1,0],[[-1,0],[1,0]])]),
                layer([e,0]),
                layer([e-1,0],[block([[e-1,0]],True,True)])]
        ball=[0,e]; winds=[wind([0,0],[1,0])]
    return dict(n=n,layers=layers,ball=dict(z=0,p=ball),waters=waters,
                stones=[],winds=winds)

def construct(family,n):
    plan=make_plan(family,n); stage=build_stage(plan)
    events=set(); trace=[]
    try:
        state=initial(stage)
    except UnstableStart:
        return stage,None,plan,"unstable",trace
    for step,a in enumerate(plan["path"],1):
        if state["clear"] or state["failed"] or a not in actions(state):
            return stage,None,plan,"plan-illegal",trace
        state,new=apply(state,a); events.update(new)
        trace.append(dict(step=step,layer=state["ball"]["z"],events=sorted(new)))
    if state["failed"] or not state["clear"]:
        return stage,None,plan,"plan-not-clear",trace
    if not set(plan["required_events"])<=events:
        # A legal clear is still a useful upper bound even without the
        # requested events. Do not mislabel it as a verified intended plan.
        return stage,plan["path"],plan,"missing-event",trace
    return stage,plan["path"],plan,"witness-verified",trace
