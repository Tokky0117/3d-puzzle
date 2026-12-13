"""Game-specific natural physics (rules 0.46), for offline PC generation.
No UI, hints, rating or network dependency. Compare with JS/Rust fixtures.
"""
from copy import deepcopy
from vendor.disk_bfs import encode
from vendor.move_resolution import resolve_moves

DIRS = ((0,-1),(1,0),(0,1),(-1,0))
GRAVITY = (0,1)
PROOF_EVENTS = ("ice-break","freeze","rise","wind","cave-exit","stone-break")

class UnstableStart(ValueError):
    pass

def add(p,d): return (p[0]+d[0],p[1]+d[1])
def neg(d): return (-d[0],-d[1])
def pos(o): return (o["z"], *o["p"])
def point(q): return {"z":q[0],"p":list(q[1:])}
def inside(s,q):
    z,x,y=q
    return 0<=z<len(s["layers"]) and 0<=x<s["n"] and 0<=y<s["n"]
def block(s,q):
    return next((b for b in s["layers"][q[0]]["blocks"] if list(q[1:]) in b["cells"]),None)
def cave(s,q):
    return next((c for g in s["layers"][q[0]].get("caves",[]) for c in g["cells"] if tuple(c["p"])==q[1:]),None)
def opens(c,d): return list(d) in c["openings"]
def hole(s,q): return list(q[1:]) in s["layers"][q[0]]["holes"]
def sources(s):
    return s["winds"] if "winds" in s else next((l["winds"] for l in s["layers"] if l.get("winds")),[])
def passage(s,q,t,kind):
    a,b=cave(s,q),cave(s,t)
    if a is None and b is None: return True
    d=(t[1]-q[1],t[2]-q[2])
    return kind=="ball" and q[0]==t[0] and d in DIRS and (a is None or opens(a,d)) and (b is None or opens(b,neg(d)))

def key(s):
    return encode([s["n"],s["ball"],s.get("waters",[]),s.get("stones",[]),
        s.get("heldBy"),s.get("riseSupport"),bool(s.get("clear")),bool(s.get("failed")),
        s.get("reached",0),s.get("winds"),s["layers"]])

def validate(s):
    n=s["n"]; layers=s["layers"]
    if type(n) is not int or not 2<=n<=12 or not 1<=len(layers)<=5:
        raise ValueError("bad board size")
    for z,l in enumerate(layers):
        holes=[tuple(p) for p in l["holes"]]
        if not holes or len(set(holes))!=len(holes) or (z==len(layers)-1 and len(holes)!=1) or any(not inside(s,(z,*p)) for p in holes):
            raise ValueError("bad holes")
        used=set()
        for b in l["blocks"]:
            cells=[tuple(p) for p in b["cells"]]
            if type(b["fixed"]) is not bool or not cells or (b.get("ice") and (not b["fixed"] or len(cells)!=1)):
                raise ValueError("bad block")
            if len(set(cells))!=len(cells) or used.intersection(cells) or any(not inside(s,(z,*p)) for p in cells):
                raise ValueError("bad block occupancy")
            reached={cells[0]}
            while True:
                new=reached|{p for p in cells if any(add(p,d) in reached for d in DIRS)}
                if new==reached: break
                reached=new
            if len(reached)!=len(cells): raise ValueError("disconnected block")
            used.update(cells)
        for g in l.get("caves",[]):
            if len(g["cells"]) not in (1,2): raise ValueError("bad cave size")
            locations={tuple(c["p"]):c for c in g["cells"]}
            external=0
            for c in g["cells"]:
                p=tuple(c["p"]); ds=[tuple(d) for d in c["openings"]]
                if p in used or not inside(s,(z,*p)) or not 1<=len(ds)<=2 or len(set(ds))!=len(ds) or any(d not in DIRS for d in ds):
                    raise ValueError("bad cave")
                used.add(p)
                for d in ds:
                    other=locations.get(add(p,d))
                    if other is None: external+=1
                    elif not opens(other,neg(d)): raise ValueError("nonreciprocal cave")
            if len(locations)==2:
                a,b=locations
                d=(b[0]-a[0],b[1]-a[1])
                if d not in DIRS or not opens(locations[a],d) or not opens(locations[b],neg(d)) or external!=2:
                    raise ValueError("bad two-cell tunnel")
    winds=sources(s)
    if "winds" in s and any(l.get("winds") for l in layers): raise ValueError("mixed wind schema")
    if "winds" not in s and any(l.get("winds") and l["winds"]!=winds for l in layers): raise ValueError("inconsistent wind sources")
    seen=set(); parity=set()
    for w in winds:
        p=tuple(w["p"]); d=tuple(w["d"])
        if not inside(s,(0,*p)) or d not in DIRS or inside(s,(0,*add(p,neg(d)))) or (p,d) in seen:
            raise ValueError("bad wind source")
        seen.add((p,d)); parity.add(sum(p)%2)
    if len(parity)>1: raise ValueError("wind source parity")
    for kind in ("waters","stones"):
        bodies=s.get(kind,[])
        if any(type(o["id"]) is not int for o in bodies) or len({o["id"] for o in bodies})!=len(bodies) or len({pos(o) for o in bodies})!=len(bodies):
            raise ValueError("bad actor IDs or occupancy")
    ball=pos(s["ball"]); waters={pos(o) for o in s.get("waters",[])}; stones={pos(o) for o in s.get("stones",[])}
    if stones.intersection(waters|{ball}): raise ValueError("illegal overlap")
    if any(not inside(s,q) or block(s,q) is not None for q in waters|stones|{ball}): raise ValueError("bad actor position")
    if any(cave(s,q) is not None for q in waters|stones): raise ValueError("non-treasure in cave")
    if s.get("heldBy") is not None and not any(o["id"]==s["heldBy"] and pos(o)==ball for o in s.get("waters",[])):
        raise ValueError("bad held treasure")

def wind_choices(s,z,block_at=None,cave_at=None):
    block_at=block_at or (lambda q:block(s,q))
    cave_at=cave_at or (lambda q:cave(s,q))
    hits={}
    for w in sources(s):
        p=tuple(w["p"]); d=tuple(w["d"]); distance=1; seen=set()
        while inside(s,(z,*p)) and block_at((z,*p)) is None:
            c=cave_at((z,*p)); incoming=neg(d)
            if c is not None and not opens(c,incoming): break
            outgoing=d if c is None else next((tuple(v) for v in c["openings"] if tuple(v)!=incoming),None)
            token=(p,d)
            if token in seen: break
            seen.add(token)
            hits.setdefault((z,*p),[]).append((outgoing,distance))
            if outgoing is None: break
            d=outgoing; p=add(p,d); distance+=1
    def choice(group):
        nearest={}; stop=float("inf")
        for d,distance in group:
            if d is None: stop=min(stop,distance)
            else: nearest[d]=min(distance,nearest.get(d,float("inf")))
        cancelled=[]
        for d,distance in list(nearest.items()):
            if d in nearest and nearest.get(neg(d))==distance:
                del nearest[d]; del nearest[neg(d)]; cancelled.append(distance)
        ranked=sorted(((distance,-d[1],d) for d,distance in nearest.items()),key=lambda a:a[:2])
        if ranked:
            distance,alignment,d=ranked[0]
            if distance<=stop and (len(ranked)==1 or ranked[0][:2]!=ranked[1][:2]):
                return d,distance,-alignment
        return None,min([stop,*cancelled,*([ranked[0][0]] if ranked else [])]),0
    return {q:choice(group) for q,group in hits.items()}

def settle(s, observer=None):
    """Settle an owned, validated board. Return state plus event/proof names."""
    events=set(); seen=set(); momentum={}; wind_cache={}
    n=s["n"]; depth=len(s["layers"]); has_wind=bool(sources(s))
    # The board is owned by this settle call. Geometry is stable between
    # ice breaks/freezes, so direct occupancy lookup avoids repeated scans.
    holes={(z,*p) for z,l in enumerate(s["layers"]) for p in l["holes"]}
    caves={(z,*c["p"]):c for z,l in enumerate(s["layers"])
           for g in l.get("caves",[]) for c in g["cells"]}
    block_index=None
    def block_at(q):
        nonlocal block_index
        if block_index is None:
            block_index={(z,*p):b for z,l in enumerate(s["layers"])
                         for b in l["blocks"] for p in b["cells"]}
        return block_index.get(q)
    def cave_at(q): return caves.get(q)
    def passable(q,t,kind):
        a,b=cave_at(q),cave_at(t)
        if a is None and b is None: return True
        d=(t[1]-q[1],t[2]-q[2])
        return kind=="ball" and q[0]==t[0] and d in DIRS and (a is None or opens(a,d)) and (b is None or opens(b,neg(d)))
    s.setdefault("waters",[]); s.setdefault("stones",[]); s.setdefault("heldBy",None)
    s.setdefault("clear",False); s.setdefault("failed",False)
    def capture():
        ball_pos=pos(s["ball"])
        s["heldBy"]=next((o["id"] for o in s["waters"] if pos(o)==ball_pos),None) if s["waters"] else None
    def support():
        z,x,y=pos(s["ball"])
        return s.get("riseSupport") is not None and s["heldBy"] is None and any(
            o["id"]==s["riseSupport"] and pos(o)==(z+1,x,y) for o in s["waters"])
    def prune():
        if not support(): s.pop("riseSupport",None)
    def board_changed():
        nonlocal block_index
        block_index=None
        seen.clear(); wind_cache.clear()
    before=clone_json(s) if observer is not None else None
    capture(); prune()
    if observer is not None and before!=s:
        observer("normalize",before,clone_json(s),{}, {})
    def step(kind):
        if kind=="wind" and not has_wind: return False
        bodies=[(f'w:{o["id"]}',"water",o,s["heldBy"]==o["id"]) for o in s["waters"]]
        bodies += [(f's:{o["id"]}',"stone",o,False) for o in s["stones"]]
        if s["heldBy"] is None: bodies.append(("ball","ball",s["ball"],False))
        bodies.sort(key=lambda b:b[0]); occupancy={pos(b[2]):b for b in bodies}
        claims={}; breaks={}; directions={}; freezes=[]
        for actor,typ,o,held in bodies:
            q=pos(o); z,x,y=q
            if kind=="wind":
                if z not in wind_cache: wind_cache[z]=wind_choices(s,z,block_at,cave_at)
                d,dist,alignment=wind_cache[z].get(q,(None,float("inf"),0))
            else: d,dist,alignment=(None if kind=="fall" else GRAVITY),0,0
            direction="fall" if kind=="fall" else (d if d is not None else None)
            directions[actor]=direction
            if kind!="fall" and d is None: continue
            target=(z+1,x,y) if kind=="fall" else (z,*add((x,y),d))
            if kind=="fall" and (q not in holes or cave_at(q) is not None or (typ=="ball" and support())): continue
            if target[0]!=depth:
                if not (0<=target[0]<depth and 0<=target[1]<n and 0<=target[2]<n) or not passable(q,target,typ): continue
                obstacle=block_at(target)
                if obstacle is not None and obstacle.get("ice") and typ=="water":
                    freezes.append(((actor,typ,o,held),target)); continue
                if obstacle is not None and not (obstacle.get("ice") and typ in ("ball","stone") and momentum.get(actor)==direction): continue
                if obstacle is not None: breaks[actor]=obstacle
            other=occupancy.get(target)
            can_capture=other is not None and ((typ=="ball" and other[1]=="water" and not other[3]) or (typ=="water" and not held and other[1]=="ball"))
            proposal={"id":actor,"target":target,"distance":dist,"alignment":alignment,
                      "occupant":other[0] if other else None,"canCapture":can_capture}
            claims.setdefault(target,[]).append(proposal)
        proposals=[p for group in claims.values() for p in group]
        if len(proposals)==1:
            p=proposals[0]
            moving={p["id"]:p["target"]} if p["occupant"] is None or p["canCapture"] else {}
        elif proposals:
            dest={p["id"]:p["target"] for p in proposals}
            moving={a:dest[a] for a in resolve_moves(proposals)}
        else:
            moving={}
        broken={q for a,q in moving.items() if a in breaks}
        freezing=[(b,q) for b,q in freezes if q not in broken]
        if freezing:
            board_changed()
            for (actor,typ,o,held),q in freezing:
                s["waters"]=[w for w in s["waters"] if w["id"]!=o["id"]]
                s["layers"][o["z"]]["blocks"].append({"fixed":True,"ice":True,"cells":[o["p"][:]]})
                momentum.pop(actor,None)
                if held: s["heldBy"]=None; s["failed"]=True
                events.add("freeze")
            prune(); return True
        # The reciprocal capture exception only involves a ball claim into
        # an unladen water's cell and that water's claim into the ball cell.
        # All other winner ranks were already handled by resolve_moves.
        if s["heldBy"] is None and s["waters"]:
            ball_pos=pos(s["ball"])
            reciprocal=claims.get(ball_pos,())
            if reciprocal:
                rank=lambda p:(p["distance"],-p["alignment"])
                def unique_winner(group):
                    first=None; best=None; tied=False
                    for p in group:
                        r=rank(p)
                        if best is None or r<best:
                            first,best,tied=p,r,False
                        elif r==best:
                            tied=True
                    return None if tied else first
                water_claim=unique_winner(reciprocal)
                if water_claim is not None:
                    for w in s["waters"]:
                        actor=f'w:{w["id"]}'
                        if actor!=water_claim["id"]: continue
                        ball_claim=unique_winner(claims.get(pos(w),()))
                        if ball_claim is not None and ball_claim["id"]=="ball":
                            s["ball"]=point(pos(w)); capture(); prune()
                            momentum.pop("ball",None); momentum.pop(actor,None)
                            events.add("capture"); return True
                        break
        if broken: board_changed()
        for actor,q in moving.items():
            if actor in breaks:
                s["layers"][q[0]]["blocks"].remove(breaks[actor])
                momentum.pop(actor,None); events.add("ice-break")
                if actor.startswith("s:"): events.add("stone-break")
        for actor,_,_,_ in bodies:
            d=directions[actor]
            if actor in moving: momentum[actor]=d
            elif d is not None and momentum.get(actor)==d: momentum.pop(actor,None)
        if not moving: return False
        was_held=s["heldBy"]
        for actor,typ,o,held in bodies:
            if actor not in moving: continue
            q=moving[actor]
            if q[0]==depth:
                if typ=="water": s["waters"]=[w for w in s["waters"] if w["id"]!=o["id"]]
                if typ=="stone": s["stones"]=[w for w in s["stones"] if w["id"]!=o["id"]]
                if typ=="ball" or held: s["clear"]=True; s["heldBy"]=None
            else:
                if typ=="ball" and kind!="fall" and cave_at(pos(o)) is not None and cave_at(q) is None: events.add("cave-exit")
                o.update(point(q))
                if held: s["ball"]=point(q)
        if not s["clear"]:
            capture(); s["reached"]=max(s.get("reached",0),s["ball"]["z"])
        prune()
        if was_held!=s["heldBy"]:
            momentum.pop("ball",None)
            if s["heldBy"] is not None: momentum.pop(f'w:{s["heldBy"]}',None)
        events.add("goal" if s["clear"] else kind)
        return True
    def rise():
        z,x,y=pos(s["ball"])
        if s["heldBy"] is None or z==0: return False
        q=(z-1,x,y)
        if q not in holes or block_at(q) is not None or cave_at(q) is not None or any(pos(o)==q for o in s["stones"]): return False
        carrier=s["heldBy"]; s["ball"]=point(q); capture(); s["riseSupport"]=carrier
        prune(); momentum.pop("ball",None); events.add("rise"); return True
    # Only the optional observation path makes snapshots.
    def observed_step(kind):
        before=clone_json(s)
        old_momentum=dict(momentum)
        changed=step(kind)
        if changed:
            observer(kind,before,clone_json(s),old_momentum,dict(momentum))
        return changed
    def observed_rise():
        before=clone_json(s)
        old_momentum=dict(momentum)
        changed=rise()
        if changed:
            observer("rise",before,clone_json(s),old_momentum,dict(momentum))
        return changed
    advance=step if observer is None else observed_step
    ascend=rise if observer is None else observed_rise
    phase="fall"
    while not s["clear"] and not s["failed"]:
        # Within one settle call, only actor positions/list membership,
        # support, reached and momentum change between geometry resets.
        token=(phase,pos(s["ball"]),
               tuple((o["id"],*pos(o)) for o in s["waters"]),
               tuple((o["id"],*pos(o)) for o in s["stones"]),
               s["heldBy"],s.get("riseSupport"),s.get("reached"),
               tuple(sorted(momentum.items())))
        if token in seen:
            before=clone_json(s) if observer is not None else None
            s["failed"]=True; events.add("cycle")
            if observer is not None:
                observer("cycle",before,clone_json(s),dict(momentum),dict(momentum))
            break
        seen.add(token)
        if phase=="fall":
            if not advance("fall"): phase="wind"
        elif phase=="wind": phase="fall" if advance("wind") else "slide"
        elif phase=="slide": phase="fall" if advance("slide") else "rise"
        elif ascend(): phase="fall"
        else: break
    return s,events

def initial(stage):
    s=deepcopy(stage)
    validate(s)
    if s["ball"]["z"]!=0 or s.get("clear") or s.get("failed") or s.get("riseSupport") is not None:
        raise ValueError("bad initial state")
    s,events=settle(s)
    if events or s["clear"] or s["failed"]: raise UnstableStart("unstable start")
    return s

def actions(s):
    if s["clear"] or s["failed"]: return
    n=s["n"]
    actors={}
    for o in [s["ball"],*s["waters"],*s["stones"]]:
        actors.setdefault(o["z"],set()).add(tuple(o["p"]))
    for z in range(s["ball"]["z"]+1):
        for d in (-1,1): yield {"kind":"rotate","z":z,"d":d}
        l=s["layers"][z]
        owner={tuple(p):i for i,b in enumerate(l["blocks"]) for p in b["cells"]}
        blocked={tuple(c["p"]) for g in l.get("caves",[]) for c in g["cells"]}
        blocked.update(actors.get(z,()))
        for i,b in enumerate(l["blocks"]):
            if b["fixed"] or b.get("ice"): continue
            for d,(dx,dy) in enumerate(DIRS):
                for x,y in b["cells"]:
                    q=(x+dx,y+dy)
                    if not (0<=q[0]<n and 0<=q[1]<n) or q in blocked or owner.get(q,i)!=i:
                        break
                else:
                    yield {"kind":"move","z":z,"i":i,"d":d}

def clone_json(value):
    # All engine states are JSON trees; avoid deepcopy dispatch and memo
    # overhead while still returning an independent mutable state.
    if type(value) is dict: return {k:clone_json(v) for k,v in value.items()}
    if type(value) is list: return [clone_json(v) for v in value]
    return value

def apply(s,a,observer=None):
    t=clone_json(s); z=a["z"]; l=t["layers"][z]; d=a["d"]; n=t["n"]
    if a["kind"]=="move":
        b=l["blocks"][a["i"]]; b["cells"]=[list(add(p,DIRS[d])) for p in b["cells"]]
    else:
        def rot(p): return [n-1-p[1],p[0]] if d==1 else [p[1],n-1-p[0]]
        def vec(p): return [-p[1],p[0]] if d==1 else [p[1],-p[0]]
        l["holes"]=[rot(p) for p in l["holes"]]
        for b in l["blocks"]: b["cells"]=[rot(p) for p in b["cells"]]
        for g in l.get("caves",[]):
            for c in g["cells"]: c["p"]=rot(c["p"]); c["openings"]=[vec(v) for v in c["openings"]]
        for o in [t["ball"],*t["waters"],*t["stones"]]:
            if o["z"]==z: o["p"]=rot(o["p"])
    if observer is not None:
        observer("action",clone_json(s),clone_json(t),{}, {})
    return settle(t,observer)

def successors(s,avoid=None):
    for a in actions(s):
        child,events=apply(s,a)
        if not child["failed"] and avoid not in events: yield a,child

def labeled_successors(s):
    """Pure legal nonfailed transitions with event labels for exact proofs."""
    for action in actions(s):
        child,events=apply(s,action)
        if not child["failed"]:
            yield action,child,events
