"""Disk-backed exact A* with all-shortest-path individual event proofs.

Requires an admissible nonnegative integer heuristic (zero at goals), unit
cost edges, and keys preserving goals and labeled transition equivalence.
Equal-g mask improvements reopen nodes, including goals; shorter arrivals
replace the mask. Immutable links retain a legal witness. Termination only
when all frontier f <= best goal distance have been processed. An optional
concrete upper witness is replayed against the exact transition function;
only nodes with f strictly greater than its length may be omitted. Optional
ordered batch_successors computes pure transitions speculatively; only the
current minimum frontier node is committed. Superseded IDs are discarded.
"""
import json
import sqlite3
import zlib
from pathlib import Path


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def pack(value):
    return zlib.compress(encode(value), 1)


def unpack(blob):
    return json.loads(zlib.decompress(blob))


def solve(path, root, *, signature, key, goal, successors, heuristic,
          required_events, batch_size=128, progress=None,
          state_pack=pack, state_unpack=unpack, codec_id="json-zlib-v1",
          upper_witness=None, batch_successors=None, prefetch=16):
    events = tuple(required_events)
    if len(set(events)) != len(events) or any(not isinstance(e, str) for e in events):
        raise ValueError("required events must be distinct strings")
    if type(batch_size) is not int or batch_size < 1:
        raise ValueError("invalid batch size")
    if type(prefetch) is not int or prefetch<1:
        raise ValueError("invalid prefetch window")
    bits = {e: 1 << i for i, e in enumerate(events)}
    all_bits = (1 << len(events)) - 1
    width = max(1, (len(events)+7)//8)
    def blob(mask):
        return mask.to_bytes(width,"little")
    def mask_of(value):
        return int.from_bytes(value,"little")
    def token(s):
        return zlib.compress(key(s),1)
    def estimate(s):
        h = heuristic(s)
        if type(h) is not int or h < 0 or (goal(s) and h != 0):
            raise ValueError("invalid heuristic")
        return h
    # A concrete, replayable solution is an upper bound, not a search cap.
    # Validate it from the exact root even if a caller already replayed it.
    ceiling=None
    if upper_witness is not None:
        if not isinstance(upper_witness,(list,tuple)):
            raise ValueError("upper_witness must be an action sequence")
        state=root
        for action in upper_witness:
            if goal(state):
                raise ValueError("upper witness continues after goal")
            matches=[child for a,child,_ in successors(state) if a==action]
            if len(matches)!=1:
                raise ValueError("upper witness contains illegal or ambiguous action")
            state=matches[0]
        if not goal(state):
            raise ValueError("upper witness does not reach goal")
        ceiling=len(upper_witness)
        if estimate(root)>ceiling:
            raise ValueError("heuristic exceeds verified upper bound")
    identity = encode(dict(format="astar-proof-3",signature=signature,root=root,
                           events=events,codec=codec_id,zlib=zlib.ZLIB_RUNTIME_VERSION,
                           upper_witness=upper_witness))
    path=Path(path)
    path.parent.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(path,timeout=30)
    try:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA cache_size=-32768")
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
            row=db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is not None and row[0]!=identity:
                raise ValueError("checkpoint belongs to a different search")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS meta(
            id INTEGER PRIMARY KEY CHECK(id=1), identity BLOB NOT NULL,
            status TEXT NOT NULL, goal_id INTEGER, best_depth INTEGER,
            goal_mask BLOB NOT NULL, expanded INTEGER NOT NULL,
            visited INTEGER NOT NULL, next_id INTEGER NOT NULL, reopened INTEGER NOT NULL
          );
          CREATE TABLE IF NOT EXISTS best(
            token BLOB PRIMARY KEY, g INTEGER NOT NULL, node_id INTEGER NOT NULL,
            mask BLOB NOT NULL
          ) WITHOUT ROWID;
          CREATE TABLE IF NOT EXISTS frontier(
            id INTEGER PRIMARY KEY, f INTEGER NOT NULL, g INTEGER NOT NULL, state BLOB NOT NULL
          );
          CREATE INDEX IF NOT EXISTS priority ON frontier(f,g,id);
          CREATE TABLE IF NOT EXISTS links(
            id INTEGER PRIMARY KEY, parent INTEGER, action BLOB
          );
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is None:
                db.execute("INSERT INTO best VALUES(?,0,1,?)",(token(root),blob(all_bits)))
                db.execute("INSERT INTO frontier VALUES(1,?,0,?)",(estimate(root),state_pack(root)))
                db.execute("INSERT INTO links VALUES(1,NULL,NULL)")
                db.execute("INSERT INTO meta VALUES(1,?,'running',NULL,NULL,?,0,1,2,0)",(identity,blob(0)))
            elif row[0]!=identity:
                raise ValueError("checkpoint belongs to a different search")
        while True:
            with db:
                db.execute("BEGIN IMMEDIATE")
                status,goal_id,D,gm,expanded,visited,next_id,reopened=db.execute(
                    "SELECT status,goal_id,best_depth,goal_mask,expanded,visited,next_id,reopened FROM meta WHERE id=1").fetchone()
                goal_mask=mask_of(gm)
                if status!="running":
                    break
                # Speculative physical computation only. The database still
                # selects exactly one current minimum (f,g,id) at a time.
                prefetched={}
                for step in range(batch_size):
                    row=db.execute("SELECT id,f,g,state FROM frontier ORDER BY f,g,id LIMIT 1").fetchone()
                    if row is None or (D is not None and row[1]>D):
                        if goal_id is None and ceiling is not None:
                            raise RuntimeError("verified witness lost during exact search")
                        status="solved" if goal_id is not None else "unsolvable"
                        break
                    node_id,f,g,state_blob=row
                    state=state_unpack(state_blob)
                    stored_g,stored_id,stored_mask=db.execute(
                        "SELECT g,node_id,mask FROM best WHERE token=?",(token(state),)).fetchone()
                    if (stored_g,stored_id)!=(g,node_id):
                        raise RuntimeError("frontier invariant violated")
                    current_mask=mask_of(stored_mask)
                    db.execute("DELETE FROM frontier WHERE id=?",(node_id,))
                    expanded+=1
                    if goal(state):
                        if D is None or g<D:
                            D,goal_id,goal_mask=g,node_id,current_mask
                        elif g==D:
                            goal_mask |= current_mask
                        continue
                    if D is not None and g>=D:
                        continue
                    if batch_successors is not None and not prefetched:
                        # Only speculate within the same (f,g) priority band.
                        # Current row was already removed, so include it explicitly.
                        count=min(prefetch,batch_size-step)
                        peers=db.execute(
                            "SELECT id,state FROM frontier WHERE f=? AND g=? ORDER BY id LIMIT ?",
                            (f,g,count-1)).fetchall()
                        if peers:
                            ids=[node_id]
                            states=[state]
                            for pid,pblob in peers:
                                candidate=state_unpack(pblob)
                                if not goal(candidate):
                                    ids.append(pid)
                                    states.append(candidate)
                            if len(states)>1:
                                groups=list(batch_successors(states))
                                if len(groups)!=len(states):
                                    raise RuntimeError("transition batch size mismatch")
                                prefetched.update(zip(ids,groups))
                    transitions=prefetched.pop(node_id,None)
                    if transitions is None:
                        transitions=successors(state)
                    for action,child,occurred in transitions:
                        ng=g+1
                        child_mask=current_mask
                        for event in occurred:
                            child_mask &= ~bits.get(event,0)
                        k=token(child)
                        old=db.execute("SELECT g,node_id,mask FROM best WHERE token=?",(k,)).fetchone()
                        if old is not None:
                            og,oid,om=old
                            if og<ng:
                                continue
                            if og==ng:
                                old_mask=mask_of(om)
                                child_mask |= old_mask
                                if child_mask==old_mask:
                                    continue
                        nf=ng+estimate(child)
                        bound=D if D is not None else ceiling
                        if bound is not None and nf>bound:
                            continue
                        if old is None:
                            visited+=1
                            db.execute("INSERT INTO best VALUES(?,?,?,?)",(k,ng,next_id,blob(child_mask)))
                        else:
                            prefetched.pop(oid,None)
                            removed=db.execute("DELETE FROM frontier WHERE id=?",(oid,)).rowcount
                            if not removed:
                                reopened+=1
                            db.execute("UPDATE best SET g=?,node_id=?,mask=? WHERE token=?",(ng,next_id,blob(child_mask),k))
                        # A fresh actual representative has its own legal parent
                        # chain. The mask may represent other equivalent paths.
                        db.execute("INSERT INTO frontier VALUES(?,?,?,?)",(next_id,nf,ng,state_pack(child)))
                        db.execute("INSERT INTO links VALUES(?,?,?)",(next_id,node_id,encode(action)))
                        next_id+=1
                db.execute("UPDATE meta SET status=?,goal_id=?,best_depth=?,goal_mask=?,expanded=?,visited=?,next_id=?,reopened=? WHERE id=1",
                           (status,goal_id,D,blob(goal_mask),expanded,visited,next_id,reopened))
            if progress:
                progress(dict(status=status,expanded=expanded,visited=visited,reopened=reopened))
            if status!="running":
                break
        witness=[]
        while goal_id is not None:
            goal_id,action=db.execute("SELECT parent,action FROM links WHERE id=?",(goal_id,)).fetchone()
            if action is not None:
                witness.append(json.loads(action))
        witness.reverse()
        return dict(status=status,path=witness,expanded=expanded,visited=visited,reopened=reopened,
                    avoidable_events=[e for e in events if goal_mask & bits[e]])
    finally:
        db.close()
