"""Puts it together: real walking routes + our safety score, with a fallback to the demo graph."""
from concurrent.futures import ThreadPoolExecutor
from database import get_nodes
from geo import bbox, haversine_m
import providers
from routing import build_route
from scoring import Context, Sources, level, score_route


def _public(route, label, rid):
    return {"id": rid, "label": label, "distance": round(route["distance"]),
            "minutes": max(1, round(route["duration"] / 60)), "score": route["score"],
            "avg_risk": route["avg_risk"], "level": route["level"], "coords": route["coords"],
            "segments": route["segments"], "steps": route["steps"], "risk_points": route["risk_points"],
            "highlights": route["highlights"], "confidence": route["confidence"], "signals": route["signals"]}


def navigate(db, a, b, night):
    box = bbox([a, b], 0.005)
    with ThreadPoolExecutor(2) as ex:
        f_routes = ex.submit(providers.candidate_routes, a, b)
        f_ctx = ex.submit(providers.overpass_context, box)
        candidates = f_routes.result()  # ProviderError propagates to the caller
        ctx = Context(f_ctx.result())
    src = Sources(db)
    scored = [{**c, **score_route(c["coords"], src, ctx, night)} for c in candidates]
    fastest = min(scored, key=lambda r: (r["duration"], r["distance"]))
    safest = min(scored, key=lambda r: r["weighted_cost"])
    if safest is not fastest and safest["weighted_cost"] > fastest["weighted_cost"] * 0.97:
        safest = fastest  # a detour that is not clearly safer is not worth taking
    out, seen = [], set()
    for i, r in enumerate(scored):
        r["_id"] = f"r{i}"
    order = [safest, fastest] + [r for r in scored if r is not safest and r is not fastest]
    for r in order:
        if r["_id"] in seen:
            continue
        seen.add(r["_id"])
        label = "both" if r is fastest and r is safest else "safest" if r is safest else "fastest" if r is fastest else "alternative"
        out.append(_public(r, label, r["_id"]))
    return {"source": "osrm", "night": night, "routes": out, "diverges": safest is not fastest,
            "safest_id": safest["_id"], "fastest_id": fastest["_id"],
            "data": {"lighting": ctx.ok, "reports": len(src.reports)}}


def graph_fallback(db, a, b, night):
    """Used when the routing service cannot be reached: only possible between seeded demo places."""
    nodes = get_nodes(db)

    def nearest(p):
        code, v = min(nodes.items(), key=lambda kv: haversine_m(p, (kv[1][1], kv[1][2])))
        return code, haversine_m(p, (v[1], v[2]))

    (ka, da), (kb, dbb) = nearest(a), nearest(b)
    if da > 400 or dbb > 400 or ka == kb:
        return None
    res = build_route(db, ka, kb, night)
    if not res:
        return None
    routes = {}
    for mode in ("fastest", "safest"):
        r = res[mode]
        segments = [{"level": s["level"], "risk": s["risk"], "coords": [r["coords"][i], r["coords"][i + 1]]}
                    for i, s in enumerate(r["steps"])]
        steps = [{"text": s["text"], "type": "turn", "modifier": "straight", "name": "", "distance": s["meters"],
                  "duration": s["minutes"] * 60, "location": r["coords"][i]} for i, s in enumerate(r["steps"])]
        steps += [{"text": "You have arrived", "type": "arrive", "modifier": "", "name": "", "distance": 0,
                   "duration": 0, "location": r["coords"][-1]}]
        routes[mode] = {"coords": r["coords"], "distance": r["meters"], "duration": r["minutes"] * 60,
                        "score": round(100 * (1 - r["avg_risk"])), "avg_risk": r["avg_risk"],
                        "level": level(r["avg_risk"]), "segments": segments, "steps": steps,
                        "risk_points": [{"meters": s["meters"], "location": r["coords"][i], "reason": s["note"]}
                                        for i, s in enumerate(r["steps"]) if s["level"] == "risk"],
                        "highlights": sorted({s["note"] for s in r["steps"]})[:3], "confidence": "medium",
                        "signals": {}}
    same = not res["diverges"]
    out = [_public(routes["safest"], "both" if same else "safest", "g0")]
    if not same:
        out.append(_public(routes["fastest"], "fastest", "g1"))
    return {"source": "demo-graph", "night": night, "routes": out, "diverges": not same,
            "safest_id": "g0", "fastest_id": "g0" if same else "g1", "data": {"lighting": False, "reports": 0},
            "notice": "Live routing is unreachable, so this is the offline demo network around campus."}
