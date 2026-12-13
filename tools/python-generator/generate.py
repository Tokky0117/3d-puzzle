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
from natural_rules import DIRS, PROOF_EVENTS, UnstableStart, initial, key, successors, apply
from vendor.disk_bfs import solve, encode
from vendor.disk_astar import solve as astar
from search_adapter import canonical_key, RelaxedRotations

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
    exact_keys(stage,("size","layers","count","seed"),"stage")
    exact_keys(b,("fill_percent","movable_percent","shapes"),"blocks")
    exact_keys(g,("ice","water","stone","cave","wind"),"gimmicks")
    exact_keys(p,("required_events","min_moves"),"proof")
    exact_keys(st,("keep_search_databases","transaction_batch"),"storage")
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
    return dict(size=n,layers=depth,count=count,seed=seed,ordinary_cells=cells,
        movable_cells=mobile,shapes=shapes,gimmicks=gimmicks,required_events=required,
        min_moves=whole(p.get("min_moves",1),"min_moves",1,1000000),
        keep_search_databases=keep,transaction_batch=whole(st.get("transaction_batch",128),"transaction_batch",1,10000))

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

def digest(data): return hashlib.sha256(encode(data)).hexdigest()
def rule_version():
    files=[HERE/"generate.py",HERE/"natural_rules.py",HERE/"vendor/disk_bfs.py",HERE/"vendor/move_resolution.py",HERE/"vendor/worker_group.py",HERE/"vendor/disk_astar.py",HERE/"search_adapter.py"]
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

def generate(c,folder):
    folder=Path(folder)
    with exclusive_output(folder):
        return _generate(c,folder)

def _generate(c,folder):
    identity=digest({"config":c,"implementation":rule_version(),"python":list(sys.version_info[:2])})
    manifest=folder/"run.json"
    if manifest.exists():
        run=json.loads(manifest.read_text(encoding="utf-8"))
        if run["identity"]!=identity: raise ValueError("configuration or rule version changed: use another output folder")
    else:
        if any(folder.glob('stage-*.json')) or (folder/'work').exists():
            raise ValueError('output folder has data but no run manifest')
        run={"identity":identity,"config":c,"implementation":rule_version(),"python":list(sys.version_info[:2]),"next_candidate":c.get("candidate_offset",0),
             "accepted":[],"stats":{}}
        atomic_json(manifest,run)
    # A crash after persisting the manifest but before cleanup must not
    # strand old search databases. The exclusive output lock is held here.
    if not c["keep_search_databases"] and (folder/"work").exists():
        for stale in (folder/"work").iterdir():
            if stale.is_dir() and stale.name.isdecimal() and int(stale.name)<run["next_candidate"]:
                shutil.rmtree(stale)
    while len(run["accepted"])<c["count"]:
        i=run["next_candidate"]; stage=candidate(c,i); status="packing"; record=None
        work=folder/"work"/str(i)
        if stage is not None:
            try: root=initial(stage)
            except UnstableStart: status="unstable"
            else:
                stage_id=digest(stage)
                if any(x["stage_id"]==stage_id for x in run["accepted"]): status="duplicate"
                else:
                    last=0.0
                    mode=c.get("search_mode","bfs")
                    heuristic=None
                    def search(avoid=None,depth=None):
                        nonlocal last,heuristic
                        last=0.0
                        label=avoid or "normal"
                        def progress(report):
                            nonlocal last
                            now=time.monotonic()
                            if now-last>=5 or report["status"]!="running":
                                print("candidate",i,label,report,flush=True); last=now
                        dbpath=work/(label+".sqlite")
                        summary=work/(label+".result.json")
                        if summary.exists():
                            result=json.loads(summary.read_text(encoding="utf-8"))
                        else:
                            args=dict(signature={"run":identity,"candidate":i,"avoid":avoid},
                                key=key if mode=="bfs" else canonical_key,
                                goal=lambda s:s["clear"],successors=lambda s:successors(s,avoid),
                                max_depth=depth,batch_size=c["transaction_batch"],progress=progress,
                                record_path=avoid is None)
                            if mode=="astar":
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
                                restricted=search(event,shortest)
                                if restricted["status"]!="no-solution-within-depth":
                                    status="avoidable:"+event; break
                                proofs.append({"event":event,"maxMoves":shortest,"without":{k:v for k,v in restricted.items() if k!="path"}})
                            if status=="accepted":
                                record={"stage":stage,"shortest":shortest,"path":path,
                                    "search":{k:v for k,v in normal.items() if k!="path"},"proofs":proofs,
                                    "events":sorted(events),"candidate":i,"stage_id":stage_id,
                                    "conditions":c,"implementation":rule_version(),"quality":"not-evaluated"}
        if record is not None:
            filename=f'stage-{len(run["accepted"])+1:04d}.json'
            atomic_json(folder/filename,record)
            run["accepted"].append({"stage_id":record["stage_id"],"file":filename,"shortest":record["shortest"]})
        run["stats"][status]=run["stats"].get(status,0)+1
        run["next_candidate"]=i+c.get("candidate_stride",1)
        atomic_json(manifest,run)
        if not c["keep_search_databases"] and work.exists(): shutil.rmtree(work)
        print("candidate",i,status,"accepted",len(run["accepted"]),"/",c["count"],flush=True)
    return run

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("conditions",type=Path); parser.add_argument("--output",type=Path,default=Path("generation-output"))
    parser.add_argument("--check",action="store_true",help="validate and display exact cell targets without generation")
    parser.add_argument("--search",choices=("bfs","canonical-bfs","astar"),default="bfs",
                        help="exact search mode; new modes use equivalent block states")
    parser.add_argument("--candidate-offset",type=int,default=0,help=argparse.SUPPRESS)
    parser.add_argument("--candidate-stride",type=int,default=1,help=argparse.SUPPRESS)
    args=parser.parse_args()
    try:
        c=load_config(args.conditions)
        if not 1<=args.candidate_stride or not 0<=args.candidate_offset<args.candidate_stride:
            raise ValueError("invalid candidate shard")
        if args.candidate_stride!=1:
            c.update(candidate_offset=args.candidate_offset,candidate_stride=args.candidate_stride)
        if args.search!="bfs": c["search_mode"]=args.search
        if args.check: print(json.dumps(c,ensure_ascii=False,indent=2)); return 0
        generate(c,args.output)
        return 0
    except KeyboardInterrupt:
        print("Interrupted. Run the same command to resume.",file=sys.stderr); return 130
    except (OSError,ValueError,KeyError,TypeError,sqlite3.Error) as exc:
        print("Error:",exc,file=sys.stderr); return 2
if __name__=="__main__": sys.exit(main())
