"""Large-topology simulator: random geometric graph, real Node crypto/relay logic, bounded route discovery."""
import random
from meshsim import Node
from routing import discover


def build(n, radius, relay_frac, seed):
    rnd = random.Random(seed)
    nodes = [Node(f"n{i}", relay=rnd.random() < relay_frac) for i in range(n)]
    pos = [(rnd.random(), rnd.random()) for _ in range(n)]
    g = {i: set() for i in range(n)}
    for i in range(n):
        for j in range(i + 1, n):
            if (pos[i][0] - pos[j][0]) ** 2 + (pos[i][1] - pos[j][1]) ** 2 <= radius ** 2: g[i].add(j); g[j].add(i)
    return nodes, g, rnd


def run(n=50, radius=0.25, relay_frac=1.0, msgs=60, seed=1, max_hops=8, now=1_000_000.0):
    nodes, g, rnd = build(n, radius, relay_frac, seed)
    relays = {i for i, nd in enumerate(nodes) if nd.relay}
    stats = dict(sent=0, routable=0, delivered=0, hops=[], dup_seen=0, plaintext_at_relay=0)
    for k in range(msgs):
        s, d = rnd.sample(range(n), 2)
        stats["sent"] += 1
        path = discover(g, relays, s, d, max_hops)
        if not path: continue
        stats["routable"] += 1
        text = f"msg-{k}-secret"
        raw = nodes[s].seal(nodes[d].pub, text, hops=max_hops, now=now)
        for a, b in zip(path, path[1:]):
            before = len(nodes[b].seen)
            kind, out = nodes[b].receive(raw, nodes[s].pub, now=now)  # dest needs ORIGINAL sender key (real design: sender id inside the encrypted payload)
            if kind == "drop": break
            if kind == "deliver":
                stats["delivered"] += 1; stats["hops"].append(len(path) - 1); break
            if text.encode() in raw or text.encode() in out: stats["plaintext_at_relay"] += 1
            raw = out
        for r in path[1:-1]:
            if text in nodes[r].inbox: stats["plaintext_at_relay"] += 1
    return stats
