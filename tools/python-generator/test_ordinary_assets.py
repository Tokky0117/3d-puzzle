"""Independent shortest proof and replay for ordinary open-exit assets."""
import json
from pathlib import Path
from natural_rules import initial, actions, apply, key
from vendor.reasoning_cegis import breadth_first

def successors(s, m):
    for a in actions(s):
        child, _ = apply(s, a)
        if not child["failed"]:
            yield a, child, m

sample = json.loads((Path(__file__).resolve().parents[1] / "pc-solver/joint-trials/ordinary-assets-smoke-v1.json").read_text(encoding="utf-8"))
count = 0
for layout in sample["rows"]:
    for row in layout["assets"]:
        stage = row["stage"]
        assert len(stage["layers"]) == 1
        layer = stage["layers"][0]
        assert not any(layer["holes"][0] in b["cells"] for b in layer["blocks"])
        root = initial(stage)
        s = root
        for a in row["proof"]["path"]:
            assert a in list(actions(s)), row["id"]
            s, _ = apply(s, a)
        assert s["clear"] and not s["failed"], row["id"]
        assert s["ball"]["p"] == row["replay"]["exitWorld"], row["id"]
        proof = breadth_first(root, key, lambda x: x["clear"], successors, max_depth=row["shortest"], max_states=60000)
        assert proof["status"] == "solved" and proof["depth"] == row["shortest"], (row["id"], proof)
        count += 1
assert count == 18
print(f"Independent Python ordinary asset proof: {count} stages")
