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
    Rule("capture-water",F("independent-water-in-source-layer","capture-legal","capture-source-cell-vacated"),
         F("captured","vacancy"),F("independent-water-in-source-layer")),
    Rule("drop-water",F("independent-water-in-source-layer","water-drop-legal","source-cell-vacated"),
         F("water-relocated","vacancy"),F("independent-water-in-source-layer")),
    Rule("drop-rock",F("rock-in-source-layer","rock-drop-legal","source-cell-vacated"),
         F("rock-relocated","vacancy"),F("rock-in-source-layer")),
    Rule("cave-retreat",F("cave-present","unheld-ball-entry-legal","source-cell-vacated"),
         F("vacancy","ball-in-cave")),
    Rule("use-vacancy",F("vacancy","block-shape-fits","target-corresponds-to-vacancy"),
         F("block-move-enabled")),
    Rule("descend",F("ball-upper","descent-legal"),F("ball-lower"),F("ball-upper")),
    Rule("capture-below",F("ball-lower","independent-water-in-source-layer","lower-capture-legal"),
         F("held-below"),F("independent-water-in-source-layer")),
    Rule("rise-other-side",F("held-below","other-side-hole-open","rise-legal"),
         F("ball-other-side"),F("held-below")),
    Rule("prepare-rock-control",F("rock-in-source-layer","legal-preparation","rock-would-block-target",
                                  "prepared-geometry-diverts-rock"),
         F("rock-control-prepared")),
    Rule("rotate-with-rock-control",F("rock-control-prepared","prepared-rotation-legal",
                                       "target-remains-accessible"),
         F("block-move-enabled")),
    Rule("freeze-water",F("independent-water-in-source-layer","ice-present","water-ice-directed-contact",
                           "water-unheld","contact-ice-not-broken"),
         F("frozen-water"),F("independent-water-in-source-layer")),
    Rule("avoid-water-interference",F("frozen-water","unfrozen-water-would-block-target",
                                       "frozen-cell-not-in-target","frozen-ice-persists",
                                       "target-remains-accessible"),
         F("block-move-enabled")),
)
FAMILIES={
 "ice-vacancy":(F("ice-present"),F("block-move-enabled"),("break-ice","clear-ice-cell","use-vacancy")),
 "capture-vacancy":(F("independent-water-in-source-layer"),F("block-move-enabled"),("capture-water","use-vacancy")),
 "water-drop":(F("independent-water-in-source-layer"),F("block-move-enabled"),("drop-water","use-vacancy")),
 "rock-drop":(F("rock-in-source-layer"),F("block-move-enabled"),("drop-rock","use-vacancy")),
 "cave-retreat":(F("cave-present"),F("block-move-enabled"),("cave-retreat","use-vacancy")),
 "rise-around":(F("ball-upper","independent-water-in-source-layer"),F("ball-other-side"),("descend","capture-below","rise-other-side")),
 "rock-control":(F("rock-in-source-layer"),F("block-move-enabled"),("prepare-rock-control","rotate-with-rock-control")),
 "freeze-control":(F("independent-water-in-source-layer","ice-present"),F("block-move-enabled"),("freeze-water","avoid-water-interference")),
}

# Exogenous premises must be verified by later placement and physical replay.
# Actor existence and derived state facts are never free assumptions.
GEOMETRIC_PREMISES=F(
    "impact-same-direction-runup","collision-wins","actor-leaves-ice-cell",
    "capture-legal","capture-source-cell-vacated","water-drop-legal",
    "source-cell-vacated","rock-drop-legal","unheld-ball-entry-legal",
    "block-shape-fits","target-corresponds-to-vacancy","descent-legal",
    "lower-capture-legal","other-side-hole-open","rise-legal",
    "legal-preparation","rock-would-block-target","prepared-geometry-diverts-rock",
    "prepared-rotation-legal","target-remains-accessible","water-ice-directed-contact",
    "water-unheld","contact-ice-not-broken","unfrozen-water-would-block-target",
    "frozen-cell-not-in-target","frozen-ice-persists"
)

def infer_goal(initial,goal,max_steps=4,allowed=None,unavailable=()):
    """Select a symbolic route across the available action schemas."""
    rules=tuple(r for r in RULES if allowed is None or r.name in allowed)
    initial,goal=frozenset(initial),frozenset(goal)
    needs=frozenset().union(*(r.requires for r in rules))
    optional=(GEOMETRIC_PREMISES & needs)-initial-frozenset(unavailable)
    plan=solve_plan(rules,initial,optional,goal,max_steps,
                    mutex=[("independent-water-in-source-layer","frozen-water")])
    if plan is not None:
        plan.update(initial=sorted(initial),goal=sorted(goal),
                    verification="unverified-geometry-and-physics")
    return plan

def infer(family,max_steps=4,unavailable=()):
    initial,goal,allowed=FAMILIES[family]
    plan=infer_goal(initial,goal,max_steps,allowed,unavailable)
    if plan is not None:
        plan["family"]=family
    return plan

if __name__=="__main__":
    import json
    for family in FAMILIES:
        print(json.dumps(infer(family),ensure_ascii=False))
