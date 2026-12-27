"""Time-stepped delay-tolerant (store-carry-forward) simulator: mobility, link loss, buffer limits, bounded copies (binary spray-and-wait).
Packet-level only (no crypto). Models: random-walk mobility in a unit square, contact when within radius, per-contact transfer cap."""
import random


def run(n=30, radius=0.12, speed=0.04, ticks=300, msgs=40, ttl=250, loss=0.0, copies=4, relay_frac=1.0,
        buf_cap=20, per_contact=5, seed=1):
    rnd = random.Random(seed)
    pos = [[rnd.random(), rnd.random()] for _ in range(n)]
    relay = [rnd.random() < relay_frac for _ in range(n)]
    buf = [dict() for _ in range(n)]                      # pid -> [dst, expiry, copies_held]
    plan = []                                              # (tick, pid, src, dst)
    for pid in range(msgs):
        s, d = rnd.sample(range(n), 2); plan.append((rnd.randrange(0, ticks // 2), pid, s, d))
    born, delivered, tx, max_occ, max_copies = {}, {}, 0, 0, 0
    r2 = radius * radius
    for t in range(ticks):
        for tk, pid, s, d in plan:
            if tk == t: buf[s][pid] = [d, t + ttl, copies]; born[pid] = (t, t + ttl)
        for p in pos:
            for k in (0, 1): p[k] = min(1.0, max(0.0, p[k] + rnd.gauss(0, speed)))
        for i in range(n):
            for pid in [q for q, v in buf[i].items() if v[1] <= t]: del buf[i][pid]          # expiry
        for i in range(n):
            for j in range(i + 1, n):
                if (pos[i][0] - pos[j][0]) ** 2 + (pos[i][1] - pos[j][1]) ** 2 > r2: continue
                for a, b in ((i, j), (j, i)):
                    sent = 0
                    for pid, (d, exp, c) in list(buf[a].items()):
                        if sent >= per_contact: break
                        if b == d:
                            sent += 1; tx += 1
                            if rnd.random() >= loss and pid not in delivered:
                                delivered[pid] = t; del buf[a][pid]
                        elif relay[b] and c > 1 and pid not in buf[b] and pid not in delivered and len(buf[b]) < buf_cap:
                            sent += 1; tx += 1
                            if rnd.random() >= loss:
                                give = c // 2; buf[a][pid][2] = c - give; buf[b][pid] = [d, exp, give]
        max_occ = max(max_occ, max(len(x) for x in buf))
        live = {}
        for x in buf:
            for pid, v in x.items(): live[pid] = live.get(pid, 0) + v[2]
        if live: max_copies = max(max_copies, max(live.values()))
    lat = [delivered[p] - born[p][0] for p in delivered]
    late = sum(1 for p, t in delivered.items() if t > born[p][1])
    return dict(sent=len(born), delivered=len(delivered), ratio=len(delivered) / max(1, len(born)), avg_latency=sum(lat) / max(1, len(lat)),
                tx=tx, overhead=tx / max(1, len(delivered)), max_occ=max_occ, max_copies=max_copies, late=late)
