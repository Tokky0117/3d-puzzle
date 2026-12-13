"""Paired exact-assignment CEGIS versus conditional shortcut reuse."""
import argparse,json
from pathlib import Path
from reasoning_cegis import run

def compare(output,n=4,budget=24,cap=2500):
    output=Path(output); output.mkdir(parents=True,exist_ok=True)
    base=run(output/"baseline",n,budget,2,cap,False)
    reuse=run(output/"reuse",n,budget,2,cap,True)
    rows=[]
    for a,b in zip(base,reuse):
        name=a["family"]+".json"
        x=json.loads((output/"baseline"/name).read_text())["rows"]
        y=json.loads((output/"reuse"/name).read_text())["rows"]
        matched=[(r["stage"],r["target"]) for r in x]==[(r["stage"],r["target"]) for r in y]
        if not matched: raise RuntimeError("candidate sequence differs")
        for u,v in zip(x,y):
            up,vp=u["proof"],v["proof"]
            if up["status"]!="incomplete" and vp["status"]!="incomplete" and up["status"]!=vp["status"]:
                raise RuntimeError("proof status mismatch")
            if up.get("normal",{}).get("depth")!=vp.get("normal",{}).get("depth"):
                raise RuntimeError("shortest mismatch")
        row=dict(family=a["family"],matched=matched,baseline=a,reuse=b)
        rows.append(row)
        print("reuse comparison",json.dumps(row),flush=True)
    (output/"comparison.json").write_text(json.dumps(rows,indent=2),encoding="utf-8")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",required=True)
    p.add_argument("--budget",type=int,default=24)
    p.add_argument("--state-cap",type=int,default=2500)
    a=p.parse_args()
    compare(a.output,budget=a.budget,cap=a.state_cap)
