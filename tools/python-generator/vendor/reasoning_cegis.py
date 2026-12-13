"""Generic bounded exact proof and incremental ASP candidate rejection.

A limit means unknown, never infeasible. A monitor must have a hashable
Markov memory and use a deterministic transition. No game-specific rules.
"""
from collections import deque

def breadth_first(root, key, goal, successors, initial_memory=None,
                  max_depth=None, max_states=None):
    """successors(state,memory) -> (action,child,next_memory).
    For avoidance proofs omit transitions satisfying the monitored effect.
    """
    token=(key(root),initial_memory)
    queue=deque([(root,initial_memory,token,0)])
    parent={token:None}
    expanded=0
    while queue:
        state,memory,token,depth=queue.popleft()
        if goal(state):
            path=[]
            while parent[token] is not None:
                token,action=parent[token]
                path.append(action)
            return dict(status="solved",path=path[::-1],depth=depth,visited=len(parent),expanded=expanded)
        if max_depth is not None and depth>=max_depth:
            continue
        expanded+=1
        for action,child,next_memory in successors(state,memory):
            target=(key(child),next_memory)
            if target in parent:
                continue
            if max_states is not None and len(parent)>=max_states:
                return dict(status="incomplete",visited=len(parent),expanded=expanded)
            parent[target]=(token,action)
            queue.append((child,next_memory,target,depth+1))
    return dict(status="no-solution-within-depth" if max_depth is not None else "unsolvable",
                visited=len(parent),expanded=expanded)

class CandidateStream:
    """Multi-shot ASP. Exact exclusion or caller-certified partial assignment.

    One finite ground domain. All atoms of the listed predicates are part
    of the model identity, including negative literals. Exclusion is local
    to this run, not a statement that a different plan/board is impossible.
    """
    def __init__(self, source, constants, predicates):
        import clingo
        self.ctl=clingo.Control(["--warn=none","1"]+
            [arg for name,value in constants.items() for arg in ("-c",f"{name}={int(value)}")])
        self.ctl.add("base",[],source)
        self.ctl.ground([("base",[])])
        self.atoms=tuple(sorted(str(a.symbol) for a in self.ctl.symbolic_atoms
                                if (a.symbol.name,len(a.symbol.arguments)) in predicates))
        self.count=0
        self.pending=None

    def next(self):
        if self.pending is not None:
            raise RuntimeError("record previous model before requesting another")
        found=None
        with self.ctl.solve(yield_=True) as handle:
            for model in handle:
                found=(tuple(model.symbols(shown=True)),
                       frozenset(str(a) for a in model.symbols(atoms=True)))
                break
            if found is None:
                result=handle.get()
                if not result.unsatisfiable or result.interrupted:
                    raise RuntimeError("solver incomplete")
        if found is None:
            return None
        shown,true=found
        self.pending=tuple(a if a in true else "not "+a for a in self.atoms)
        return shown

    def record(self, verdict, literals=None):
        if self.pending is None or verdict not in ("rejected","accepted","deferred"):
            raise ValueError("invalid candidate verdict")
        selected=self.pending if literals is None else tuple(literals)
        if literals is not None and (verdict!="rejected" or not selected or
                len(set(selected))!=len(selected) or not set(selected)<=set(self.pending)):
            raise ValueError("partial exclusion must match a rejected model")
        # The caller must certify all completions of a partial assignment.
        self.count+=1
        name=f"exclude_{self.count}"
        # Deferred = skip for this sampling run only, not learned infeasibility.
        clause=":- "+", ".join(selected)+"." if selected else ":-."
        self.ctl.add(name,[],clause)
        self.ctl.ground([(name,[])])
        self.pending=None
        return clause
