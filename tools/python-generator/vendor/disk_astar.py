"""Exact disk-backed A* for unit-cost edges (Python 3.11+).

The caller must supply a goal-preserving transition-equivalent key and an
admissible nonnegative integer heuristic (zero at goals). Reopening is
supported, so consistency is not required. Equal-key representatives keep
their own immutable parent links, even when a better path is found later.
"""
import json
import sqlite3
import zlib
from pathlib import Path
from .disk_bfs import encode,pack,unpack

def solve(path,root,*,signature,key,goal,successors,heuristic,max_depth=None,
          batch_size=128,progress=None,record_path=True,
          state_pack=pack,state_unpack=unpack,codec_id='json-zlib-v1'):
    if max_depth is not None and (type(max_depth) is not int or max_depth<0):
        raise ValueError("invalid depth bound")
    if type(batch_size) is not int or batch_size<1: raise ValueError("invalid batch size")
    if type(record_path) is not bool: raise ValueError("record_path must be boolean")
    def estimate(s):
        h=heuristic(s)
        if type(h) is not int or h<0 or (goal(s) and h!=0):
            raise ValueError("invalid heuristic value")
        return h
    def token(s): return zlib.compress(key(s),1)
    path=Path(path); path.parent.mkdir(parents=True,exist_ok=True)
    identity=encode(dict(format="astar-1",signature=signature,root=root,
                         max_depth=max_depth,record_path=record_path,
                         zlib=zlib.ZLIB_RUNTIME_VERSION,state_codec=codec_id))
    db=sqlite3.connect(path,timeout=30)
    try:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA cache_size=-32768")
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
            row=db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is not None and row[0]!=identity:
                raise ValueError("checkpoint belongs to a different search or format")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS meta(
            id INTEGER PRIMARY KEY CHECK(id=1), identity BLOB NOT NULL,
            status TEXT NOT NULL, goal_id INTEGER, expanded INTEGER NOT NULL,
            visited INTEGER NOT NULL, next_id INTEGER NOT NULL
          );
          CREATE TABLE IF NOT EXISTS best(
            token BLOB PRIMARY KEY, g INTEGER NOT NULL, node_id INTEGER NOT NULL
          ) WITHOUT ROWID;
          CREATE TABLE IF NOT EXISTS frontier(
            id INTEGER PRIMARY KEY, f INTEGER NOT NULL, g INTEGER NOT NULL, state BLOB NOT NULL
          );
          CREATE INDEX IF NOT EXISTS priority ON frontier(f,g DESC,id);
          CREATE TABLE IF NOT EXISTS links(
            id INTEGER PRIMARY KEY, parent INTEGER, action BLOB
          );
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT identity FROM meta WHERE id=1").fetchone()
            if row is None:
                db.execute("INSERT INTO best VALUES(?,0,1)",(token(root),))
                db.execute("INSERT INTO frontier VALUES(1,?,0,?)",(estimate(root),state_pack(root)))
                if record_path: db.execute("INSERT INTO links VALUES(1,NULL,NULL)")
                db.execute("INSERT INTO meta VALUES(1,?,'running',NULL,0,1,2)",(identity,))
            elif row[0]!=identity: raise ValueError("checkpoint belongs to a different search")
        while True:
            with db:
                db.execute("BEGIN IMMEDIATE")
                status,goal_id,expanded,visited,next_id=db.execute(
                    "SELECT status,goal_id,expanded,visited,next_id FROM meta WHERE id=1").fetchone()
                if status!="running": break
                for _ in range(batch_size):
                    row=db.execute("SELECT id,f,g,state FROM frontier ORDER BY f,g DESC,id LIMIT 1").fetchone()
                    if row is None or (max_depth is not None and row[1]>max_depth):
                        status="unsolvable" if max_depth is None else "no-solution-within-depth"
                        break
                    node_id,f,g,blob=row
                    state=state_unpack(blob)
                    if goal(state):
                        status,goal_id="solved",node_id
                        break
                    db.execute("DELETE FROM frontier WHERE id=?",(node_id,))
                    if max_depth is None or g<max_depth:
                        for action,child in successors(state):
                            ng=g+1; k=token(child)
                            old=db.execute("SELECT g,node_id FROM best WHERE token=?",(k,)).fetchone()
                            if old is not None and old[0]<=ng: continue
                            nf=ng+estimate(child)
                            if max_depth is not None and nf>max_depth: continue
                            if old is not None:
                                db.execute("DELETE FROM frontier WHERE id=?",(old[1],))
                                db.execute("UPDATE best SET g=?,node_id=? WHERE token=?",(ng,next_id,k))
                            else:
                                db.execute("INSERT INTO best VALUES(?,?,?)",(k,ng,next_id))
                                visited+=1
                            db.execute("INSERT INTO frontier VALUES(?,?,?,?)",(next_id,nf,ng,state_pack(child)))
                            if record_path:
                                db.execute("INSERT INTO links VALUES(?,?,?)",(next_id,node_id,encode(action)))
                            next_id+=1
                    expanded+=1
                db.execute("UPDATE meta SET status=?,goal_id=?,expanded=?,visited=?,next_id=? WHERE id=1",
                           (status,goal_id,expanded,visited,next_id))
            if progress: progress(dict(status=status,expanded=expanded,visited=visited))
            if status!="running": break
        result=[]
        while record_path and goal_id is not None:
            goal_id,action=db.execute("SELECT parent,action FROM links WHERE id=?",(goal_id,)).fetchone()
            if action is not None: result.append(json.loads(action))
        result.reverse()
        return dict(status=status,path=result,expanded=expanded,visited=visited)
    finally:
        db.close()
