"""Template-free bounded joint geometry/plan proposal, experimental v1.

ASP describes a relaxed treasure route and arbitrary connected movable
shapes. Exact natural_rules replay is the authority. No claim of complete
physical synthesis, optimal generation, or cross-size transfer yet.
"""
import argparse
import itertools
import json
import time
from collections import Counter,defaultdict
from pathlib import Path
from natural_rules import initial,actions,apply,key,DIRS,PROOF_EVENTS
from reasoning_observation import transition
from search_adapter import GateRotations
from vendor.reasoning_cegis import a_star
from vendor.experiment_records import append_record,fingerprint

VERSION="joint-relaxed-v2"
MODEL=Path(__file__).with_name("joint_synthesis.lp")
RULESET="natural-0.46"

def cave_options(n,depth):
    """All existing primitive cave shapes; not strategy templates."""
    for z in range(depth):
        for x in range(n):
            for y in range(n):
                p=(x,y)
                for count in (1,2):
                    for ds in itertools.combinations(DIRS,count):
                        yield z,[dict(p=list(p),openings=[list(d) for d in ds])]
                for d in ((1,0),(0,1)):
                    q=(x+d[0],y+d[1])
                    if not all(0<=v<n for v in q): continue
                    back=(-d[0],-d[1])
                    for a in DIRS:
                        if a==d: continue
                        for b in DIRS:
                            if b==back: continue
                            yield z,[dict(p=list(p),openings=[list(d),list(a)]),
                                     dict(p=list(q),openings=[list(back),list(b)])]

def validate_request(r):
    keys=("n","depth","h","pieces","maxshape","fixedcount","icecount",
          "watercount","stonecount","cavecount","maxholes")
    if set(r)!=set(keys) or any(type(r[k]) is not int for k in keys):
        raise ValueError("request must specify integer finite domain bounds")
    if not (2<=r["n"]<=12 and 1<=r["depth"]<=3 and r["h"]>=1
            and r["maxshape"]>=1 and r["maxholes"]>=1
            and all(r[k]>=0 for k in keys)): raise ValueError("invalid bounds")
    if r["maxshape"]>r["n"]**2 or r["maxholes"]>r["n"]**2:
        raise ValueError("shape/hole bound exceeds layer")

def models(r,seed=0):
    import clingo
    validate_request(r)
    opts=list(cave_options(r["n"],r["depth"])) if r["cavecount"] else []
    facts=[]
    for i,(z,cells) in enumerate(opts):
        facts.append(f"cave_option({i}).")
        for c in cells:
            x,y=c["p"];facts.append(f"cave_cell({i},{z},{x},{y}).")
            for dx,dy in c["openings"]:
                facts.append(f"cave_open({i},{z},{x},{y},{dx},{dy}).")
    ctl=clingo.Control(["--warn=none","0",f"--seed={seed}","--rand-freq=0.05"]+
                       [v for k,a in r.items() for v in ("-c",f"{k}={a}")])
    ctl.add("base",[],MODEL.read_text(encoding="utf-8")+"\n"+"\n".join(facts))
    ctl.ground([("base",[])])
    with ctl.solve(yield_=True) as handle:
        for m in handle:
            atoms=[(s.name,tuple(a.number for a in s.arguments)) for s in m.symbols(shown=True)]
            yield decode(r,atoms,opts)

def decode(r,atoms,opts):
    layers=[dict(holes=[],blocks=[],caves=[]) for _ in range(r["depth"])]
    pieces=defaultdict(list); pz={}; actor={"water":[],"stone":[]}
    plan=[]; trajectory={}; initial_ball=None
    for name,a in sorted(atoms):
        if name=="own":
            p,z,x,y,t=a
            if t==0: pieces[p].append([x,y]);pz[p]=z
        elif name in ("fixed","hole"):
            z,x,y,t=a
            if t==0:
                if name=="fixed": layers[z]["blocks"].append(dict(fixed=True,cells=[[x,y]]))
                else: layers[z]["holes"].append([x,y])
        elif name=="ice":
            z,x,y=a;layers[z]["blocks"].append(dict(fixed=True,ice=True,cells=[[x,y]]))
        elif name in actor:
            z,x,y=a;actor[name].append(dict(z=z,p=[x,y],id=len(actor[name])+1))
        elif name=="cavepick":
            z,cells=opts[a[0]];layers[z]["caves"].append(dict(cells=cells))
        elif name=="ball":
            t,z,x,y=a;trajectory[t]=[z,x,y]
            if t==0: initial_ball=dict(z=z,p=[x,y])
        elif name in ("rot","move"): plan.append((a[0],name,a[1],a[2]))
    indices={}
    for p in sorted(pieces):
        z=pz[p];indices[p]=len(layers[z]["blocks"])
        layers[z]["blocks"].append(dict(fixed=False,cells=pieces[p]))
    path=[]
    # Exact replay re-resolves movable indices after ice creation/removal.
    for t,kind,i,d in sorted(plan):
        if kind=="rot": path.append(dict(kind="rotate",z=i,d=d))
        else: path.append(dict(kind="move",z=pz[i],i=indices[i],d=d))
    return dict(n=r["n"],layers=layers,ball=initial_ball,waters=actor["water"],
                stones=actor["stone"],winds=[]),path,trajectory

def replay(stage,path):
    try: s=initial(stage)
    except ValueError as e: return dict(status="invalid-start",reason=str(e))
    history=[];events=set(); last=[]
    # Track movable blocks by ordinal among movable blocks, stable across
    # all physics changes (only independent fixed ice can appear/disappear).
    for i,a in enumerate(path):
        if s["clear"]: break
        if a["kind"]=="move":
            z=a["z"]
            root_blocks=stage["layers"][z]["blocks"]
            ordinal=sum(not b["fixed"] for b in root_blocks[:a["i"]])
            current=[k for k,b in enumerate(s["layers"][z]["blocks"]) if not b["fixed"]]
            if ordinal>=len(current): return dict(status="illegal",history=history)
            a={**a,"i":current[ordinal]}
        if a not in actions(s): return dict(status="illegal",history=history)
        child,ev,trace=transition(s,a)
        events.update(ev);last.append(a)
        history.append(dict(action=a,events=sorted(ev),ball_after=child["ball"],
            phases=[dict(phase=t["phase"],facts=t["facts"]) for t in trace]))
        s=child
        if s["failed"]: return dict(status="failed",history=history)
    return dict(status="clear" if s["clear"] else "not-clear",history=history,
                path=last,events=sorted(events))

def certify(stage,required=(),cap=5000):
    """Exact shortest and per-event necessity; effect-level monitors pending."""
    root=initial(stage);lower=GateRotations(root)
    def successors(avoid=None):
        def f(s,m):
            for a in actions(s):
                child,events=apply(s,a)
                if not child["failed"] and avoid not in events: yield a,child,m
        return f
    normal=a_star(root,key,lambda s:s["clear"],successors(),max_states=cap,heuristic=lower)
    if normal["status"]!="solved": return dict(status="unverified",normal=normal)
    avoid={event:a_star(root,key,lambda s:s["clear"],successors(event),
          max_depth=normal["depth"],max_states=cap,heuristic=lower) for event in required}
    status=("counterexample" if any(a["status"]=="solved" for a in avoid.values()) else
            "unverified" if any(a["status"]=="incomplete" for a in avoid.values()) else
            "certified")
    return dict(status=status,normal=normal,avoid=avoid)

def run(request,output,budget=100,cap=5000,seed=0,required=(),minimum=1):
    if not set(required)<=set(PROOF_EVENTS): raise ValueError("unknown primitive event")
    if budget<1 or cap<1 or minimum<1: raise ValueError("positive experiment bounds required")
    output=Path(output);output.mkdir(parents=True,exist_ok=True)
    if (output/"records.jsonl").exists() or (output/"summary.json").exists():
        raise FileExistsError("use a new experiment output directory")
    provenance={name:fingerprint(Path(__file__).with_name(name).read_text(encoding="utf-8"))
                for name in ("joint_synthesis.lp","joint_synthesis.py","natural_rules.py")}
    counts=Counter();started=time.monotonic()
    stream=models(request,seed)
    try:
        for index in range(budget):
            begin=time.monotonic()
            try: stage,path,trajectory=next(stream)
            except StopIteration: break
            proposal_seconds=time.monotonic()-begin
            result=replay(stage,path);proof=None
            if result["status"]=="clear":
                proof=certify(stage,required,cap)
            status=result["status"] if proof is None else proof["status"]
            if status=="certified" and proof["normal"]["depth"]<minimum: status="below-target"
            counts[status]+=1
            append_record(output/"records.jsonl",dict(schema=1,version=VERSION,
                rules=RULESET,provenance=provenance,request=request,seed=seed,index=index,
                required=list(required),minimum=minimum,cap=cap,
                stage_id=fingerprint(stage),stage=stage,proposed_path=path,
                relaxed_trajectory=trajectory,replay=result,proof=proof,status=status,
                proposal_seconds=proposal_seconds,seconds=time.monotonic()-begin))
    finally: stream.close()
    summary=dict(counts=dict(counts),total_seconds=time.monotonic()-started,
                 request=request,version=VERSION,seed=seed,budget=budget,
                 required=list(required),minimum=minimum,cap=cap)
    (output/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf-8")
    return summary

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("request",type=Path)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--budget",type=int,default=100)
    p.add_argument("--cap",type=int,default=5000)
    p.add_argument("--seed",type=int,default=0)
    p.add_argument("--minimum",type=int,default=1)
    p.add_argument("--required",nargs="*",default=[])
    a=p.parse_args()
    print(json.dumps(run(json.loads(a.request.read_text()),a.output,a.budget,a.cap,
                         a.seed,a.required,a.minimum),indent=2))
