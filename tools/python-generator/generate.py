"""Condition-driven local puzzle generation. Python 3.11+, standard library only."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import math
import random
import shutil
import sqlite3
import sys
import time
import tomllib
from pathlib import Path
from natural_rules import DIRS, PROOF_EVENTS, UnstableStart, initial, key, successors, apply, labeled_successors
from vendor.disk_bfs import solve, encode
from vendor.disk_astar import solve as astar
from vendor.disk_proof import solve as shared_proof
from vendor.disk_astar_proof import solve as astar_proof
from vendor.transition_pool import TransitionPool
from search_adapter import canonical_key, RelaxedRotations, GateRotations, candidate_priority
from vendor.fair_schedule import SearchPaused, ExpansionSlice, initial_schedule, open_round, finish_turn, adaptive_quantum
from vendor.resource_guard import ResourceGuard, ResourcePause, RESOURCE_PAUSE_EXIT
from board_codec import binary_key, pack_state, unpack_state, CODEC_ID
from witness_generation import guide,guide_chain,guide_targeted
from root_codec import RootCodec, CODEC_ID as ROOT_CODEC_ID
from fast_root_codec import FastRootCodec, CODEC_ID as FAST_ROOT_CODEC_ID
from witness_shortening import shorten,trace

HERE=Path(__file__).resolve().parent
SHAPES={
 "single": [(0,0)], "domino": [(0,0),(1,0)], "line3": [(0,0),(1,0),(2,0)],
 "L3": [(0,0),(0,1),(1,1)], "square": [(0,0),(1,0),(0,1),(1,1)],
 "T4": [(0,0),(1,0),(2,0),(1,1)], "L4": [(0,0),(0,1),(0,2),(1,2)],
 "line4": [(0,0),(1,0),(2,0),(3,0)], "S4": [(1,0),(2,0),(0,1),(1,1)]
}
def variants(shape):
    out=set()
    for mirror in (1,-1):
        cells=[(x*mirror,y) for x,y in shape]
        for _ in range(4):
            a=min(x for x,y in cells); b=min(y for x,y in cells)
            out.add(tuple(sorted((x-a,y-b) for x,y in cells)))
            cells=[(-y,x) for x,y in cells]
    return sorted(out)
VARIANTS={name:variants(shape) for name,shape in SHAPES.items()}

def whole(value,name,lo,hi):
    if type(value) is not int or not lo<=value<=hi: raise ValueError(name+" out of range")
    return value
def percent(value,name):
    if type(value) not in (int,float) or not math.isfinite(value) or not 0<=value<=100: raise ValueError(name+" must be 0..100")
    return value
def rounds(value): return math.floor(value+0.5)
def exact_keys(obj,allowed,label):
    if not isinstance(obj,dict) or set(obj)-set(allowed): raise ValueError("unknown or invalid "+label+" field(s)")

def load_config(path):
    c=tomllib.loads(Path(path).read_text(encoding="utf-8"))
    exact_keys(c,("stage","blocks","gimmicks","proof","storage"),"config")
    stage=c["stage"]; b=c["blocks"]; g=c.get("gimmicks",{}); p=c.get("proof",{}); st=c.get("storage",{})
    exact_keys(stage,("size","layers","count","seed","construction"),"stage")
    exact_keys(b,("fill_percent","movable_percent","shapes"),"blocks")
    exact_keys(g,("ice","water","stone","cave","wind"),"gimmicks")
    exact_keys(p,("required_events","min_moves"),"proof")
    exact_keys(st,("keep_search_databases","transaction_batch","transition_workers","retain_solved_candidates"),"storage")
    n=whole(stage["size"],"size",3,12); depth=whole(stage["layers"],"layers",1,5)
    count=whole(stage.get("count",1),"count",1,1000000)
    seed=whole(stage.get("seed",1),"seed",0,2**64-1)
    fills=b["fill_percent"]
    if not isinstance(fills,list): fills=[fills]*depth
    if len(fills)!=depth: raise ValueError("fill_percent must specify each layer")
    cells=[rounds(n*n*percent(x,"fill_percent")/100) for x in fills]
    movable=b.get("movable_percent",70)
    if not isinstance(movable,list): movable=[movable]*depth
    if len(movable)!=depth: raise ValueError("movable_percent must specify each layer")
    mobile=[rounds(q*percent(v,"movable_percent")/100) for q,v in zip(cells,movable)]
    shapes=b.get("shapes",["single","domino","L3"])
    if not isinstance(shapes,list) or not shapes or any(x not in SHAPES for x in shapes) or len(set(shapes))!=len(shapes):
        raise ValueError("unknown, duplicate or empty shapes")
    sizes={len(SHAPES[x]) for x in shapes}
    def representable(q):
        reachable={0}
        for i in range(1,q+1):
            if any(i-size in reachable for size in sizes): reachable.add(i)
        return q in reachable
    for z,q in enumerate(cells):
        if q>n*n-(z==0) or q-mobile[z]>n*n-1 or not representable(mobile[z]) or not representable(q-mobile[z]):
            raise ValueError("block cell target impossible on layer "+str(z+1))
    gimmicks={name:whole(g.get(name,0),name,0,n*n*depth) for name in ("ice","water","stone","cave","wind")}
    if sum(cells)+sum(gimmicks[x] for x in ("ice","water","stone","cave"))+1>n*n*depth:
        raise ValueError("not enough cells for blocks and gimmicks")
    if gimmicks["wind"]>2*n: raise ValueError("too many same-parity exterior winds")
    required=p.get("required_events",[])
    if not isinstance(required,list) or len(set(required))!=len(required) or any(x not in PROOF_EVENTS for x in required):
        raise ValueError("invalid proof.required_events")
    needs={"ice-break":("ice",),"freeze":("ice","water"),"rise":("water",),
           "wind":("wind",),"cave-exit":("cave",),"stone-break":("ice","stone")}
    if any(not gimmicks[k] for e in required for k in needs[e]) or ("rise" in required and depth<2):
        raise ValueError("required event has no corresponding gimmick")
    keep=st.get("keep_search_databases",False)
    if type(keep) is not bool: raise ValueError("keep_search_databases must be boolean")
    retain=st.get("retain_solved_candidates",True)
    if type(retain) is not bool: raise ValueError("retain_solved_candidates must be boolean")
    construction=stage.get("construction","random")
    if construction not in ("random","witness","witness-chain","witness-targeted"): raise ValueError("invalid stage.construction")
    transition_workers=st.get("transition_workers",1)
    if type(transition_workers) is not int or transition_workers<1: raise ValueError("transition_workers must be positive")
    return dict(size=n,layers=depth,count=count,seed=seed,construction=construction,transition_workers=transition_workers,ordinary_cells=cells,
        movable_cells=mobile,shapes=shapes,gimmicks=gimmicks,required_events=required,
        min_moves=whole(p.get("min_moves",1),"min_moves",1,1000000),
        keep_search_databases=keep,retain_solved_candidates=retain,transaction_batch=whole(st.get("transaction_batch",128),"transaction_batch",1,10000))

def candidate(c,index):
    rng=random.Random(f'{c["seed"]}:{index}')
    n=c["size"]; depth=c["layers"]
    points=[(x,y) for y in range(n) for x in range(n)]
    layers=[{"holes":[list(rng.choice(points))],"blocks":[],"caves":[]} for _ in range(depth)]
    # Start actors on the ordinary lower edge when possible. Exact counts
    # are enforced; an unstable start is rejected by the rule adapter.
    used=[set() for _ in layers]
    actors={"waters":[],"stones":[]}
    def pick_cell(allow_layers,edge=False,avoid_holes=False):
        opts=[(z,p) for z in allow_layers for p in points
              if p not in used[z] and (not avoid_holes or list(p) not in layers[z]["holes"])]
        if edge:
            bottom=[o for o in opts if o[1][1]==n-1]
            if bottom: opts=bottom
        if not opts: return None
        z,p=rng.choice(opts); used[z].add(p); return z,p
    pos=pick_cell([0],True,True)
    if pos is None: return None
    ball={"z":0,"p":list(pos[1])}
    for singular,plural in (("water","waters"),("stone","stones")):
        for i in range(c["gimmicks"][singular]):
            q=pick_cell(range(depth),True,True)
            if q is None: return None
            actors[plural].append({"id":i+1,"z":q[0],"p":list(q[1])})
    for _ in range(c["gimmicks"]["ice"]):
        q=pick_cell(range(depth))
        if q is None: return None
        layers[q[0]]["blocks"].append({"fixed":True,"ice":True,"cells":[list(q[1])]})
    for _ in range(c["gimmicks"]["cave"]):
        q=pick_cell(range(depth),False,True)
        if q is None: return None
        z,p=q
        directions=[d for d in DIRS if 0<=p[0]+d[0]<n and 0<=p[1]+d[1]<n]
        d=rng.choice(directions); neighbor=(p[0]+d[0],p[1]+d[1])
        if rng.randrange(2)==0 and neighbor not in used[z] and list(neighbor) not in layers[z]["holes"]:
            used[z].add(neighbor); back=(-d[0],-d[1])
            exit_dirs=[v for v in DIRS if v!=back and 0<=neighbor[0]+v[0]<n and 0<=neighbor[1]+v[1]<n]
            cells=[{"p":list(p),"openings":[list(d),list(rng.choice([v for v in directions if v!=d]))]},
                   {"p":list(neighbor),"openings":[list(back),list(rng.choice(exit_dirs))]}]
        else:
            cells=[{"p":list(p),"openings":[list(v) for v in rng.sample(directions,rng.choice((1,2)))]}]
        layers[z]["caves"].append({"cells":cells})
    def fill(z,target,fixed):
        sizes={len(SHAPES[name]) for name in c["shapes"]}
        reachable={0}
        for k in range(1,target+1):
            if any(k-size in reachable for size in sizes): reachable.add(k)
        while target:
            names=[name for name in c["shapes"] if target-len(SHAPES[name]) in reachable]
            rng.shuffle(names); placed=False
            for name in names:
                shapes=VARIANTS[name][:]; rng.shuffle(shapes)
                anchors=points[:]; rng.shuffle(anchors)
                for shape in shapes:
                    for x,y in anchors:
                        cells=[(x+dx,y+dy) for dx,dy in shape]
                        if any(a>=n or b>=n or (a,b) in used[z] or
                               (fixed and [a,b] in layers[z]["holes"]) for a,b in cells): continue
                        used[z].update(cells)
                        layers[z]["blocks"].append({"fixed":fixed,"cells":[list(p) for p in cells]})
                        target-=len(cells); placed=True; break
                    if placed: break
                if placed: break
            if not placed: return False
        return True
    for z in range(depth):
        if not fill(z,c["ordinary_cells"][z]-c["movable_cells"][z],True) or not fill(z,c["movable_cells"][z],False):
            return None
    parity=rng.randrange(2)
    exterior=[{"p":list(p),"d":list(d)} for p in points for d in DIRS
              if sum(p)%2==parity and not (0<=p[0]-d[0]<n and 0<=p[1]-d[1]<n)]
    if len(exterior)<c["gimmicks"]["wind"]: return None
    winds=rng.sample(exterior,c["gimmicks"]["wind"])
    return {"n":n,"layers":layers,"ball":ball,**actors,"winds":winds}

def prepare_candidate(c,index):
    stage=candidate(c,index)
    # Retain unmodified random candidates on even indices. Odd indices
    # may use a replay-verified last-hole proposal; failed probes fall back.
    if index%2:
        if c.get("construction","random")=="witness-targeted":
            return guide_targeted(stage,c,index)
        if c.get("construction","random")=="witness-chain":
            return guide_chain(stage,c,index)
        if c.get("construction","random")=="witness":
            return guide(stage,c,index)
    return stage,None

def digest(data): return hashlib.sha256(encode(data)).hexdigest()
def rule_version():
    files=[HERE/"generate.py",HERE/"natural_rules.py",HERE/"vendor/disk_bfs.py",HERE/"vendor/move_resolution.py",HERE/"vendor/worker_group.py",HERE/"vendor/disk_astar.py",HERE/"search_adapter.py",HERE/"vendor/fair_schedule.py",HERE/"vendor/resource_guard.py",HERE/"board_codec.py",HERE/"vendor/disk_proof.py",HERE/"witness_generation.py",HERE/"vendor/transition_pool.py",HERE/"vendor/disk_astar_proof.py",HERE/"root_codec.py",HERE/"fast_root_codec.py",HERE/"witness_shortening.py"]
    return {p.relative_to(HERE).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
def atomic_json(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    # A parallel reader can briefly hold the destination open on Windows.
    # Retry only transient permission errors; propagate persistent I/O failure.
    for attempt in range(21):
        try:
            temp.replace(path)
            break
        except PermissionError:
            if attempt==20: raise
            time.sleep(0.05)

@contextmanager
def exclusive_output(folder):
    # OS lock releases automatically even if the process is killed. The
    # persistent lock file itself is harmless and must not be removed.
    folder=Path(folder); folder.mkdir(parents=True,exist_ok=True)
    with (folder/".run.lock").open("a+b") as lock:
        lock.seek(0,2)
        if lock.tell()==0: lock.write(b"0"); lock.flush()
        lock.seek(0)
        if sys.platform=="win32":
            import msvcrt
            try: msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            except OSError as exc: raise ValueError("output folder already in use") from exc
            try: yield
            finally: lock.seek(0); msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1)
        else:
            import fcntl
            try: fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
            except OSError as exc: raise ValueError("output folder already in use") from exc
            try: yield
            finally: fcntl.flock(lock.fileno(),fcntl.LOCK_UN)

def generate(c,folder,guard=None):
    folder=Path(folder)
    with exclusive_output(folder):
        if guard is not None: guard.check(force=True)
        workers=c.get("transition_workers",1)
        if type(workers) is not int or workers<1:
            raise ValueError("transition_workers must be positive")
        if workers>1:
            if c.get("search_mode","bfs") not in ("binary-proof","binary-astar-proof","compact-astar-proof","compact-access-astar-proof","bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof"):
                raise ValueError("transition_workers>1 requires a shared proof search mode")
            with TransitionPool(labeled_successors,workers) as pool:
                return _generate(c,folder,guard,pool.expand)
        return _generate(c,folder,guard)

def _generate(c,folder,guard=None,batch_successors=None):
    identity=digest({"config":c,"implementation":rule_version(),"python":list(sys.version_info[:2])})
    manifest=folder/"run.json"
    if manifest.exists():
        run=json.loads(manifest.read_text(encoding="utf-8"))
        if run["identity"]!=identity: raise ValueError("configuration or rule version changed: use another output folder")
    else:
        if any(folder.glob('stage-*.json')) or (folder/'work').exists() or (folder/"pool").exists():
            raise ValueError('output folder has data but no run manifest')
        run={"identity":identity,"config":c,"implementation":rule_version(),"python":list(sys.version_info[:2]),"next_candidate":c.get("candidate_offset",0),
             "accepted":[],"stats":{}}
        atomic_json(manifest,run)
    fair=c.get("schedule_mode","serial") in ("fair","adaptive")
    if fair and "schedule" not in run:
        run["schedule"]=initial_schedule(run["next_candidate"])
        atomic_json(manifest,run)
    # Resume cleanup must preserve old pending searches in fair mode.
    if not c["keep_search_databases"] and (folder/"work").exists():
        for stale in (folder/"work").iterdir():
            if stale.is_dir() and stale.name.isdecimal():
                obsolete=(stale.name not in run["schedule"]["pending"] and
                          int(stale.name)<run["next_candidate"]) if fair else int(stale.name)<run["next_candidate"]
                if obsolete: shutil.rmtree(stale)
    if fair:
        return _generate_fair(c,folder,manifest,run,identity,guard,batch_successors)
    while len(run["accepted"])<c["count"]:
        i=run["next_candidate"]
        if guard is not None: guard.check()
        status,record=_evaluate_candidate(c,folder,run,i,identity,guard=guard,batch_successors=batch_successors)
        _record_completion(folder,run,status,record)
        run["next_candidate"]=i+c.get("candidate_stride",1)
        atomic_json(manifest,run)
        _cleanup_candidate(c,folder,i)
        print("candidate",i,status,"accepted",len(run["accepted"]),"/",c["count"],flush=True)
    return run

def _evaluate_candidate(c,folder,run,i,identity,budget=None,guard=None,batch_successors=None):
    work=folder/"work"/str(i)
    stage,witness=prepared_candidate(c,i,work,identity); status="packing"; record=None
    if stage is not None:
        try: root=initial(stage)
        except UnstableStart: status="unstable"
        else:
            stage_id=digest(stage)
            if any(x["stage_id"]==stage_id for x in run["accepted"]): status="duplicate"
            else:
                last=0.0
                mode=c.get("search_mode","bfs")
                upper=witness
                if mode in ("shortened-bounded-astar-proof","gate-bounded-astar-proof"):
                    if guard is not None: guard.check(force=True)
                    upper=prepared_upper(stage,witness,work,identity)
                    if upper is not None and len(upper)<c["min_moves"]:
                        # A concrete legal clearing path shorter than the
                        # minimum disproves eligibility, regardless of its
                        # event set. Validate even cached paths before using
                        # them for rejection. No shortest-proof DB is needed.
                        trace(stage,upper)
                        retain_candidate(folder,c,i,stage,upper,"too-short")
                        return "too-short",None
                heuristic=None
                compact=(FastRootCodec(root) if mode in ("fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof") else
                         RootCodec(root) if mode in ("compact-astar-proof","compact-access-astar-proof","bounded-access-astar-proof") else None)
                def search(avoid=None,depth=None):
                    nonlocal last,heuristic
                    last=0.0
                    label=avoid or "normal"
                    def progress(report):
                        nonlocal last
                        now=time.monotonic()
                        if now-last>=5 or report["status"]!="running":
                            print("candidate",i,label,report,flush=True); last=now
                        if report["status"]=="running" and guard is not None: guard.check()
                        if budget is not None: budget.progress(label,report)
                    dbpath=work/(label+".sqlite")
                    summary=work/(label+".result.json")
                    if summary.exists():
                        result=json.loads(summary.read_text(encoding="utf-8"))
                    else:
                        if guard is not None: guard.check(force=True)
                        args=dict(signature={"run":identity,"candidate":i,"avoid":avoid},
                            key=key if mode=="bfs" else binary_key if mode.startswith("binary-") else canonical_key,
                            goal=lambda s:s["clear"],successors=lambda s:successors(s,avoid),
                            max_depth=depth,batch_size=c["transaction_batch"],progress=progress,
                            record_path=avoid is None)
                        if mode.startswith("binary-"):
                            args.update(state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID)
                        if compact is not None:
                            args.update(key=compact.key,state_pack=compact.pack,state_unpack=compact.unpack,codec_id=FAST_ROOT_CODEC_ID if mode in ("fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof") else ROOT_CODEC_ID)
                        if mode in ("binary-proof","binary-astar-proof","compact-astar-proof","compact-access-astar-proof","bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof"):
                            # The shared search certifies all shortest paths at once.
                            args.pop("max_depth")
                            args.pop("record_path")
                            args.update(successors=labeled_successors,required_events=c["required_events"])
                            if mode in ("binary-astar-proof","compact-astar-proof","compact-access-astar-proof","bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof"):
                                if heuristic is None: heuristic=GateRotations(root) if mode=="gate-bounded-astar-proof" else RelaxedRotations(root,access_aware=mode in ("compact-access-astar-proof","bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof"))
                                if mode in ("bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof"): args["upper_witness"]=upper
                                result=astar_proof(dbpath,root,heuristic=heuristic,batch_successors=batch_successors,**args)
                            else:
                                result=shared_proof(dbpath,root,batch_successors=batch_successors,**args)
                        elif mode in ("astar","binary-astar"):
                            if heuristic is None: heuristic=RelaxedRotations(root)
                            result=astar(dbpath,root,heuristic=heuristic,**args)
                        else: result=solve(dbpath,root,**args)
                        # Persist the completed proof/witness before removing its
                        # DB. On interruption, resume from the small summary.
                        atomic_json(summary,result)
                    if not c["keep_search_databases"]:
                        for suffix in ("","-wal","-shm"):
                            Path(str(dbpath)+suffix).unlink(missing_ok=True)
                    return result
                normal=search()
                status=normal["status"]
                if status=="solved":
                    path=normal["path"]; shortest=len(path)
                    if shortest<c["min_moves"]: status="too-short"
                    else:
                        end=root; events=set()
                        for a in path:
                            end,new=apply(end,a); events.update(new)
                        if not end["clear"]: raise RuntimeError("invalid witness")
                        proofs=[]; status="accepted"
                        for event in c["required_events"]:
                            if event not in events: status="missing:"+event; break
                            if mode in ("binary-proof","binary-astar-proof","compact-astar-proof","compact-access-astar-proof","bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof"):
                                if event in normal["avoidable_events"]:
                                    status="avoidable:"+event; break
                                restricted=dict(status="no-solution-within-depth",
                                    method="shared-shortest-prefix",
                                    expanded=normal["expanded"],visited=normal["visited"])
                            else:
                                restricted=search(event,shortest)
                            if restricted["status"]!="no-solution-within-depth":
                                status="avoidable:"+event; break
                            proofs.append({"event":event,"maxMoves":shortest,"without":{k:v for k,v in restricted.items() if k!="path"}})
                        if status=="accepted":
                            record={"stage":stage,"shortest":shortest,"path":path,
                                "search":{k:v for k,v in normal.items() if k!="path"},"proofs":proofs,
                                "events":sorted(events),"candidate":i,"stage_id":stage_id,
                                "conditions":c,"implementation":rule_version(),"quality":"not-evaluated"}
                if normal["status"]=="solved" and status!="accepted":
                    retain_candidate(folder,c,i,stage,normal["path"],status,
                                     shortest=len(normal["path"]),search=normal)
    return status,record

def retain_candidate(folder,c,i,stage,path,reason,*,shortest=None,search=None):
    """Preserve a replay-verified solution, not an automatically approved stage.
    Candidate index makes writes idempotent on resume. A certified result
    supersedes its own earlier feasible-only record, never the reverse.
    """
    if not c.get("retain_solved_candidates",True):
        return
    states=trace(stage,path)
    events=set()
    for state,a in zip(states,path):
        _,new=apply(state,a)
        events.update(new)
    dest=folder/"pool"/f"candidate-{i:08d}.json"
    if dest.exists():
        old=json.loads(dest.read_text(encoding="utf-8"))
        if old["stage_id"]!=digest(stage):
            raise ValueError("candidate pool identity mismatch")
        if old["shortest"] is not None and shortest is None:
            return
    avoidable=None if search is None else search.get("avoidable_events")
    necessary=None if avoidable is None else [e for e in c["required_events"] if e not in avoidable]
    atomic_json(dest,dict(format="candidate-pool-v1",stage_id=digest(stage),
        candidate=i,stage=stage,path=path,witness_length=len(path),
        shortest=shortest,proof_status="shortest-verified" if shortest is not None else "feasible-only",
        search=None if search is None else {k:v for k,v in search.items() if k!="path"},
        events=sorted(events),necessary_events=necessary,avoidable_events=avoidable,
        original_conditions=c,rejection_reason=reason,quality="not-evaluated",
        implementation=rule_version(),publication_status="not-approved"))

def _record_completion(folder,run,status,record):
    if record is not None:
        filename=f'stage-{len(run["accepted"])+1:04d}.json'
        atomic_json(folder/filename,record)
        run["accepted"].append({"stage_id":record["stage_id"],"file":filename,"shortest":record["shortest"]})
    run["stats"][status]=run["stats"].get(status,0)+1

def _cleanup_candidate(c,folder,i):
    work=folder/"work"/str(i)
    if not c["keep_search_databases"] and work.exists(): shutil.rmtree(work)

def prepared_candidate(c,i,work,identity):
    # Keep the deterministic but potentially expensive construction result
    # across fair-schedule turns. The manifest and cache are version-bound.
    if c.get("construction","random")=="random":
        return prepare_candidate(c,i)
    path=work/"prepared.json"
    if path.exists():
        cached=json.loads(path.read_text(encoding="utf-8"))
        if cached["identity"]!=identity or cached["candidate"]!=i:
            raise ValueError("candidate preparation cache belongs to a different run")
        return cached["stage"],cached["witness"]
    stage,witness=prepare_candidate(c,i)
    atomic_json(path,dict(identity=identity,candidate=i,stage=stage,witness=witness))
    return stage,witness

def prepared_upper(stage,witness,work,identity):
    if witness is None:
        return None
    cache=work/"upper.json"
    signature=digest(dict(identity=identity,stage=stage,witness=witness))
    if cache.exists():
        data=json.loads(cache.read_text(encoding="utf-8"))
        if data["signature"]!=signature:
            raise ValueError("upper witness cache belongs to a different candidate")
        return data["path"]
    path=shorten(stage,witness)
    atomic_json(cache,dict(signature=signature,path=path))
    return path

def _screen_candidate(c,i,work=None,identity=None):
    stage,witness=prepare_candidate(c,i)
    if stage is None: return (), "packing"
    try: root=initial(stage)
    except UnstableStart: return (), "unstable"
    priority,rejected=candidate_priority(root,c)
    if rejected in ("too-short","avoidable-or-missing-one-step") and work is not None and c.get("retain_solved_candidates",True):
        # The first-step rejection proves the shortest distance is one.
        # Evaluate ALL clearing edges to establish event necessity at depth 1.
        clears=[(a,events) for a,child,events in labeled_successors(root) if child["clear"]]
        if not clears: raise RuntimeError("one-step rejection has no legal clearing action")
        necessary=set.intersection(*(set(e) for _,e in clears))
        avoidable=[e for e in c["required_events"] if e not in necessary]
        retain_candidate(work.parent.parent,c,i,stage,[clears[0][0]],rejected,shortest=1,
                         search=dict(status="solved",avoidable_events=avoidable,method="all-one-step-goals"))
    if c.get("construction","random") in ("witness","witness-chain","witness-targeted") and rejected is None:
        priority=(int(witness is None),*priority)
    if rejected is None and work is not None and c.get("construction","random")!="random":
        atomic_json(work/"prepared.json",dict(identity=identity,candidate=i,stage=stage,witness=witness))
    return priority,rejected

def _generate_fair(c,folder,manifest,run,identity,guard=None,batch_successors=None):
    s=run["schedule"]
    adaptive=c.get("schedule_mode")=="adaptive"
    while len(run["accepted"])<c["count"]:
        if guard is not None: guard.check()
        if not s["queue"]:
            rejected=open_round(s,admit=c["admit_candidates"],stride=c.get("candidate_stride",1),
                                classify=lambda i:_screen_candidate(c,i,folder/"work"/str(i),identity),adaptive=adaptive)
            run["next_candidate"]=s["next_candidate"]
            for i,status in rejected:
                run["stats"][status]=run["stats"].get(status,0)+1
            atomic_json(manifest,run)
            for i,status in rejected:
                print("candidate",i,"precheck",status,flush=True)
            print("schedule round",s["round"],"pending",len(s["pending"]),
                  "admitted through",s["next_candidate"],flush=True)
            if not s["queue"]: continue
        i=s["queue"][0]
        quantum=adaptive_quantum(s,i,c["slice_expansions"]) if adaptive else c["slice_expansions"]
        budget=ExpansionSlice(quantum,c["transaction_batch"])
        try:
            status,record=_evaluate_candidate(c,folder,run,i,identity,budget,guard,batch_successors)
        except SearchPaused:
            finish_turn(s,i,completed=False)
            atomic_json(manifest,run)
            print("candidate",i,"paused","slice expanded",budget.used,
                  "pending",len(s["pending"]),flush=True)
            continue
        _record_completion(folder,run,status,record)
        finish_turn(s,i,completed=True)
        atomic_json(manifest,run)
        _cleanup_candidate(c,folder,i)
        print("candidate",i,status,"accepted",len(run["accepted"]),"/",c["count"],flush=True)
    if not c["keep_search_databases"] and (folder/"work").exists():
        shutil.rmtree(folder/"work")
    return run

def schedule_config(c,mode,quantum,admit):
    if mode not in ("serial","fair","adaptive"): raise ValueError("invalid schedule mode")
    if type(quantum) is not int or quantum<1 or type(admit) is not int or admit<1:
        raise ValueError("slice expansions and candidate admission must be positive")
    if mode in ("fair","adaptive"):
        c.update(schedule_mode=mode,slice_expansions=quantum,admit_candidates=admit)
    return c


SEARCH_MODES=("bfs","canonical-bfs","astar","binary-bfs","binary-astar","binary-proof","binary-astar-proof","compact-astar-proof","compact-access-astar-proof","bounded-access-astar-proof","fast-bounded-astar-proof","shortened-bounded-astar-proof","gate-bounded-astar-proof")

def add_resource_options(parser):
    parser.add_argument("--min-free-gib",type=int,default=20,
                        help="pause below this free SSD capacity in GiB; 0 disables")
    parser.add_argument("--min-available-mib",type=int,default=1024,
                        help="pause below this available physical RAM in MiB; 0 disables")

def make_guard(folder,min_free_gib,min_available_mib):
    return ResourceGuard(folder,min_free_bytes=min_free_gib*1024**3,
                         min_available_bytes=min_available_mib*1024**2,
                         notice=lambda message:print(message,file=sys.stderr,flush=True))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("conditions",type=Path); parser.add_argument("--output",type=Path,default=Path("generation-output"))
    parser.add_argument("--check",action="store_true",help="validate and display exact cell targets without generation")
    parser.add_argument("--search",choices=SEARCH_MODES,default="bfs",
                        help="exact search mode; new modes use equivalent block states")
    parser.add_argument("--schedule",choices=("serial","fair","adaptive"),default="serial",
                        help="fair mode saves a slice and rotates through ranked candidates")
    parser.add_argument("--slice-expansions",type=int,default=4096)
    parser.add_argument("--admit-candidates",type=int,default=2)
    parser.add_argument("--candidate-offset",type=int,default=0,help=argparse.SUPPRESS)
    parser.add_argument("--candidate-stride",type=int,default=1,help=argparse.SUPPRESS)
    add_resource_options(parser)
    args=parser.parse_args()
    try:
        c=load_config(args.conditions)
        if not 1<=args.candidate_stride or not 0<=args.candidate_offset<args.candidate_stride:
            raise ValueError("invalid candidate shard")
        if args.candidate_stride!=1:
            c.update(candidate_offset=args.candidate_offset,candidate_stride=args.candidate_stride)
        if args.search!="bfs": c["search_mode"]=args.search
        schedule_config(c,args.schedule,args.slice_expansions,args.admit_candidates)
        if args.check: print(json.dumps(c,ensure_ascii=False,indent=2)); return 0
        guard=make_guard(args.output,args.min_free_gib,args.min_available_mib)
        generate(c,args.output,guard)
        return 0
    except ResourcePause as exc:
        print("Paused:",exc,". Checkpoints retained; free resources and rerun.",file=sys.stderr,flush=True)
        return RESOURCE_PAUSE_EXIT
    except KeyboardInterrupt:
        print("Interrupted. Run the same command to resume.",file=sys.stderr); return 130
    except (OSError,ValueError,KeyError,TypeError,sqlite3.Error) as exc:
        print("Error:",exc,file=sys.stderr); return 2
if __name__=="__main__": sys.exit(main())
