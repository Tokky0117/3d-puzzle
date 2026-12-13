"""Measure only screening overhead; does not predict generation completion."""
import json
import time
from generate import _screen_candidate
def main():
    c=dict(size=8,layers=3,count=10,seed=24,ordinary_cells=[22]*3,movable_cells=[15]*3,
           shapes=["single","domino","line3","L3","square","T4","L4","line4","S4"],
           gimmicks=dict(ice=3,water=2,stone=2,cave=1,wind=1),
           required_events=["ice-break","wind"],min_moves=15)
    start=time.perf_counter()
    records=[]
    for i in range(16):
        rank,status=_screen_candidate(c,i)
        records.append(dict(candidate=i,rank=rank,status=status))
    admitted=sorted([r for r in records if r["status"] is None],key=lambda r:(r["rank"],r["candidate"]))
    print("screening",json.dumps(dict(seconds=round(time.perf_counter()-start,3),
        tested=len(records),rejected=len(records)-len(admitted),
        priority=[r["candidate"] for r in admitted],details=records)),flush=True)
if __name__=="__main__": main()
