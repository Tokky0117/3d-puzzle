"""Exact unit-cost BFS on SQLite. Python 3.11+, no fixed state/time limit.

The caller owns state identity, legal transitions and rule-version signature.
Only full frontier exhaustion proves no solution. The depth bound is optional
and is intended for restricted shortest-path certificates, not a resource cap.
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

def solve(path, root, *, signature, key, goal, successors, max_depth=None,
          batch_size=128, progress=None):
    """Resume or start exact BFS. successors(state) yields (action, state).
    Return status/path/visited/expanded. Ctrl+C rolls back only the current
    batch; committed queue and parent links remain in the database.
    """
    if max_depth is not None and (type(max_depth) is not int or max_depth < 0):
        raise ValueError("invalid depth bound")
    if type(batch_size) is not int or batch_size < 1:
        raise ValueError("invalid transaction batch size")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    identity = encode({"format": 1, "signature": signature,
                       "root": root, "max_depth": max_depth})
    db = sqlite3.connect(path, timeout=30)
    try:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA cache_size=-32768")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS meta (
            id INTEGER PRIMARY KEY CHECK(id=1), identity BLOB NOT NULL,
            cursor INTEGER NOT NULL, status TEXT NOT NULL, goal_id INTEGER
          );
          CREATE TABLE IF NOT EXISTS nodes (
            id INTEGER PRIMARY KEY, state_key BLOB NOT NULL UNIQUE,
            state BLOB, parent INTEGER, action BLOB, depth INTEGER NOT NULL
          );
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is None:
                db.execute("INSERT INTO nodes VALUES(1,?,?,NULL,NULL,0)",
                           (key(root), pack(root)))
                db.execute("INSERT INTO meta VALUES(1,?,1,'running',NULL)", (identity,))
            elif row[0] != identity:
                raise ValueError("checkpoint belongs to a different search")
        while True:
            with db:
                db.execute("BEGIN IMMEDIATE")
                cursor, status, goal_id = db.execute(
                    "SELECT cursor,status,goal_id FROM meta WHERE id=1").fetchone()
                if status != "running":
                    break
                for _ in range(batch_size):
                    row = db.execute(
                        "SELECT id,state,depth FROM nodes WHERE id>=? ORDER BY id LIMIT 1",
                        (cursor,)).fetchone()
                    if row is None:
                        status = "unsolvable" if max_depth is None else "no-solution-within-depth"
                        break
                    node_id, blob, depth = row
                    state = unpack(blob)
                    if goal(state):
                        status, goal_id = "solved", node_id
                        cursor = node_id
                        break
                    if max_depth is None or depth < max_depth:
                        for action, child in successors(state):
                            db.execute(
                                "INSERT OR IGNORE INTO nodes(state_key,state,parent,action,depth)"
                                " VALUES(?,?,?,?,?)",
                                (key(child), pack(child), node_id, pack(action), depth+1))
                    db.execute("UPDATE nodes SET state=NULL WHERE id=?", (node_id,))
                    cursor = node_id + 1
                db.execute("UPDATE meta SET cursor=?,status=?,goal_id=? WHERE id=1",
                           (cursor, status, goal_id))
            if progress:
                progress({"status": status, "expanded": cursor-1,
                          "visited": db.execute("SELECT max(id) FROM nodes").fetchone()[0]})
            if status != "running":
                break
        result = []
        while goal_id is not None:
            goal_id, action = db.execute("SELECT parent,action FROM nodes WHERE id=?",
                                        (goal_id,)).fetchone()
            if action is not None:
                result.append(unpack(action))
        result.reverse()
        return {"status": status, "path": result, "expanded": cursor-1,
                "visited": db.execute("SELECT max(id) FROM nodes").fetchone()[0]}
    finally:
        db.close()
