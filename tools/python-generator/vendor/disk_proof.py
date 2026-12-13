"""Disk-backed unit-cost shortest-path/event necessity proof.

Equal keys must preserve goal, legal successor equivalence and edge event
labels. Successors yields (action, state, iterable of occurred events).
For each state keep the union of events individually avoidable on shortest
prefixes. FIFO guarantees all equal-depth parents are processed before the
state is expanded. Longer prefixes cannot belong to a shortest goal path.
No masks of event combinations are needed for individual necessity.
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


def solve(path, root, *, signature, key, goal, successors, required_events,
          batch_size=128, progress=None, state_pack=pack, state_unpack=unpack,
          codec_id="json-zlib-v1", batch_successors=None):
    """Find a shortest witness and all individually avoidable required events.

    Only a completed search certifies necessity. Each committed transaction
    is a resumable checkpoint. Progress exceptions pause rather than conclude.
    """
    events = tuple(required_events)
    if len(set(events)) != len(events) or any(not isinstance(e, str) for e in events):
        raise ValueError("required events must be distinct strings")
    if type(batch_size) is not int or batch_size < 1:
        raise ValueError("invalid batch size")
    bits = {e: 1 << i for i, e in enumerate(events)}
    width = max(1, (len(events) + 7) // 8)
    all_bits = (1 << len(events)) - 1
    def to_blob(mask):
        return mask.to_bytes(width, "little")
    def from_blob(blob):
        return int.from_bytes(blob, "little")
    identity = encode(dict(format="shared-proof-2", signature=signature, root=root,
                           events=events, codec=codec_id, zlib=zlib.ZLIB_RUNTIME_VERSION))
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    try:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA cache_size=-32768")
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
            row = db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is not None and row[0] != identity:
                raise ValueError("checkpoint belongs to a different search")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS meta (
            id INTEGER PRIMARY KEY CHECK(id=1), identity BLOB NOT NULL,
            cursor INTEGER NOT NULL, status TEXT NOT NULL, visited INTEGER NOT NULL,
            goal_id INTEGER, best_depth INTEGER, goal_mask BLOB NOT NULL
          );
          CREATE TABLE IF NOT EXISTS nodes (
            id INTEGER PRIMARY KEY, state_key BLOB NOT NULL UNIQUE,
            state BLOB, parent INTEGER, action BLOB, depth INTEGER NOT NULL,
            mask BLOB NOT NULL
          );
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is None:
                db.execute("INSERT INTO nodes VALUES(1,?,?,NULL,NULL,0,?)",
                           (zlib.compress(key(root), 1), state_pack(root), to_blob(all_bits)))
                clear = goal(root)
                db.execute("INSERT INTO meta VALUES(1,?,1,?,1,?,?,?)",
                           (identity, "solved" if clear else "running",
                            1 if clear else None, 0 if clear else None,
                            to_blob(all_bits if clear else 0)))
            elif row[0] != identity:
                raise ValueError("checkpoint belongs to a different search")
        while True:
            with db:
                db.execute("BEGIN IMMEDIATE")
                cursor, status, visited, goal_id, best_depth, blob = db.execute(
                    "SELECT cursor,status,visited,goal_id,best_depth,goal_mask FROM meta WHERE id=1").fetchone()
                goal_mask = from_blob(blob)
                if status != "running":
                    break
                rows = db.execute("SELECT id,state,depth,mask FROM nodes WHERE id>=? ORDER BY id LIMIT ?",
                                  (cursor,batch_size)).fetchall()
                if not rows or (best_depth is not None and rows[0][2] >= best_depth):
                    status = "solved" if goal_id is not None else "unsolvable"
                    rows = []
                else:
                    # Equal-depth nodes have finalized shortest-prefix masks.
                    # Never compute a deeper batch before all its parents commit.
                    depth = rows[0][2]
                    rows = [row for row in rows if row[2] == depth]
                states = [state_unpack(row[1]) for row in rows]
                groups = (batch_successors(states) if batch_successors is not None and rows
                          else (successors(state) for state in states))
                for (node_id, _, depth, mask_blob), transitions in zip(rows,groups,strict=True):
                    mask = from_blob(mask_blob)
                    for action, child, occurred in transitions:
                        child_mask = mask
                        for event in occurred:
                            child_mask &= ~bits.get(event, 0)
                        token = zlib.compress(key(child), 1)
                        old = db.execute("SELECT id,depth,mask FROM nodes WHERE state_key=?", (token,)).fetchone()
                        if old is None:
                            visited += 1
                            child_id = visited
                            db.execute("INSERT INTO nodes VALUES(?,?,?,?,?,?,?)",
                                       (child_id, token, state_pack(child), node_id,
                                        encode(action), depth+1, to_blob(child_mask)))
                        else:
                            child_id, old_depth, old_mask = old
                            if old_depth != depth+1:
                                continue
                            merged = from_blob(old_mask) | child_mask
                            if merged != from_blob(old_mask):
                                db.execute("UPDATE nodes SET mask=? WHERE id=?", (to_blob(merged), child_id))
                        if goal(child):
                            if best_depth is None:
                                best_depth, goal_id = depth+1, child_id
                            if depth+1 == best_depth:
                                goal_mask |= child_mask
                    db.execute("UPDATE nodes SET state=NULL WHERE id=?", (node_id,))
                    cursor = node_id+1
                db.execute("UPDATE meta SET cursor=?,status=?,visited=?,goal_id=?,best_depth=?,goal_mask=? WHERE id=1",
                           (cursor, status, visited, goal_id, best_depth, to_blob(goal_mask)))
            if progress:
                progress(dict(status=status, expanded=cursor-1, visited=visited))
            if status != "running":
                break
        witness = []
        while goal_id is not None:
            goal_id, action = db.execute("SELECT parent,action FROM nodes WHERE id=?", (goal_id,)).fetchone()
            if action is not None:
                witness.append(json.loads(action))
        witness.reverse()
        return dict(status=status, path=witness, expanded=cursor-1, visited=visited,
                    avoidable_events=[e for e in events if goal_mask & bits[e]])
    finally:
        db.close()
