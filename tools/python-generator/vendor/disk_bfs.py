"""Exact unit-cost BFS, compact SQLite checkpoint format 2. Python 3.11+.

Keys are losslessly compressed, never replaced by a probabilistic hash.
Only frontier exhaustion proves no solution; max_depth is an optional proof bound.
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
          batch_size=128, progress=None, record_path=True, recent_limit=32768,
          state_pack=pack, state_unpack=unpack, codec_id='json-zlib-v1'):
    """Exact FIFO BFS. For reachability-only proofs set record_path=False.
    The bounded exact-key cache is an optimization, not a search limit.
    Interruptions roll back the current transaction; committed data can resume.
    Format 1 checkpoints are deliberately rejected rather than reinterpreted.
    """
    if max_depth is not None and (type(max_depth) is not int or max_depth < 0):
        raise ValueError("invalid depth bound")
    if type(batch_size) is not int or batch_size < 1:
        raise ValueError("invalid transaction batch size")
    if type(recent_limit) is not int or recent_limit < 0:
        raise ValueError("invalid cache size")
    if type(record_path) is not bool:
        raise ValueError("record_path must be boolean")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    identity = encode({"format": 2, "signature": signature,
                       "root": root, "max_depth": max_depth, "record_path": record_path,
                       "zlib": zlib.ZLIB_RUNTIME_VERSION, "state_codec": codec_id})
    db = sqlite3.connect(path, timeout=30)
    recent = set()
    try:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA cache_size=-32768")
        # Refuse older layouts before creating any new tables.
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
            row = db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is not None and row[0] != identity:
                raise ValueError("checkpoint belongs to a different search or format")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS meta (
            id INTEGER PRIMARY KEY CHECK(id=1), identity BLOB NOT NULL,
            cursor INTEGER NOT NULL, status TEXT NOT NULL, goal_id INTEGER,
            visited INTEGER NOT NULL
          );
          CREATE TABLE IF NOT EXISTS seen (
            state_key BLOB PRIMARY KEY
          ) WITHOUT ROWID;
          CREATE TABLE IF NOT EXISTS nodes (
            id INTEGER PRIMARY KEY, state BLOB, parent INTEGER,
            action BLOB, depth INTEGER NOT NULL
          );
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is None:
                db.execute("INSERT INTO seen VALUES(?)", (zlib.compress(key(root),1),))
                db.execute("INSERT INTO nodes VALUES(1,?,NULL,NULL,0)", (state_pack(root),))
                db.execute("INSERT INTO meta VALUES(1,?,1,'running',NULL,1)", (identity,))
            elif row[0] != identity:
                raise ValueError("checkpoint belongs to a different search")
        while True:
            with db:
                db.execute("BEGIN IMMEDIATE")
                cursor, status, goal_id, visited = db.execute(
                    "SELECT cursor,status,goal_id,visited FROM meta WHERE id=1").fetchone()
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
                    state = state_unpack(blob)
                    if goal(state):
                        status, goal_id = "solved", node_id
                        cursor = node_id
                        break
                    if max_depth is None or depth < max_depth:
                        for action, child in successors(state):
                            token = zlib.compress(key(child),1)
                            if token in recent:
                                continue
                            inserted = db.execute("INSERT OR IGNORE INTO seen VALUES(?)", (token,)).rowcount
                            if recent_limit:
                                if len(recent) >= recent_limit:
                                    recent.clear()
                                recent.add(token)
                            if not inserted:
                                continue
                            visited += 1
                            db.execute("INSERT INTO nodes VALUES(?,?,?,?,?)",
                                       (visited, state_pack(child), node_id if record_path else None,
                                        encode(action) if record_path else None, depth+1))
                    if record_path:
                        db.execute("UPDATE nodes SET state=NULL WHERE id=?", (node_id,))
                    else:
                        db.execute("DELETE FROM nodes WHERE id=?", (node_id,))
                    cursor = node_id + 1
                db.execute("UPDATE meta SET cursor=?,status=?,goal_id=?,visited=? WHERE id=1",
                           (cursor, status, goal_id, visited))
            if progress:
                progress({"status": status, "expanded": cursor-1, "visited": visited})
            if status != "running":
                break
        result = []
        while record_path and goal_id is not None:
            goal_id, action = db.execute("SELECT parent,action FROM nodes WHERE id=?",
                                        (goal_id,)).fetchone()
            if action is not None:
                result.append(json.loads(action))
        result.reverse()
        return {"status": status, "path": result, "expanded": cursor-1, "visited": visited}
    finally:
        db.close()
