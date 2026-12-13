import itertools
import tempfile
from pathlib import Path
from joint_synthesis import models,replay,certify,cave_options,run
from vendor.experiment_records import records,fingerprint

base=dict(n=4,depth=1,h=1,pieces=0,maxshape=4,fixedcount=0,
          icecount=0,watercount=0,stonecount=0,cavecount=0,maxholes=1)
# This simplest domain contains genuine one-turn solutions. No fixed pattern.
with tempfile.TemporaryDirectory() as tmp:
    summary=run(base,tmp,budget=64,cap=1000)
    assert summary["counts"].get("certified",0)>0,summary
    rows=list(records(Path(tmp)/"records.jsonl"))
    assert len(rows)==sum(summary["counts"].values())
    for row in rows:
        assert fingerprint(row["stage"])==row["stage_id"]
        if row["status"]=="certified":
            assert row["proof"]["normal"]["depth"]==1
            assert replay(row["stage"],row["proposed_path"])["status"]=="clear"
# Exercise the same compiler with nontrivial free geometry and all primitive
# gimmick domains. Existence of a relaxed model is not a verified stage.
for patch in (dict(pieces=1,maxshape=3),dict(icecount=1),dict(stonecount=1),
              dict(watercount=1),dict(cavecount=1),dict(depth=2,h=2),
              dict(depth=2,h=2,watercount=1,stonecount=1,icecount=1,cavecount=1,pieces=1)):
    stream=models({**base,**patch})
    try:
        stage,path,traj=next(stream)
        assert len(stage["layers"])==patch.get("depth",1)
        assert len(path)==patch.get("h",1)
        replay(stage,path)
    finally: stream.close()
assert any(len(cells)==2 for _,cells in cave_options(4,1))
print("Joint synthesis reference smoke tests passed")
