"""Calls to free public services (no API keys): geocoding, walking routes, OpenStreetMap context.

Every call has a timeout and a cache, and every failure is turned into ProviderError so the rest of the
app can fall back gracefully. The base addresses can be changed with environment variables.
"""
import json, math, os, ssl, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from geo import bbox, densify, haversine_m, offset_m, polyline_distance_m

DEFAULT_CENTER = (30.3398, 76.3869)  # Patiala
UA = "SafeRoute/1.0 (university project)"

try:  # python.org builds of Python on macOS have no root certificates, so use the certifi bundle
    import certifi
    SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())
except Exception:
    SSL_CONTEXT = None


class ProviderError(Exception):
    pass


def url_of(name, default):
    return os.environ.get(name, default).rstrip("/")


# ---------------------------------------------------------------- tiny cache
_cache, _lock = {}, threading.Lock()


def cached(key, ttl, fn):
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] > now:
            if isinstance(hit[1], ProviderError):
                raise hit[1]
            return hit[1]
    try:
        value = fn()
    except ProviderError as exc:
        with _lock:
            _cache[key] = (now + min(ttl, 90), exc)  # remember failures briefly so we do not wait again
        raise
    with _lock:
        if len(_cache) > 800:
            _cache.clear()
        _cache[key] = (now + ttl, value)
    return value


def clear_cache():
    with _lock:
        _cache.clear()


def get_json(url, data=None, timeout=8):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=SSL_CONTEXT) as res:
            return json.load(res)
    except Exception as exc:
        text = str(exc)
        if "CERTIFICATE_VERIFY_FAILED" in text:
            text += " | Fix: run pip install certifi, or run 'Install Certificates.command' from the Python folder in Applications"
        raise ProviderError(text)


# ---------------------------------------------------------------- geocoding
def _label(p):
    name = p.get("name") or p.get("street") or ""
    street = p.get("street") if p.get("street") != name else None
    rest = [x for x in (street, p.get("district") or p.get("suburb"),
                        p.get("city") or p.get("county"), p.get("state")) if x]
    return ", ".join([name] + rest) if name else ", ".join(rest)


def _photon_item(f):
    p = f.get("properties", {})
    lng, lat = f["geometry"]["coordinates"][:2]
    label = _label(p) or f"{lat:.5f}, {lng:.5f}"
    return {"id": f"{p.get('osm_type', '')}{p.get('osm_id', '')}", "name": p.get("name") or label,
            "label": label, "lat": lat, "lng": lng, "kind": p.get("osm_value") or ""}


def geocode(query, lat=None, lng=None, limit=6):
    query = (query or "").strip()
    if len(query) < 2:
        return []
    lat = DEFAULT_CENTER[0] if lat is None else lat
    lng = DEFAULT_CENTER[1] if lng is None else lng

    def photon():
        qs = urllib.parse.urlencode({"q": query, "limit": limit, "lang": "en", "lat": lat, "lon": lng})
        data = get_json(f"{url_of('PHOTON_URL', 'https://photon.komoot.io')}/api/?{qs}")
        seen, out = set(), []
        for f in data.get("features", []):
            item = _photon_item(f)
            if item["label"] not in seen:
                seen.add(item["label"])
                out.append(item)
        return out

    def nominatim():
        qs = urllib.parse.urlencode({"q": query, "format": "jsonv2", "limit": limit})
        data = get_json(f"{url_of('NOMINATIM_URL', 'https://nominatim.openstreetmap.org')}/search?{qs}")
        return [{"id": str(r.get("place_id")), "name": r.get("name") or r["display_name"].split(",")[0],
                 "label": r["display_name"], "lat": float(r["lat"]), "lng": float(r["lon"]),
                 "kind": r.get("type", "")} for r in data]

    key = ("geo", query.lower(), round(lat, 1), round(lng, 1))
    try:
        return cached(key, 600, photon)
    except ProviderError:
        return cached(("nom",) + key[1:], 600, nominatim)


def reverse(lat, lng):
    fallback = {"label": f"{lat:.5f}, {lng:.5f}", "name": "Dropped pin"}

    def run():
        qs = urllib.parse.urlencode({"lat": lat, "lon": lng, "lang": "en"})
        data = get_json(f"{url_of('PHOTON_URL', 'https://photon.komoot.io')}/reverse?{qs}", timeout=6)
        feats = data.get("features") or []
        return _photon_item(feats[0]) if feats else fallback

    try:
        return cached(("rev", round(lat, 4), round(lng, 4)), 3600, run)
    except ProviderError:
        return fallback


# ---------------------------------------------------------------- walking routes (OSRM)
def _compass(bearing):
    return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][
        int(((bearing or 0) % 360 + 22.5) // 45) % 8]


def instruction(kind, modifier, name, bearing, exit_no):
    on = f" onto {name}" if name else ""
    mod = (modifier or "").replace("slight ", "slightly ").replace("sharp ", "sharply ")
    if kind == "depart":
        return f"Head {_compass(bearing)}" + (f" on {name}" if name else "")
    if kind == "arrive":
        return "You have arrived"
    if kind in ("roundabout", "rotary", "roundabout turn"):
        return f"At the roundabout take exit {exit_no}{on}" if exit_no else f"Go around the roundabout{on}"
    if modifier == "uturn":
        return "Make a U-turn"
    if modifier == "straight" or kind in ("new name", "continue") and not modifier:
        return f"Continue straight{on}" if kind != "new name" else f"Continue{on}"
    if mod:
        return f"Turn {mod}{on}"
    return f"Continue{on}"


def _normalize(route):
    coords = [[lat, lng] for lng, lat in route["geometry"]["coordinates"]]
    steps = []
    for leg in route["legs"]:
        for s in leg["steps"]:
            m = s["maneuver"]
            loc = m.get("location", [0, 0])
            steps.append({"text": instruction(m["type"], m.get("modifier"), s.get("name"), m.get("bearing_after"),
                                              m.get("exit")),
                          "type": m["type"], "modifier": m.get("modifier", ""), "name": s.get("name", ""),
                          "distance": round(s["distance"]), "duration": round(s["duration"]),
                          "location": [loc[1], loc[0]]})
    steps = [s for s in steps if s["distance"] > 0 or s["type"] in ("depart", "arrive")]
    return {"coords": coords, "distance": route["distance"], "duration": route["duration"], "steps": steps}


def osrm_route(waypoints, alternatives=0):
    coords = ";".join(f"{lng:.6f},{lat:.6f}" for lat, lng in waypoints)
    base = f"{url_of('OSRM_URL', 'https://routing.openstreetmap.de/routed-foot')}/route/v1/foot/{coords}"
    attempts = [str(alternatives), "true", "false"] if alternatives else ["false"]
    last = ProviderError("no answer")
    for alt in attempts:
        qs = urllib.parse.urlencode({"overview": "full", "geometries": "geojson", "steps": "true",
                                     "alternatives": alt})
        try:
            data = get_json(f"{base}?{qs}", timeout=10)
        except ProviderError as exc:
            last = exc
            continue
        if data.get("code") == "Ok" and data.get("routes"):
            return data["routes"]
        last = ProviderError(data.get("message") or data.get("code") or "no route")
        if data.get("code") == "NoRoute":
            break
    raise last


def _via_points(a, b):
    """Two points either side of the middle of the trip, used to ask for different-looking routes."""
    d = haversine_m(a, b)
    mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    east = (b[1] - a[1]) * math.cos(math.radians(mid[0]))
    north = b[0] - a[0]
    norm = math.hypot(east, north) or 1
    pe, pn = -north / norm, east / norm  # perpendicular direction
    off = max(150, min(450, d * 0.3))
    return [offset_m(mid, pe * off, pn * off), offset_m(mid, -pe * off, -pn * off)]


def _similar(route, kept):
    pts, _ = densify(route["coords"], 40)
    near = sum(1 for p in pts if polyline_distance_m(p, kept["coords"]) < 30)
    return near / len(pts) >= 0.85


def candidate_routes(a, b):
    """Up to 4 genuinely different walking routes from a to b."""
    routes = [_normalize(r) for r in osrm_route([a, b], alternatives=3)]
    if len(routes) < 3:
        def via(v):
            return _normalize(osrm_route([a, v, b])[0])
        with ThreadPoolExecutor(2) as ex:
            futures = [ex.submit(via, v) for v in _via_points(a, b)]
        for f in futures:
            try:
                routes.append(f.result())
            except Exception:
                pass
    routes.sort(key=lambda r: r["distance"])
    kept = []
    for r in routes:
        if r["distance"] > routes[0]["distance"] * 1.5:
            continue
        if any(_similar(r, k) for k in kept):
            continue
        kept.append(r)
    return kept[:4]


# ---------------------------------------------------------------- OpenStreetMap context (lighting, shops)
LIT_YES = {"yes", "24/7", "automatic", "sunset-sunrise", "limited"}
LIT_NO = {"no", "disused"}
SERVICE = {"police", "hospital", "clinic"}


def overpass_context(box):
    """Street-lighting tags and open places around the trip. Never raises; ok=False when unavailable."""
    empty = {"ok": False, "lit": [], "pois": []}
    s, w, n, e = box
    if n - s > 0.12 or e - w > 0.12:
        return empty
    query = (f'[out:json][timeout:15];(way["highway"]["lit"]({s:.5f},{w:.5f},{n:.5f},{e:.5f}););out geom tags;'
             f'(node["amenity"~"^(police|hospital|clinic|pharmacy|restaurant|cafe|fast_food|bank|atm|fuel|bus_station|cinema|marketplace)$"]'
             f'({s:.5f},{w:.5f},{n:.5f},{e:.5f});node["shop"]({s:.5f},{w:.5f},{n:.5f},{e:.5f}););out;')

    def run():
        data = get_json(url_of("OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
                        data=urllib.parse.urlencode({"data": query}).encode(), timeout=9)
        lit, pois = [], []
        for el in data.get("elements", []):
            tags = el.get("tags", {})
            if el["type"] == "way" and el.get("geometry"):
                state = True if tags.get("lit") in LIT_YES else False if tags.get("lit") in LIT_NO else None
                if state is not None:
                    lit.append({"coords": [(g["lat"], g["lon"]) for g in el["geometry"]], "lit": state})
            elif el["type"] == "node":
                kind = tags.get("amenity") or "shop"
                pois.append({"lat": el["lat"], "lng": el["lon"], "kind": kind, "service": kind in SERVICE})
        return {"ok": True, "lit": lit, "pois": pois}

    key = ("ovp", round(s, 3), round(w, 3), round(n, 3), round(e, 3))
    try:
        return cached(key, 3600, run)
    except ProviderError:
        return empty


def check_services():
    """Tiny live test of every service (used by /api/status?check=1)."""
    def timed(fn):
        t0 = time.time()
        try:
            fn()
            return {"ok": True, "ms": round((time.time() - t0) * 1000)}
        except Exception as exc:
            return {"ok": False, "error": str(exc)[:160]}
    a, b = (30.3545, 76.3640), (30.3610, 76.3700)
    return {
        "geocoding": timed(lambda: get_json(f"{url_of('PHOTON_URL', 'https://photon.komoot.io')}/api/?q=patiala&limit=1", timeout=6)),
        "routing": timed(lambda: osrm_route([a, b])),
        "lighting_data": timed(lambda: get_json(
            url_of("OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
            data=urllib.parse.urlencode({"data": '[out:json][timeout:5];node(30.35,76.36,30.351,76.361);out 1;'}).encode(),
            timeout=8)),
    }
