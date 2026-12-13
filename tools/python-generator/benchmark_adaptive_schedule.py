"""Compare fair and adaptive allocation on deterministic search workloads.

The synthetic model measures allocation, not real puzzle search performance.
"""
import json
from vendor.fair_schedule import initial_schedule,open_round,finish_turn,adaptive_quantum

def simulate(adaptive,rounds=120):
    state=initial_schedule()
    visits={}
    expansions=0
    for _ in range(rounds):
        open_round(state,admit=2,stride=1,classify=lambda i:((i%5,),None),adaptive=adaptive)
        for i in list(state["queue"]):
            q=adaptive_quantum(state,i,4096) if adaptive else 4096
            expansions+=q
            visits[i]=visits.get(i,0)+1
            finish_turn(state,i,completed=False)
    return dict(rounds=rounds,admitted=state["next_candidate"],
                pending=len(state["pending"]),oldest_candidate_visits=visits[0],
                total_slices=state["paused_slices"],allocated_expansions=expansions)

if __name__=="__main__":
    result={"fair":simulate(False),"adaptive":simulate(True)}
    print("schedule model",json.dumps(result),flush=True)
