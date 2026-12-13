"""Parallel independent candidate searches. Python 3.11+, standard library.
Each worker uses exact, resumable BFS and disjoint deterministic candidate indices.
The first requested number of distinct accepted stages are collected, regardless
of candidate completion order. Worker count is pinned for a run.
"""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path
import shutil
from generate import HERE, atomic_json, digest, exclusive_output, load_config, rule_version

def stop_workers(processes):
    # Hard process stop is intentional: a worker's SQLite transaction and
    # atomic manifest are its checkpoint. Never delete interrupted searches.
    for p in processes:
        if p.poll() is None:
            try: p.terminate()
            except ProcessLookupError: pass
    for p in processes:
        try: p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()

def collect(folder,manifest,run,workers):
    ids={r["stage_id"] for r in run["accepted"]}
    for index in range(workers):
        shard=folder/"workers"/str(index)
        source=shard/"run.json"
        if not source.exists(): continue
        # Windows replacement and reading may briefly contend.
        try: data=json.loads(source.read_text(encoding="utf-8"))
        except (FileNotFoundError,PermissionError): continue
        for item in data["accepted"]:
            if len(run["accepted"])>=run["config"]["count"]: return
            if item["stage_id"] in ids: continue
            record=json.loads((shard/item["file"]).read_text(encoding="utf-8"))
            if record["stage_id"]!=item["stage_id"] or record["candidate"]%workers!=index:
                raise ValueError("worker stage identity mismatch")
            name=f'stage-{len(run["accepted"])+1:04d}.json'
            atomic_json(folder/name,record)
            run["accepted"].append(dict(stage_id=item["stage_id"],file=name,
                shortest=item["shortest"],worker=index,candidate=record["candidate"]))
            atomic_json(manifest,run)
            ids.add(item["stage_id"])
            print("parallel accepted",len(run["accepted"]),"/",run["config"]["count"],
                  "candidate",record["candidate"],flush=True)

def parallel(conditions,folder,workers):
    if type(workers) is not int or workers<1: raise ValueError("workers must be positive")
    conditions=Path(conditions).resolve(); folder=Path(folder).resolve()
    c=load_config(conditions)
    implementation={**rule_version(),"parallel.py":digest((HERE/"parallel.py").read_text(encoding="utf-8"))}
    identity=digest(dict(config=c,implementation=implementation,workers=workers,
                         python=list(sys.version_info[:2])))
    with exclusive_output(folder):
        manifest=folder/"parallel-run.json"
        if manifest.exists():
            run=json.loads(manifest.read_text(encoding="utf-8"))
            if run["identity"]!=identity: raise ValueError("configuration, workers or implementation changed: use another output folder")
        else:
            if any(folder.glob("stage-*.json")) or (folder/"run.json").exists() or (folder/"workers").exists():
                raise ValueError("output folder has other run data")
            run=dict(identity=identity,config=c,implementation=implementation,workers=workers,accepted=[])
            atomic_json(manifest,run)
        processes=[]
        # Pass an immutable snapshot, so editing the user's TOML during
        # generation cannot change the conditions of a late-starting worker.
        snapshot=folder/"conditions.toml"
        if snapshot.exists():
            if load_config(snapshot)!=c: raise ValueError("condition snapshot mismatch")
        else:
            content=conditions.read_text(encoding="utf-8")
            temp=snapshot.with_suffix(".tmp")
            temp.write_text(content,encoding="utf-8")
            if load_config(temp)!=c: raise ValueError("conditions changed while reading")
            temp.replace(snapshot)
        collect(folder,manifest,run,workers)
        try:
            if len(run["accepted"])<c["count"]:
                for index in range(workers):
                    shard=folder/"workers"/str(index)
                    processes.append(subprocess.Popen([sys.executable,str(HERE/"generate.py"),
                        str(snapshot),"--output",str(shard),
                        "--candidate-offset",str(index),"--candidate-stride",str(workers)]))
                while True:
                    collect(folder,manifest,run,workers)
                    if len(run["accepted"])>=c["count"]: break
                    codes=[p.poll() for p in processes]
                    if any(x is not None and x!=0 for x in codes):
                        raise ValueError("worker stopped with error; checkpoints retained")
                    if all(x is not None for x in codes):
                        collect(folder,manifest,run,workers)
                        if len(run["accepted"])<c["count"]:
                            raise ValueError("workers ended without enough distinct stages")
                        break
                    time.sleep(0.5)
        finally:
            stop_workers(processes)
        if len(run["accepted"])==c["count"] and not c["keep_search_databases"]:
            # Only delete after all child processes have exited. A lock
            # prevents deletion if an older orphan worker is still running.
            for index in range(workers):
                shard=folder/"workers"/str(index)
                if not shard.exists(): continue
                with exclusive_output(shard):
                    if (shard/"work").exists(): shutil.rmtree(shard/"work")
        return run

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("conditions",type=Path); p.add_argument("--output",type=Path,required=True)
    p.add_argument("--workers",type=int,default=2)
    a=p.parse_args()
    try:
        parallel(a.conditions,a.output,a.workers)
        return 0
    except KeyboardInterrupt:
        print("Interrupted. Run the same command to resume.",file=sys.stderr)
        return 130
    except (OSError,ValueError,KeyError,TypeError) as e:
        print("Error:",e,file=sys.stderr)
        return 2
if __name__=="__main__": sys.exit(main())
