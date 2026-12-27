"""Bounded route discovery, route cache, peer reliability (no uncontrolled flooding)."""
from collections import deque


def discover(graph, relays, src, dst, max_hops=6):
    """Bounded BFS: only relay-enabled nodes may be intermediate hops; returns shortest path or None.
    graph: {node: set(neighbors)}; relays: set of nodes that agreed to forward."""
    q, seen = deque([[src]]), {src}
    while q:
        path = q.popleft()
        if len(path) - 1 >= max_hops: continue  # extending would exceed bound
        for n in graph.get(path[-1], ()):
            if n in seen: continue
            if n == dst: return path + [n]
            if n in relays:
                seen.add(n); q.append(path + [n])
    return None


class RouteTable:
    def __init__(self, ttl=300):
        self.ttl, self.routes, self.rel = ttl, {}, {}

    def add(self, dest, next_hop, hops, now):
        self.routes.setdefault(dest, []).append(dict(nh=next_hop, hops=hops, at=now))

    def reliability(self, peer): return self.rel.get(peer, 0.5)

    def report(self, peer, ok, a=0.3):  # EWMA of delivery success
        self.rel[peer] = (1 - a) * self.reliability(peer) + a * (1.0 if ok else 0.0)

    def best(self, dest, now):
        live = [r for r in self.routes.get(dest, []) if now - r["at"] < self.ttl]
        self.routes[dest] = live
        if not live: return None
        return min(live, key=lambda r: (r["hops"], -self.reliability(r["nh"])))["nh"]
