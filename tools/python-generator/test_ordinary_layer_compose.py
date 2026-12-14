"""Independent ordinary layer composition replay and completed BFS checks."""
import json
from pathlib import Path
from natural_rules import initial, actions, apply, key
from vendor.reasoning_cegis import breadth_first

def successors(s, m):
    for a in actions(s):
        child, _ = apply(s, a)
        if not child["failed"]:
            yield a, child, m

base = Path(__file__).resolve().parents[1] / "pc-solver/joint-trials"
count = matched = 0
for filename in ("ordinary-layer-compose-smoke-v1.json", "ordinary-layer-three-smoke-v1.json", "ordinary-layer-tradeoff-v1.json"):
    data = json.loads((base / filename).read_text(encoding="utf-8"))
    for row in data.get("rows", data.get("selected", [])):
        root = initial(row["stage"])
        best = row["split"]["best"]
        if best:
            s = root
            for a in best["path"]:
                assert a in list(actions(s)), a
                s, _ = apply(s, a)
            assert s["clear"] and not s["failed"]
            assert len(best["path"]) == best["shortest"]
            count += 1
        full = row["full"]
        if full["status"] == "solved":
            proof = breadth_first(root, key, lambda x: x["clear"], successors, max_depth=best["shortest"], max_states=60000)
            assert proof["status"] == "solved" and proof["depth"] == best["shortest"], proof
            matched += 1
        elif full["status"] == "no-solution-within-depth":
            proof = breadth_first(root, key, lambda x: x["clear"], successors, max_depth=data["settings"]["maxMoves"], max_states=60000)
            assert proof["status"] == "no-solution-within-depth", proof
            matched += 1
assert count == 12 and matched == 8
print(f"Independent ordinary layer replay: {count}; completed BFS comparisons: {matched}")
