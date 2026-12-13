"""Symbolic, game-specific concept hypotheses. Not a physics simulator.

The geometric and temporal premises are explicitly unresolved obligations.
No rule infers that frozen ice stops a moving treasure.
"""
from vendor.reasoning_planner import Rule, solve_plan

def F(*v): return frozenset(v)
RULES=(
    Rule("break-ice",F("ice-present","impact-same-direction-runup","collision-wins"),
         F("ice-removed"),F("ice-present")),
    Rule("clear-ice-cell",F("ice-removed","actor-leaves-ice-cell"),F("vacancy")),
    Rule("capture-water",F("water-mobile","capture-legal"),
         F("captured","vacancy"),F("water-mobile")),
    Rule("drop-water",F("water-mobile","water-drop-legal","source-cell-vacated"),
         F("water-relocated","vacancy"),F("water-mobile")),
    Rule("drop-rock",F("rock-mobile","rock-drop-legal","source-cell-vacated"),
         F("rock-relocated","vacancy"),F("rock-mobile")),
    Rule("cave-retreat",F("cave-present","unheld-ball-entry-legal","source-cell-vacated"),
         F("vacancy","ball-in-cave")),
    Rule("use-vacancy",F("vacancy","block-shape-fits","target-corresponds-to-vacancy"),
         F("block-move-enabled")),
    Rule("descend",F("ball-upper","descent-legal"),F("ball-lower"),F("ball-upper")),
    Rule("capture-below",F("ball-lower","water-mobile","lower-capture-legal"),
         F("held-below"),F("water-mobile")),
    Rule("rise-other-side",F("held-below","other-side-hole-open","rise-legal"),
         F("ball-other-side"),F("held-below")),
    Rule("prepare-rock-control",F("rock-mobile","legal-preparation","rock-would-block-target",
                                  "prepared-geometry-diverts-rock"),
         F("rock-control-prepared")),
    Rule("rotate-with-rock-control",F("rock-control-prepared","prepared-rotation-legal",
                                       "target-remains-accessible"),
         F("block-move-enabled")),
    Rule("freeze-water",F("water-mobile","ice-present","water-ice-directed-contact",
                           "water-unheld","contact-ice-not-broken"),
         F("frozen-water"),F("water-mobile")),
    Rule("avoid-water-interference",F("frozen-water","unfrozen-water-would-block-target",
                                       "frozen-cell-not-in-target","frozen-ice-persists",
                                       "target-remains-accessible"),
         F("block-move-enabled")),
)
FAMILIES={
 "ice-vacancy":(F("ice-present"),F("block-move-enabled"),("break-ice","clear-ice-cell","use-vacancy")),
 "capture-vacancy":(F("water-mobile"),F("block-move-enabled"),("capture-water","use-vacancy")),
 "water-drop":(F("water-mobile"),F("block-move-enabled"),("drop-water","use-vacancy")),
 "rock-drop":(F("rock-mobile"),F("block-move-enabled"),("drop-rock","use-vacancy")),
 "cave-retreat":(F("cave-present"),F("block-move-enabled"),("cave-retreat","use-vacancy")),
 "rise-around":(F("ball-upper","water-mobile"),F("ball-other-side"),("descend","capture-below","rise-other-side")),
 "rock-control":(F("rock-mobile"),F("block-move-enabled"),("prepare-rock-control","rotate-with-rock-control")),
 "freeze-control":(F("water-mobile","ice-present"),F("block-move-enabled"),("freeze-water","avoid-water-interference")),
}

def infer(family,max_steps=4,unavailable=()):
    initial,goal,allowed=FAMILIES[family]
    rules=tuple(r for r in RULES if r.name in allowed)
    # Only exogenous geometric predicates may be assumed. Derived predicates
    # and the goal must come from selected rules, never a free assumption.
    derived=frozenset().union(*(r.adds for r in rules))
    needs=frozenset().union(*(r.requires for r in rules))
    optional=needs-initial-derived-frozenset(unavailable)
    plan=solve_plan(rules,initial,optional,goal,max_steps,
                    mutex=[("water-mobile","frozen-water")])
    if plan is not None:
        plan.update(family=family,initial=sorted(initial),goal=sorted(goal),
                    verification="unverified-geometry-and-physics")
    return plan

if __name__=="__main__":
    import json
    for family in FAMILIES:
        print(json.dumps(infer(family),ensure_ascii=False))
