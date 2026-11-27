"""Small geometry helpers. Points are (lat, lng) pairs, distances are in metres."""
import math

R = 6371000.0
K = math.pi / 180


def haversine_m(a, b):
    h = (math.sin((b[0] - a[0]) * K / 2) ** 2 +
         math.cos(a[0] * K) * math.cos(b[0] * K) * math.sin((b[1] - a[1]) * K / 2) ** 2)
    return 2 * R * math.asin(math.sqrt(h))


def _xy(p, ref):
    """Metres east / north of ref (fine for the short distances used here)."""
    return (p[1] - ref[1]) * K * R * math.cos(ref[0] * K), (p[0] - ref[0]) * K * R


def segment_distance_m(p, a, b):
    ax, ay = _xy(a, p)
    bx, by = _xy(b, p)
    dx, dy = bx - ax, by - ay
    length2 = dx * dx + dy * dy
    t = 0 if length2 == 0 else max(0, min(1, (-ax * dx - ay * dy) / length2))
    return math.hypot(ax + t * dx, ay + t * dy)


def polyline_distance_m(p, coords):
    if len(coords) == 1:
        return haversine_m(p, coords[0])
    return min(segment_distance_m(p, coords[i], coords[i + 1]) for i in range(len(coords) - 1))


def path_length_m(coords):
    return sum(haversine_m(coords[i], coords[i + 1]) for i in range(len(coords) - 1))


def densify(coords, step=25.0):
    """Points every ~step metres along the line. Returns (points, metres_each_point_stands_for)."""
    pts, cum = [tuple(coords[0])], [0.0]
    total = 0.0
    for i in range(len(coords) - 1):
        a, b = coords[i], coords[i + 1]
        seg = haversine_m(a, b)
        if seg == 0:
            continue
        n = max(1, int(round(seg / step)))
        for j in range(1, n + 1):
            t = j / n
            pts.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            cum.append(total + seg * t)
        total += seg
    weights = []
    for i in range(len(pts)):
        lo = cum[i - 1] if i > 0 else cum[i]
        hi = cum[i + 1] if i < len(pts) - 1 else cum[i]
        weights.append((hi - lo) / 2 or 0.0)
    return pts, weights


def bbox(points, pad=0.0):
    lats = [p[0] for p in points]
    lngs = [p[1] for p in points]
    return min(lats) - pad, min(lngs) - pad, max(lats) + pad, max(lngs) + pad


def offset_m(p, east, north):
    return p[0] + north / 111320.0, p[1] + east / (111320.0 * math.cos(p[0] * K))
