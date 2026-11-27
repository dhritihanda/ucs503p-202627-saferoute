"""Fake Photon (search), OSRM (walking routes) and Overpass (lighting/shops) for tests and offline demos.

Run it alone with:  python tests/mock_services.py 9911
then start the backend with PHOTON_URL / OSRM_URL / OVERPASS_URL pointing at http://127.0.0.1:9911
"""
import json, math, os, re, sys, threading, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from geo import haversine_m, offset_m  # noqa: E402

PLACES = [
    ("Patiala Railway Station", "Patiala", 30.3250, 76.3920),
    ("Qila Mubarak", "Patiala", 30.3299, 76.3995),
    ("Sheesh Mahal", "Patiala", 30.3270, 76.4060),
    ("Thapar Institute of Engineering and Technology", "Patiala", 30.3565, 76.3640),
    ("Rajpura Bus Stand", "Rajpura", 30.4775, 76.5937),
]


def polyline_route(points, label):
    coords = [[lng, lat] for lat, lng in points]
    dist = sum(haversine_m(points[i], points[i + 1]) for i in range(len(points) - 1))
    steps = [{"maneuver": {"type": "depart", "bearing_after": 45, "location": coords[0]}, "name": "Start Road",
              "distance": dist * 0.5, "duration": dist * 0.5 / 1.3},
             {"maneuver": {"type": "turn", "modifier": "left", "location": coords[len(coords) // 2]},
              "name": f"{label} Road", "distance": dist * 0.5, "duration": dist * 0.5 / 1.3},
             {"maneuver": {"type": "arrive", "location": coords[-1]}, "name": "", "distance": 0, "duration": 0}]
    return {"distance": dist, "duration": dist / 1.3, "geometry": {"type": "LineString", "coordinates": coords},
            "legs": [{"steps": steps}]}


def densify(a, b, n=14):
    return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]


def shape(a, via, b):
    return densify(a, via, 7) + densify(via, b, 7)[1:]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, payload, code=200):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        qs = urllib.parse.parse_qs(url.query)
        if url.path.rstrip("/") == "/api":  # Photon search
            q = qs.get("q", [""])[0].lower()
            feats = [{"geometry": {"coordinates": [lng, lat]},
                      "properties": {"name": name, "city": city, "state": "Punjab", "osm_type": "N",
                                     "osm_id": i, "osm_value": "place"}}
                     for i, (name, city, lat, lng) in enumerate(PLACES) if q in name.lower() or q in city.lower()]
            return self.send({"features": feats})
        if url.path == "/reverse":
            lat, lng = float(qs["lat"][0]), float(qs["lon"][0])
            return self.send({"features": [{"geometry": {"coordinates": [lng, lat]},
                                            "properties": {"name": "Mock Street", "city": "Patiala",
                                                           "state": "Punjab", "osm_id": 1, "osm_type": "W"}}]})
        m = re.match(r"/route/v1/foot/(.+)", url.path)
        if m:
            pts = [tuple(float(x) for x in c.split(",")[::-1]) for c in m.group(1).split(";")]
            if len(pts) == 3:  # a request through a via point
                return self.send({"code": "Ok", "routes": [polyline_route(shape(pts[0], pts[1], pts[2]), "Via")]})
            a, b = pts
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            north, south = offset_m(mid, 0, 200), offset_m(mid, 0, -200)
            routes = [polyline_route(shape(a, mid, b), "Main")]
            if qs.get("alternatives", ["false"])[0] != "false":
                routes += [polyline_route(shape(a, north, b), "Northern"), polyline_route(shape(a, south, b), "Southern")]
            return self.send({"code": "Ok", "routes": routes})
        self.send({"error": "not found"}, 404)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
        query = urllib.parse.parse_qs(body).get("data", [""])[0]
        nums = [float(x) for x in re.findall(r"\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)", query)[0]]
        s, w, n, e = nums
        mid = ((s + n) / 2, (w + e) / 2)
        els = []
        # the trip is assumed to run from the bottom-left to the top-right corner of the box (minus padding)
        a, b = (s + 0.005, w + 0.005), (n - 0.005, e - 0.005)
        if "highway" in query:
            unlit = [offset_m(mid, -120, 0), offset_m(mid, 120, 0)]  # an unlit stretch on the direct route
            lit = shape(a, offset_m(mid, 0, 200), b)  # the whole northern detour is a lit road
            els.append({"type": "way", "tags": {"highway": "residential", "lit": "no"},
                        "geometry": [{"lat": p[0], "lon": p[1]} for p in unlit]})
            els.append({"type": "way", "tags": {"highway": "secondary", "lit": "yes"},
                        "geometry": [{"lat": p[0], "lon": p[1]} for p in lit]})
        for p in shape(a, offset_m(mid, 0, 200), b)[::2]:
            q = offset_m(p, 0, 15)
            els.append({"type": "node", "lat": q[0], "lon": q[1], "tags": {"shop": "convenience"}})
        p = offset_m(mid, 0, 210)
        els.append({"type": "node", "lat": p[0], "lon": p[1], "tags": {"amenity": "police"}})
        self.send({"elements": els})


def start(port=0):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, server.server_address[1]


if __name__ == "__main__":
    srv, prt = start(int(sys.argv[1]) if len(sys.argv) > 1 else 9911)
    print(f"mock services on http://127.0.0.1:{prt}", flush=True)
    threading.Event().wait()
