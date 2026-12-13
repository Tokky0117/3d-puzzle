"""Deterministic simultaneous move arbitration, port of move-resolution.mjs.
Geometry and the capture permission are supplied by the caller.
"""
def resolve_moves(proposals):
    claims, candidates = {}, {}
    for p in proposals:
        claims.setdefault(p["target"], []).append(p)
    rank = lambda p: (p["distance"], -p["alignment"])
    for group in claims.values():
        group.sort(key=rank)
        if len(group) == 1 or rank(group[0]) != rank(group[1]):
            candidates[group[0]["id"]] = group[0]
    memo, visiting, ring, stack = {}, set(), set(), []
    def can_move(actor):
        if actor in memo:
            return memo[actor]
        if actor in visiting:
            ring.update(stack[stack.index(actor):])
            return False
        p = candidates.get(actor)
        if p is None:
            return False
        visiting.add(actor)
        stack.append(actor)
        other = p["occupant"]
        ok = other is None or (other in candidates and can_move(other)) or p["canCapture"]
        stack.pop()
        visiting.remove(actor)
        memo[actor] = ok and actor not in ring
        return memo[actor]
    return [actor for actor in candidates if can_move(actor)]
