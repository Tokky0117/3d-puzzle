"""Exact state equivalence and admissible relaxed-geometry heuristic.

Only ordinary/ice block list order and cells within each block are ignored.
Actor IDs/order, cave layout, flags and all other key fields stay intact.
The search stores the actual representative for legal action indices.
"""
from array import array
from collections import deque
from natural_rules import key, sources, DIRS, pos, actions, apply

def canonical_key(s):
    layers=[]
    for layer in s["layers"]:
        blocks=[{**b,"cells":sorted(b["cells"])} for b in layer["blocks"]]
        # Valid blocks are disjoint; their sorted cell lists uniquely
        # determine an ordering without serializing every block separately.
        blocks.sort(key=lambda b:b['cells'])
        layers.append({**layer,"blocks":blocks})
    return key({**s,"layers":layers})

def geometry(layer):
    # Permanent obstacles only. Ice is removable and movable blocks
    # are ignored. Caves affect possible wind rays but not relaxed passage.
    return (tuple(sorted(tuple(p) for p in layer["holes"])),
            tuple(sorted(tuple(p) for b in layer["blocks"]
                         if b["fixed"] and not b.get("ice") for p in b["cells"])),
            tuple(sorted((tuple(c["p"]),tuple(sorted(tuple(d) for d in c["openings"])))
                         for g in layer.get("caves",[]) for c in g["cells"])))

class RelaxedRotations:
    """Minimum rotations in a directed optimistic graph.

    Free moves: downward slides, every possible wind-ray edge (ignore
    competition and nonpermanent obstacles), falls and rises through holes.
    Rotate any layer at unit cost, even inaccessible ones; allow stopping
    anywhere. Movable blocks, ice, water/stone occupancy and cave passage
    restrictions are ignored. Real actions embed as at most one rotation
    plus free moves. Thus distance is a lower bound, not an estimate based
    on gameplay difficulty. Optional access_aware restricts rotation to
    accessible layers, excludes falls into permanent blocks and disables
    rises when there was no initial water (water cannot be created).
    Unreachable estimates still fall back to one, not rejection.
    """
    def __init__(self,root,*,access_aware=False):
        n=self.n=root["n"]; layers=self.layers=len(root["layers"]); area=self.area=n*n
        self.access_aware=access_aware
        self.allow_rise=not access_aware or bool(root.get("waters"))
        def idx(p): return p[1]*n+p[0]
        def xy(i): return (i%n,i//n)
        def inside(p): return 0<=p[0]<n and 0<=p[1]<n
        def rot(p): return (n-1-p[1],p[0])
        def vec(d): return (-d[1],d[0])
        self.orientations=[]; self.hole_orientations=[]; opens=[]; holes=[]; reverse=[]
        winds=[(tuple(w["p"]),tuple(w["d"])) for w in sources(root)]
        for layer in root["layers"]:
            geom=geometry(layer); variants=[]
            for _ in range(4):
                variants.append(geom)
                hs,bs,cs=geom
                geom=(tuple(sorted(rot(p) for p in hs)),
                      tuple(sorted(rot(p) for p in bs)),
                      tuple(sorted((rot(p),tuple(sorted(vec(d) for d in ds))) for p,ds in cs)))
            self.orientations.append({g:variants.index(g) for g in variants})
            by_holes={}
            for g in variants:
                by_holes.setdefault(g[0],set()).add(g)
            self.hole_orientations.append({hs:variants.index(next(iter(gs)))
                                           for hs,gs in by_holes.items() if len(gs)==1})
            o=[]; h=[]; r=[]
            for hs,bs,cs in variants:
                blockers=set(bs); free=set(range(area))-{idx(p) for p in bs}
                o.append(free); h.append({idx(p) for p in hs}&free)
                edges=[set() for _ in range(area)]
                def edge(p,d):
                    q=(p[0]+d[0],p[1]+d[1])
                    if inside(p) and inside(q) and idx(p) in free and idx(q) in free:
                        edges[idx(q)].add(idx(p))
                for p in free: edge(xy(p),(0,1))
                caves=dict(cs)
                for p,d in winds:
                    seen=set()
                    while inside(p) and p not in blockers and (p,d) not in seen:
                        seen.add((p,d))
                        if p in caves:
                            incoming=(-d[0],-d[1])
                            if incoming not in caves[p]: break
                            outgoing=next((v for v in caves[p] if v!=incoming),None)
                            if outgoing is None: break
                            d=outgoing
                        edge(p,d); p=(p[0]+d[0],p[1]+d[1])
                r.append([tuple(v) for v in edges])
            opens.append(o); holes.append(h); reverse.append(r)
        # All orientation combinations; compact distance array, 0-1 BFS.
        stride=layers*area; self.stride=stride
        total=4**layers
        dist=self.dist=array("i",[-1])*(total*stride)
        queue=deque()
        def update(k,v,cost):
            old=dist[k]
            if old<0 or v<old:
                dist[k]=v
                if cost: queue.append((k,v))
                else: queue.appendleft((k,v))
        for code in range(total):
            for p in holes[-1][(code>>(2*(layers-1)))&3]:
                update(code*stride+(layers-1)*area+p,0,0)
        # Reverse directed movement and reversible layer rotations.
        rotate_cw=[idx(rot(xy(p))) for p in range(area)]
        rotate_ccw=[idx((xy(p)[1],n-1-xy(p)[0])) for p in range(area)]
        while queue:
            k,value=queue.popleft()
            if dist[k]!=value: continue
            code,rem=divmod(k,stride); z,p=divmod(rem,area)
            orient=(code>>(2*z))&3
            for prev in reverse[z][orient][p]:
                update(code*stride+z*area+prev,value,0)
            if z and p in holes[z-1][(code>>(2*(z-1)))&3] and (not access_aware or p in opens[z][orient]):
                update(code*stride+(z-1)*area+p,value,0)
            if self.allow_rise and z+1<layers and p in holes[z][orient] and p in opens[z+1][(code>>(2*(z+1)))&3]:
                update(code*stride+(z+1)*area+p,value,0)
            # A real operation cannot rotate a layer below the treasure.
            # Reverse rotation keeps z unchanged, so the same test applies.
            for j in range(z+1 if access_aware else layers):
                shift=2*j; current=(code>>shift)&3
                for delta in (-1,1):
                    other=(current+delta)%4
                    oldcode=(code&~(3<<shift))|(other<<shift)
                    prev=(rotate_cw if delta==1 else rotate_ccw)[p] if j==z else p
                    if access_aware:
                        prev_orient=other if j==z else orient
                        if p not in opens[z][orient] or prev not in opens[z][prev_orient]:
                            continue
                    update(oldcode*stride+z*area+prev,value+1,1)

    def rotation_lower(self,s):
        """Pure rotation-count lower bound; zero fallback for relaxed dead ends."""
        if s.get("clear"): return 0
        code=0
        for z,layer in enumerate(s["layers"]):
            hs=tuple(sorted(tuple(p) for p in layer['holes']))
            orient=self.hole_orientations[z].get(hs)
            # If holes alone do not determine the permanent geometry,
            # inspect the fixed obstacles and cave orientation as well.
            if orient is None: orient=self.orientations[z][geometry(layer)]
            code|=orient<<(2*z)
        z,x,y=pos(s["ball"])
        value=self.dist[code*self.stride+z*self.area+y*self.n+x]
        return max(0,value)

    def __call__(self,s):
        return 0 if s.get("clear") else max(1,self.rotation_lower(s))

def candidate_priority(root,config):
    """Exact one-action rejection and nonbinding preference."""
    required=set(config["required_events"])
    best=None; branches=0
    for action in actions(root):
        child,events=apply(root,action)
        if child["failed"]: continue
        branches+=1
        if child["clear"]:
            if config["min_moves"]>1: return (), "too-short"
            if not required.issubset(events): return (), "avoidable-or-missing-one-step"
        z,x,y=pos(child["ball"])
        distance=min(abs(x-p[0])+abs(y-p[1]) for p in child["layers"][z]["holes"])
        score=(-int(child["clear"]),-z,-len(events&required),distance)
        if best is None or score<best: best=score
    if best is None: return (), "unsolvable"
    return (*best,branches),None


def hole_translation_lower(cells,hole):
    """Minimum L1 translation to stop covering a hole, ignoring boundaries
    and every other obstacle. The shape and hole rotate together, so layer
    rotations cannot reduce this relative translation requirement.
    """
    p=tuple(hole)
    shape=set(map(tuple,cells))
    if p not in shape:
        return 0
    for distance in range(1,len(shape)+1):
        for dx in range(-distance,distance+1):
            dy=distance-abs(dx)
            if (p[0]-dx,p[1]-dy) not in shape or (p[0]-dx,p[1]+dy) not in shape:
                return distance
    # Finite shape always admits a free translation; conservative fallback.
    return 0


def gate_moves_lower(state):
    """Sum obligatory translations for layers still to be crossed.

    Every clear path traverses one hole in each layer at/under the current
    treasure. Ordinary movable pieces never vanish or move by physics.
    Rotations carry the holes and pieces together. Freezing, ice break and
    water/stone effects cannot remove an ordinary movable piece. For each
    layer take the cheapest possible exit, ignoring all other constraints.
    Distinct layers require distinct translation actions.
    """
    if state.get("clear"):
        return 0
    total=0
    for layer in state["layers"][state["ball"]["z"]:]:
        best=None
        for hole in layer["holes"]:
            covering=next((b for b in layer["blocks"] if hole in b["cells"]),None)
            if covering is None or covering.get("ice"):
                best=0
                break
            if covering["fixed"]:
                # Permanent ordinary obstacle never leaves this hole.
                continue
            cost=hole_translation_lower(covering["cells"],hole)
            best=cost if best is None else min(best,cost)
            if best==0:
                break
        # Do not treat a relaxed dead end as a rejection.
        total+=0 if best is None else best
    return total


class GateRotations(RelaxedRotations):
    """Add disjoint lower bounds on rotation and translation actions."""
    def __init__(self,root):
        super().__init__(root,access_aware=True)

    def __call__(self,state):
        if state.get("clear"):
            return 0
        return max(1,self.rotation_lower(state)+gate_moves_lower(state))
