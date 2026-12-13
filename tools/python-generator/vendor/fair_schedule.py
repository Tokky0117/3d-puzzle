"""Fair checkpointed candidate scheduling for independent exact searches.

Ranking is a preference, not a pruning rule. Each finite round admits a
fixed number of new candidates and gives every pending candidate one slice.
No limit on the number of rounds, states, candidates or total runtime.
The caller persists the JSON-compatible state after admission and each turn.
"""
class SearchPaused(Exception):
    """A committed search slice ended; this is not a terminal search result."""

class ExpansionSlice:
    def __init__(self,quantum,batch_size):
        if type(quantum) is not int or quantum<1 or type(batch_size) is not int or batch_size<1:
            raise ValueError("invalid slice settings")
        self.quantum=quantum
        self.batch_size=batch_size
        self.used=0
        self.previous={}
    def progress(self,label,report):
        # Reports are emitted after committed batches. The first report of
        # a resumed search may include old work; charge at most one batch.
        expanded=report["expanded"]
        prior=self.previous.get(label,max(0,expanded-self.batch_size))
        if expanded<prior: raise ValueError("search progress went backwards")
        self.used+=expanded-prior
        self.previous[label]=expanded
        if report["status"]=="running" and self.used>=self.quantum:
            raise SearchPaused()

def initial_schedule(offset=0):
    return dict(next_candidate=offset,round=0,pending={},queue=[],paused_slices=0)

def open_round(state,*,admit,stride,classify):
    """Admit deterministic candidate indices; classify returns (rank,rejection).
    Rejection must be supported by the caller's exact precheck, not a score.
    Return rejected indices/statuses. Every pending index is queued once.
    """
    if state["queue"]: return []
    if type(admit) is not int or admit<1 or type(stride) is not int or stride<1:
        raise ValueError("invalid admission settings")
    rejected=[]
    for _ in range(admit):
        i=state["next_candidate"]
        rank,status=classify(i)
        if status is None:
            state["pending"][str(i)]=list(rank)
        else:
            rejected.append((i,status))
        state["next_candidate"]=i+stride
    state["round"]+=1
    state["queue"]=sorted((int(k) for k in state["pending"]),
                          key=lambda i:(state["pending"][str(i)],i))
    return rejected

def finish_turn(state,index,*,completed):
    if not state["queue"] or state["queue"][0]!=index or str(index) not in state["pending"]:
        raise ValueError("candidate is not the current turn")
    state["queue"].pop(0)
    if completed: del state["pending"][str(index)]
    else: state["paused_slices"]+=1
