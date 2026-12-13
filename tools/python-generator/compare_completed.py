"""Re-prove a completed baseline stage without modifying its old output.

No candidate regeneration, no proof budget. The default does not feed
the baseline's solution to A*. Optional seeded comparison is labeled.
The old search report is the reference, not independent proof of truth.
"""
import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

from generate import (atomic_json,digest,exclusive_output,rule_version,
                      make_guard,add_resource_options)
from natural_rules import initial,actions,apply,labeled_successors
from fast_root_codec import FastRootCodec,CODEC_ID
from search_adapter import RelaxedRotations
from vendor.disk_astar_proof import solve
from vendor.resource_guard import ResourcePause,RESOURCE_PAUSE_EXIT,available_memory


def load_reference(path):
    raw=path.read_bytes()
    ref=json.loads(raw)
    stage=ref["stage"]
    root=initial(stage)
    witness=ref["path"]
    shortest=ref["shortest"]
    if type(shortest) is not int or shortest<1 or len(witness)!=shortest:
        raise ValueError("reference must contain a completed clearing path")
    if ref["search"]["status"]!="solved":
        raise ValueError("reference search is incomplete")
    required=ref["conditions"]["required_events"]
    if not isinstance(required,list) or any(not isinstance(e,str) for e in required) or len(set(required))!=len(required):
        raise ValueError("invalid reference required events")
    proofs=ref["proofs"]
    if [p["event"] for p in proofs]!=required or any(
        p["maxMoves"]!=shortest or p["without"]["status"]!="no-solution-within-depth" for p in proofs):
        raise ValueError("reference event certificates are incomplete")
    s=root
    events=set()
    for a in witness:
        if a not in actions(s):
            raise ValueError("reference action is not legal under current rules")
        s,new=apply(s,a)
        events.update(new)
        if s["failed"]:
            raise ValueError("reference witness fails under current rules")
    if not s["clear"] or not set(required)<=events:
        raise ValueError("reference witness does not satisfy its recorded conditions")
    return ref,root,required,hashlib.sha256(raw).hexdigest()


def ensure_separate(source,output):
    source=source.resolve()
    output=output.resolve()
    old=source.parent
    if output==old or old in output.parents or output in old.parents:
        raise ValueError("comparison output must be separate from the baseline output tree")


def peak_rss_bytes():
    # This comparison runs in one process (no transition workers).
    if sys.platform.startswith("linux"):
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*1024
    if sys.platform=="win32":
        import ctypes
        from ctypes import wintypes
        class Counters(ctypes.Structure):
            _fields_=[("cb",wintypes.DWORD),("PageFaultCount",wintypes.DWORD),
                      *[(n,ctypes.c_size_t) for n in
                        ("PeakWorkingSetSize","WorkingSetSize","QuotaPeakPagedPoolUsage",
                         "QuotaPagedPoolUsage","QuotaPeakNonPagedPoolUsage","QuotaNonPagedPoolUsage",
                         "PagefileUsage","PeakPagefileUsage")]]
        counters=Counters()
        counters.cb=ctypes.sizeof(counters)
        process=ctypes.windll.kernel32.GetCurrentProcess
        process.restype=wintypes.HANDLE
        read=ctypes.windll.psapi.GetProcessMemoryInfo
        read.argtypes=[wintypes.HANDLE,ctypes.POINTER(Counters),wintypes.DWORD]
        read.restype=wintypes.BOOL
        if read(process(),ctypes.byref(counters),counters.cb):
            return int(counters.PeakWorkingSetSize)
    return None


def compare(source,output,*,seed_witness=False,baseline_seconds=None,
            min_free_gib=20,min_available_mib=1024,progress_hook=None):
    source,output=Path(source),Path(output)
    ensure_separate(source,output)
    if baseline_seconds is not None and baseline_seconds<=0:
        raise ValueError("baseline seconds must be positive")
    ref,root,required,source_hash=load_reference(source)
    stage=ref["stage"]
    implementation=rule_version()
    implementation[Path(__file__).name]=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    settings=dict(source_sha256=source_hash,stage_id=digest(stage),seed_witness=seed_witness,
                  implementation=implementation,python=list(sys.version_info[:2]),
                  baseline_seconds=baseline_seconds)
    identity=digest(settings)
    with exclusive_output(output):
        manifest=output/"comparison.json"
        if manifest.exists():
            data=json.loads(manifest.read_text(encoding="utf-8"))
            if data["identity"]!=identity:
                raise ValueError("comparison input or implementation changed; use a new output")
            if data["status"] in ("match","mismatch"):
                return data
        else:
            if any(p.name!=".run.lock" for p in output.iterdir()):
                raise ValueError("comparison output must be empty or contain its own manifest")
            data=dict(identity=identity,settings=settings,status="running",
                      baseline=dict(shortest=ref["shortest"],search=ref["search"],
                                    proofs=ref["proofs"],seconds=baseline_seconds,
                                    implementation=ref.get("implementation")),
                      observed_active_seconds=0.0,peak_process_rss_bytes=None,
                      min_sampled_available_ram_bytes=None)
            atomic_json(manifest,data)
        prior=data["observed_active_seconds"]
        start=time.monotonic()
        last=start
        latest=None
        guard=make_guard(output,min_free_gib,min_available_mib)
        def save(status,report=None):
            nonlocal last
            now=time.monotonic()
            data["status"]=status
            data["observed_active_seconds"]=round(prior+now-start,3)
            rss=peak_rss_bytes()
            if rss is not None:
                data["peak_process_rss_bytes"]=max(data.get("peak_process_rss_bytes") or 0,rss)
            available=available_memory()
            if available is not None:
                old=data.get("min_sampled_available_ram_bytes")
                data["min_sampled_available_ram_bytes"]=available if old is None else min(old,available)
            data["db_bytes"]=sum(p.stat().st_size for p in output.glob("proof.sqlite*"))
            if report is not None:
                data["optimized"]={k:v for k,v in report.items() if k!="path"}
            atomic_json(manifest,data)
            last=now
        def progress(report):
            nonlocal latest
            latest=report
            if report["status"]!="running" or time.monotonic()-last>=5:
                save("running",report)
                print("comparison",report,flush=True)
            if report["status"]=="running":
                guard.check()
            if progress_hook is not None:
                progress_hook(report)
        try:
            guard.check(force=True)
            codec=FastRootCodec(root)
            h=RelaxedRotations(root,access_aware=True)
            result=solve(output/"proof.sqlite",root,signature=identity,
                key=codec.key,goal=lambda s:s["clear"],successors=labeled_successors,
                heuristic=h,required_events=required,batch_size=128,progress=progress,
                state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID,
                upper_witness=ref["path"] if seed_witness else None)
            shortest=len(result["path"]) if result["status"]=="solved" else None
            match=result["status"]=="solved" and shortest==ref["shortest"] and not result["avoidable_events"]
            if result["status"]=="solved":
                # Recheck the new representative, not just the event bitset.
                state=root
                events=set()
                for a in result["path"]:
                    if a not in actions(state):
                        raise RuntimeError("optimized proof produced illegal action")
                    state,new=apply(state,a)
                    events.update(new)
                if not state["clear"] or state["failed"]:
                    raise RuntimeError("optimized proof produced invalid witness")
                if not (set(required)-set(result["avoidable_events"]))<=events:
                    raise RuntimeError("optimized witness contradicts its event proof")
            data["optimized_shortest"]=shortest
            data["shortest_matches"]=shortest==ref["shortest"]
            data["necessity_matches"]=result["status"]=="solved" and not result["avoidable_events"]
            data["optimized_path"]=result["path"]
            if match:
                # Export a normal stage certificate for the independent JS auditor.
                conditions={**ref["conditions"],"search_mode":"fast-bounded-astar-proof"}
                record=dict(stage=stage,stage_id=digest(stage),path=result["path"],
                    shortest=shortest,search={k:v for k,v in result.items() if k!="path"},
                    proofs=[dict(event=e,maxMoves=shortest,without=dict(
                        status="no-solution-within-depth",method="shared-shortest-prefix",
                        expanded=result["expanded"],visited=result["visited"])) for e in required],
                    events=sorted(events),conditions=conditions,implementation=implementation,
                    quality="not-evaluated")
                atomic_json(output/"optimized-stage.json",record)
            save("match" if match else "mismatch",result)
            return data
        except (KeyboardInterrupt,ResourcePause):
            save("paused",latest)
            raise


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("baseline_stage",type=Path)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--seed-witness",action="store_true",
                   help="separate experiment using the baseline solution as an upper bound")
    p.add_argument("--baseline-seconds",type=float,
                   help="measured same-stage baseline search time, not total generation time")
    add_resource_options(p)
    a=p.parse_args()
    try:
        result=compare(a.baseline_stage,a.output,seed_witness=a.seed_witness,
            baseline_seconds=a.baseline_seconds,min_free_gib=a.min_free_gib,
            min_available_mib=a.min_available_mib)
    except ResourcePause as exc:
        print("Paused:",exc,file=sys.stderr)
        return RESOURCE_PAUSE_EXIT
    except KeyboardInterrupt:
        print("Paused: interrupt; rerun the same command to resume",file=sys.stderr)
        return 130
    print(json.dumps({k:v for k,v in result.items() if k not in ("settings","baseline","optimized_path")},
                     ensure_ascii=False,indent=2))
    return 0 if result["status"]=="match" else 1


if __name__=="__main__":
    raise SystemExit(main())
