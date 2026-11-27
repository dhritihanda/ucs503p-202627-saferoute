"""Safety score for ANY walking route (not only the seeded demo roads).

The route is sampled every ~25 m and every sample gets a risk between 0 and 1 from:
  * community reports nearby (heavier for incidents, fading with age),
  * the seeded demo risk zones,
  * street lighting and open shops/services from OpenStreetMap (when available),
  * time of day (everything is riskier at night, unlit stretches much more so).
This is a transparent heuristic, not a research model: the constants below are easy to explain and tune.
"""
import math, time
from geo import bbox, densify, haversine_m, segment_distance_m
from database import get_nodes

BASE = 0.27
SAFE_BELOW, RISK_FROM = 0.28, 0.55
CATEGORY_WEIGHT = {"past incident": 0.85, "isolated area": 0.55, "poor lighting": 0.45,
                   "stray animals": 0.30, "construction": 0.25}


def level(risk):
    return "safe" if risk < SAFE_BELOW else "mixed" if risk < RISK_FROM else "risk"


def report_weight(categories):
    names = [c.strip().lower() for c in (categories or "").split(",") if c.strip()]
    return max([CATEGORY_WEIGHT.get(n, 0.4) for n in names] or [0.4])


class Sources:
    """Everything stored in our own database that influences safety."""

    def __init__(self, db, now=None):
        now = now or time.time()
        self.reports = []
        for r in db.execute("SELECT lat,lng,categories,created FROM reports"):
            age_days = max(0.0, (now - (r["created"] or now)) / 86400)
            self.reports.append((r["lat"], r["lng"], report_weight(r["categories"]) * (0.5 ** (age_days / 45)),
                                 r["categories"] or "unsafe"))
        nodes, self.zones = get_nodes(db), []
        for e in db.execute("SELECT * FROM edges"):
            a, b = nodes[e["u"]], nodes[e["v"]]
            pts, _ = densify([(a[1], a[2]), (b[1], b[2])], 30)
            self.zones += [(p[0], p[1], e["risk"], e["name"], e["note"]) for p in pts]


class Context:
    """Lighting ways and places from OpenStreetMap, with cheap spatial look-ups."""

    def __init__(self, data):
        self.ok = bool(data and data.get("ok"))
        self.lit = []
        for w in (data or {}).get("lit", []):
            la = [p[0] for p in w["coords"]]
            ln = [p[1] for p in w["coords"]]
            self.lit.append((min(la) - 0.0003, max(la) + 0.0003, min(ln) - 0.0003, max(ln) + 0.0003, w))
        self.pois = (data or {}).get("pois", [])

    def lit_at(self, p):
        found = None
        for a, b, c, d, w in self.lit:
            if a <= p[0] <= b and c <= p[1] <= d:
                coords = w["coords"]
                if any(segment_distance_m(p, coords[i], coords[i + 1]) < 25 for i in range(len(coords) - 1)):
                    if not w["lit"]:
                        return False
                    found = True
        return found

    def places_near(self, p, radius=70):
        n = service = 0
        dl = radius / 111000 + 0.0001
        for q in self.pois:
            if abs(q["lat"] - p[0]) < dl and abs(q["lng"] - p[1]) < dl * 1.2:
                d = haversine_m(p, (q["lat"], q["lng"]))
                if d <= radius:
                    n += 1
                if q["service"] and d <= 200:
                    service += 1
        return n, service


def sample_risk(p, src, ctx, night):
    """Returns (risk, short reason of the biggest contributor)."""
    r, why = BASE, ""
    lit = ctx.lit_at(p) if ctx.ok else None
    k = 1.4 if night else 0.6
    if lit is True:
        r -= 0.10 * k
    elif lit is False:
        r += 0.14 * k
        why = "Unlit road"
    places, service = ctx.places_near(p) if ctx.ok else (0, 0)
    r -= 0.035 * min(places, 4) + (0.05 if service else 0)

    rep, rep_why = 0.0, ""
    keep = 1.0
    for la, ln, w, cats in src.reports:
        if abs(la - p[0]) > 0.004 or abs(ln - p[1]) > 0.005:
            continue
        d = haversine_m(p, (la, ln))
        if d < 400:
            c = w * math.exp(-(d / 140) ** 2)
            keep *= 1 - c
            if c > rep:
                rep, rep_why = c, f"Reported: {cats}"
    rep = 1 - keep

    zone, zone_why = 0.0, ""
    for la, ln, rk, name, note in src.zones:
        if abs(la - p[0]) > 0.002 or abs(ln - p[1]) > 0.003:
            continue
        d = haversine_m(p, (la, ln))
        if d < 200:
            c = rk * math.exp(-(d / 70) ** 2)
            if c > zone:
                zone, zone_why = c, f"{name}: {note}"

    r = 1 - (1 - max(r, 0.02)) * (1 - 0.9 * rep) * (1 - 0.7 * zone)
    if night:
        r = r * 1.15 + 0.03
    r = max(0.0, min(1.0, r))
    if rep >= 0.25:
        why = rep_why
    elif zone >= 0.25:
        why = zone_why
    elif r >= RISK_FROM and not why:
        why = "Higher risk after dark" if night else "Higher risk"
    return r, why, lit, places


def score_route(coords, src, ctx, night):
    pts, weights = densify(coords, 25)
    raw = [sample_risk(p, src, ctx, night) for p in pts]
    risks = [x[0] for x in raw]
    smooth = [sum(risks[max(0, i - 1):i + 2]) / len(risks[max(0, i - 1):i + 2]) for i in range(len(risks))]
    total = sum(weights) or 1.0
    avg = sum(r * w for r, w in zip(smooth, weights)) / total
    cost = sum(w * (1 + 4 * r) for r, w in zip(smooth, weights))

    # colour-coded stretches for the map
    segments, cur = [], None
    for i, (p, r) in enumerate(zip(pts, smooth)):
        lv = level(r)
        if cur and cur["level"] == lv:
            cur["coords"].append([round(p[0], 6), round(p[1], 6)])
            cur["risk"] = max(cur["risk"], r)
        else:
            start = [cur["coords"][-1]] if cur else []
            cur = {"level": lv, "risk": r, "coords": start + [[round(p[0], 6), round(p[1], 6)]]}
            segments.append(cur)
    for s in segments:
        s["risk"] = round(s["risk"], 2)

    # stretches worth warning about
    risk_points, run = [], None
    for i, (p, w) in enumerate(zip(pts, weights)):
        if level(smooth[i]) == "risk":
            run = run or {"meters": 0.0, "start": [p[0], p[1]], "why": raw[i][1]}
            run["meters"] += w
            run["why"] = run["why"] or raw[i][1]
        elif run:
            risk_points.append(run)
            run = None
    if run:
        risk_points.append(run)
    risk_points = [{"meters": round(r["meters"]), "location": r["start"], "reason": r["why"] or "Higher risk"}
                   for r in risk_points if r["meters"] >= 20]

    # explanation and confidence
    lit_known = [x[2] for x in raw if x[2] is not None]
    lit_pct = round(100 * sum(1 for v in lit_known if v) / len(raw)) if ctx.ok and lit_known else None
    place_count = len({(round(q["lat"], 5), round(q["lng"], 5)) for q in ctx.pois
                       if polyline_near(q, coords)}) if ctx.ok else 0
    near_reports = sum(1 for la, ln, w, c in src.reports if polyline_near_pt((la, ln), coords, 150))
    zone_names = sorted({z[3] for z in src.zones if polyline_near_pt((z[0], z[1]), coords, 40) and z[2] >= 0.4})
    notes = []
    if lit_pct and lit_pct >= 10:
        notes.append(f"Lit along {lit_pct}% of the route")
    if ctx.ok and place_count:
        notes.append(f"{place_count} shops and services close by")
    if near_reports:
        notes.append(f"{near_reports} community report{'s' if near_reports != 1 else ''} nearby")
    if zone_names:
        notes.append("Passes demo risk zone: " + ", ".join(zone_names[:2]))
    if risk_points:
        notes.append(f"{sum(r['meters'] for r in risk_points)} m flagged high risk")
    if not notes:
        notes.append("No safety data along this route yet, so this is an estimate")
    signals = (1 if near_reports else 0) + (1 if lit_pct and lit_pct >= 10 else 0) + (1 if place_count >= 3 else 0) + (1 if zone_names else 0)
    confidence = "high" if near_reports >= 2 or signals >= 3 else "medium" if signals >= 1 else "low"
    return {"avg_risk": round(avg, 3), "score": round(100 * (1 - avg)), "level": level(avg),
            "segments": segments, "risk_points": risk_points, "highlights": notes, "confidence": confidence,
            "weighted_cost": cost,
            "signals": {"reports": near_reports, "lit_pct": lit_pct, "places": place_count, "zones": zone_names}}


def polyline_near(q, coords, meters=70):
    return polyline_near_pt((q["lat"], q["lng"]), coords, meters)


def polyline_near_pt(p, coords, meters):
    la0, lo0, la1, lo1 = bbox(coords, 0.002)
    if not (la0 <= p[0] <= la1 and lo0 <= p[1] <= lo1):
        return False
    return any(segment_distance_m(p, coords[i], coords[i + 1]) <= meters for i in range(len(coords) - 1))
