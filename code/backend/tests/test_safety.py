import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import safety
from geo import GridIndex, cumulative, distance_to_polyline, haversine, slice_polyline


def ctx(items=(), reports=()):
    return safety.Context(list(items), list(reports))


def test_night_costs_more_than_day():
    c = ctx()
    assert safety.score_point(c, 30.35, 76.38, True)[0] > safety.score_point(c, 30.35, 76.38, False)[0]


def test_lamps_shops_and_police_lower_the_risk():
    bare = safety.score_point(ctx(), 30.35, 76.38, True)[0]
    lit = ctx([[30.35, 76.38, "lamp", ""], [30.3502, 76.3801, "busy", ""], [30.3501, 76.3802, "busy", ""], [30.3503, 76.38, "police", "P"]])
    assert safety.score_point(lit, 30.35, 76.38, True)[0] < bare - 0.2


def test_reports_raise_risk_and_fade_with_time():
    now = time.time()
    fresh = {"lat": 30.35, "lng": 76.38, "categories": "Past incident", "upvotes": 0, "created": now}
    old = dict(fresh, created=now - 200 * 86400)
    base = safety.score_point(ctx(), 30.35, 76.38, False)[0]
    r_fresh = safety.score_point(ctx(reports=[fresh]), 30.35, 76.38, False)[0]
    r_old = safety.score_point(ctx(reports=[old]), 30.35, 76.38, False)[0]
    assert r_fresh > r_old > base - 1e-9 and r_fresh - base > 0.1
    confirmed = dict(fresh, upvotes=5)
    assert safety.score_point(ctx(reports=[confirmed]), 30.35, 76.38, False)[0] >= r_fresh


def test_geometry_helpers():
    line = [[30.35, 76.38], [30.35, 76.39], [30.36, 76.39]]
    cum = cumulative(line)
    assert abs(cum[-1] - (haversine(line[0], line[1]) + haversine(line[1], line[2]))) < 1
    assert distance_to_polyline([30.3505, 76.385], line) < 60
    part = slice_polyline(line, cum, 100, cum[-1] - 100)
    assert len(part) >= 3
    g = GridIndex(); g.add(30.35, 76.38, "x")
    assert g.any_near(30.3505, 76.3805, 100) and not g.any_near(30.36, 76.4, 100)
