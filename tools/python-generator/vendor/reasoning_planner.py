"""Generic finite-horizon propositional planning via optional clingo.

The caller supplies grounded action schemas and possible initial premises.
A returned plan is a symbolic hypothesis, not a concrete game proof.
No shell, network, game-specific physics, or mandatory runtime dependency.
"""
from dataclasses import dataclass
from typing import FrozenSet

@dataclass(frozen=True)
class Rule:
    name: str
    requires: FrozenSet[str]
    adds: FrozenSet[str]
    removes: FrozenSet[str] = frozenset()
    forbids: FrozenSet[str] = frozenset()

PROGRAM = """
time(0..h).
step(T) :- time(T), T<h.
{ assume(P) } :- optional(P).
holds(P,0) :- initial(P).
holds(P,0) :- assume(P).
1 { use(R,T):rule(R) } 1 :- step(T).
:- use(R,T), pre(R,P), not holds(P,T).
:- use(R,T), neg(R,P), holds(P,T).
deleted(P,T) :- use(R,T), del(R,P).
holds(P,T+1) :- use(R,T), add(R,P).
holds(P,T+1) :- holds(P,T), step(T), not deleted(P,T).
:- mutex(P,Q), holds(P,T), holds(Q,T).
:- goal(P), not holds(P,h).
#minimize { 1,P : assume(P) }.
#show assume/1.
#show use/2.
"""

def solve_plan(rules, initial, optional, goal, max_steps, mutex=()):
    """Find a shortest abstract plan, then minimize optional premises.

    max_steps is a hypothesis-generation horizon, never a game search limit.
    None means no plan in this finite model and horizon, not game impossible.
    Solver interruption is an error, not an UNSAT result.
    """
    import clingo
    rules=tuple(rules)
    initial,optional,goal=map(frozenset,(initial,optional,goal))
    mutex=tuple(mutex)
    if type(max_steps) is not int or max_steps<0 or not goal:
        raise ValueError("invalid abstract planning query")
    if initial & optional or optional & goal:
        raise ValueError("optional premises must not directly satisfy the goal")
    if len({r.name for r in rules})!=len(rules):
        raise ValueError("duplicate rule name")
    if any(r.adds & r.removes or r.requires & r.forbids for r in rules):
        raise ValueError("inconsistent rule")
    facts=initial|optional|goal
    for r in rules:
        facts |= r.requires|r.adds|r.removes|r.forbids
    for a,b in mutex:
        facts |= {a,b}
    names=sorted(facts)
    ids={p:i for i,p in enumerate(names)}
    lines=[]
    for pred,items in (("initial",initial),("optional",optional),("goal",goal)):
        lines.extend(f"{pred}({ids[p]})." for p in sorted(items))
    for a,b in mutex:
        lines.append(f"mutex({ids[a]},{ids[b]}).")
    for i,r in enumerate(rules):
        lines.append(f"rule({i}).")
        for pred,items in (("pre",r.requires),("neg",r.forbids),("add",r.adds),("del",r.removes)):
            lines.extend(f"{pred}({i},{ids[p]})." for p in sorted(items))
    for horizon in range(max_steps+1):
        ctl=clingo.Control(["--warn=none","--opt-mode=opt","0","-c",f"h={horizon}"])
        ctl.add("base",[],PROGRAM+"\n"+"\n".join(lines))
        ctl.ground([("base",[])])
        best=None
        with ctl.solve(yield_=True) as handle:
            for model in handle:
                atoms=model.symbols(shown=True)
                chosen=sorted(names[a.arguments[0].number] for a in atoms if a.name=="assume")
                seq=sorted((a.arguments[1].number,a.arguments[0].number) for a in atoms if a.name=="use")
                best=dict(steps=[rules[i].name for _,i in seq],assumptions=chosen,
                          abstract_steps=horizon,status="symbolic-hypothesis")
            result=handle.get()
        if result.interrupted or not result.exhausted:
            raise RuntimeError("abstract solver incomplete")
        if result.satisfiable and best is not None:
            return best
        if not result.unsatisfiable:
            raise RuntimeError("abstract solver returned unknown")
    return None
