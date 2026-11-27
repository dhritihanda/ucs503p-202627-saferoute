import json, os, sqlite3, time, uuid
from flask import Flask, Response, jsonify, request, send_from_directory
from flask_cors import CORS
from database import DB_PATH, UPLOAD_DIR, close_db, get_db, get_nodes
from routing import build_route
from safety import heatmap
import providers
from navigate import graph_fallback, navigate
from notify import send_sms
from reports import add_report_anywhere
from seed import seed

try:  # optional: load keys from backend/.env
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except ImportError:
    pass

BASE = os.path.dirname(os.path.abspath(__file__))
# Address people will open from the SMS. Use your public (https) address when others must reach it.
PUBLIC_URL = os.environ.get("PUBLIC_URL", "http://localhost:5173").rstrip("/")
DIST = os.path.join(BASE, "..", "frontend", "dist")  # created by `npm run build`

app = Flask(__name__)
CORS(app)
app.teardown_appcontext(close_db)
os.makedirs(UPLOAD_DIR, exist_ok=True)
seed()  # creates tables and sample data on first start; does nothing if already seeded


def bad_request(message, status=400):
    return jsonify(error=message), status


@app.get("/api/health")
def health():
    return jsonify(status="ok")


def sms_configured():
    return all(os.environ.get(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"))


@app.get("/api/status")
def status():
    """What the setup looks like right now (used by the SOS screen to explain what will happen)."""
    info = dict(sms="twilio" if sms_configured() else "simulated", public_url=PUBLIC_URL,
                public_url_is_local=("localhost" in PUBLIC_URL or "127.0.0.1" in PUBLIC_URL),
                admin=admin_enabled())
    if request.args.get("check") == "1":  # live test of the search / routing / lighting services
        info["services"] = providers.check_services()
    return jsonify(info)


def parse_point(text):
    try:
        lat, lng = (float(x) for x in (text or "").split(","))
    except ValueError:
        return None
    return (lat, lng) if -90 <= lat <= 90 and -180 <= lng <= 180 else None


@app.get("/api/geocode")
def geocode():
    """Search any place. Seeded campus places come first, the rest comes from OpenStreetMap (Photon)."""
    q = request.args.get("q", "").strip()
    if len(q) < 2:
        return jsonify(results=[])
    local = [{"id": f"demo:{k}", "name": v[0], "label": f"{v[0]} (campus demo place)", "lat": v[1], "lng": v[2],
              "kind": "demo"} for k, v in get_nodes(get_db()).items() if q.lower() in v[0].lower()]
    try:
        lat, lng = request.args.get("lat", type=float), request.args.get("lng", type=float)
        remote, error = providers.geocode(q, lat, lng), None
    except providers.ProviderError as exc:
        remote, error = [], str(exc)
    return jsonify(results=(local + remote)[:8], error=error)


@app.get("/api/reverse")
def reverse():
    lat, lng = request.args.get("lat", type=float), request.args.get("lng", type=float)
    if lat is None or lng is None:
        return bad_request("lat and lng are required")
    return jsonify(providers.reverse(lat, lng))


@app.get("/api/navigate")
def navigate_route():
    """Walking routes between ANY two points, ranked by travel time and by our safety score."""
    a, b = parse_point(request.args.get("from")), parse_point(request.args.get("to"))
    if not a or not b:
        return bad_request("'from' and 'to' must look like lat,lng")
    if a == b:
        return bad_request("Start and destination are the same")
    night = request.args.get("night") == "1"
    try:
        return jsonify(navigate(get_db(), a, b, night))
    except providers.ProviderError as exc:
        fallback = graph_fallback(get_db(), a, b, night)
        if fallback:
            fallback["detail"] = str(exc)  # shown under the notice so the real reason is never hidden
            return jsonify(fallback)
        return bad_request(f"Routing service unreachable ({exc}). Check your internet connection.", 503)


@app.get("/api/places")
def places():
    nodes = get_nodes(get_db())
    return jsonify([{"id": k, "name": v[0], "lat": v[1], "lng": v[2]} for k, v in nodes.items()])


@app.get("/api/heatmap")
def heatmap_route():
    return jsonify(heatmap(get_db(), request.args.get("night") == "1"))


@app.get("/api/route")
def route():
    src, dst = request.args.get("from"), request.args.get("to")
    if not src or not dst:
        return bad_request("Both 'from' and 'to' are required")
    nodes = get_nodes(get_db())
    if src not in nodes or dst not in nodes:
        return bad_request("Unknown place", 404)
    if src == dst:
        return bad_request("Start and destination are the same")
    result = build_route(get_db(), src, dst, request.args.get("night") == "1")
    return (jsonify(result), 200) if result else bad_request("No route", 404)


@app.post("/api/reports")
def create_report():
    f = request.form
    try:
        lat, lng = float(f["lat"]), float(f["lng"])
    except (KeyError, ValueError):
        return bad_request("Valid 'lat' and 'lng' are required")
    categories, description = f.get("categories", "").strip(), f.get("description", "").strip()
    if not categories and not description:
        return bad_request("Choose at least one issue or add a description")
    photo = None
    file = request.files.get("photo")
    if file and file.filename:
        ext = os.path.splitext(file.filename)[1].lower()
        if ext not in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
            return bad_request("Photo must be a jpg, png, webp or gif image")
        photo = uuid.uuid4().hex + ext
        file.save(os.path.join(UPLOAD_DIR, photo))
    segment, risk = add_report_anywhere(get_db(), lat, lng, categories, description, photo)
    return jsonify(ok=True, segment=segment, new_risk=risk), 201


@app.get("/api/reports")
def list_reports():
    rows = get_db().execute(
        "SELECT r.*, e.name AS road FROM reports r LEFT JOIN edges e ON e.id = r.edge_id "
        "ORDER BY r.created DESC LIMIT ?", (min(request.args.get("limit", 20, type=int), 500),))
    return jsonify([dict(r) for r in rows])


@app.get("/api/uploads/<path:name>")
def uploaded_photo(name):
    return send_from_directory(UPLOAD_DIR, name)


@app.route("/api/contacts", methods=["GET", "POST"])
def contacts():
    db = get_db()
    if request.method == "POST":
        j = request.get_json(silent=True) or {}
        name, phone = str(j.get("name", "")).strip(), str(j.get("phone", "")).strip()
        if not name or not phone:
            return bad_request("Name and phone are required")
        db.execute("INSERT INTO contacts(name,phone) VALUES (?,?)", (name, phone))
        db.commit()
    return jsonify([dict(r) for r in db.execute("SELECT * FROM contacts")])


@app.post("/api/sos")
def sos_start():
    db, j = get_db(), request.get_json(silent=True) or {}
    c = db.execute("SELECT * FROM contacts WHERE id=?", (j.get("contact_id"),)).fetchone()
    if not c:
        return bad_request("Emergency contact not found", 404)
    try:
        lat, lng = float(j["lat"]), float(j["lng"])
    except (KeyError, TypeError, ValueError):
        return bad_request("Valid 'lat' and 'lng' are required")
    sid = uuid.uuid4().hex[:8]
    db.execute("INSERT INTO sos VALUES (?,?,?,?,1,?)", (sid, c["id"], lat, lng, time.time()))
    db.commit()
    link = f"{PUBLIC_URL}/track/{sid}"
    sms = send_sms(c["phone"], f"SafeRoute SOS: I need help. Follow my live location: {link}")
    return jsonify(id=sid, link=f"/track/{sid}", url=link, notified=c["name"], delivery=sms["mode"]), 201


@app.post("/api/contacts/<int:cid>/test-sms")
def test_sms(cid):
    """Send a harmless test message so you can check the SMS setup without starting an alert."""
    c = get_db().execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone()
    if not c:
        return bad_request("Contact not found", 404)
    sms = send_sms(c["phone"], "SafeRoute test message: SMS alerts are set up correctly.")
    return jsonify(delivery=sms["mode"], error=sms.get("error"))


@app.get("/api/sos/<sid>/stream")
def sos_stream(sid):
    """Server-Sent Events: pushes every location change to the tracking page instantly."""
    def events():
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        last = None
        try:
            for _ in range(1800):  # about 30 minutes, then the browser reconnects by itself
                row = conn.execute("SELECT * FROM sos WHERE id=?", (sid,)).fetchone()
                if row is None:
                    yield "event: gone\ndata: {}\n\n"
                    return
                data = dict(row)
                if data != last:
                    last = data
                    yield f"data: {json.dumps(data)}\n\n"
                else:
                    yield ": keep-alive\n\n"
                if data["active"] == 0:
                    return  # alert ended: final state sent, close the stream
                time.sleep(1)
        finally:
            conn.close()

    return Response(events(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.route("/api/sos/<sid>", methods=["GET", "PUT", "DELETE"])
def sos(sid):
    db = get_db()
    if request.method == "PUT":
        j = request.get_json(silent=True) or {}
        try:
            lat, lng = float(j["lat"]), float(j["lng"])
        except (KeyError, TypeError, ValueError):
            return bad_request("Valid 'lat' and 'lng' are required")
        db.execute("UPDATE sos SET lat=?, lng=?, updated=? WHERE id=? AND active=1",
                   (lat, lng, time.time(), sid))
    if request.method == "DELETE":
        db.execute("UPDATE sos SET active=0, updated=? WHERE id=?", (time.time(), sid))
    db.commit()
    row = db.execute("SELECT * FROM sos WHERE id=?", (sid,)).fetchone()
    return jsonify(dict(row)) if row else bad_request("not found", 404)


# ---- Read-only live view of the database (only while running in debug mode, or SAFEROUTE_ADMIN=1) ----
ADMIN_TABLES = {"sos": "updated", "reports": "created", "contacts": "id", "edges": "id", "nodes": "code"}


def admin_enabled():
    return app.debug or os.environ.get("SAFEROUTE_ADMIN") == "1"


@app.get("/admin")
def admin_page():
    if not admin_enabled():
        return bad_request("Admin view is disabled", 404)
    return send_from_directory(BASE, "admin.html")


@app.get("/api/admin/<table>")
def admin_table(table):
    if not admin_enabled() or table not in ADMIN_TABLES:
        return bad_request("Not found", 404)
    rows = get_db().execute(f"SELECT * FROM {table} ORDER BY {ADMIN_TABLES[table]} DESC LIMIT 200")
    return jsonify([dict(r) for r in rows])


@app.post("/api/demo/reset")
def demo_reset():
    """Restore the seeded demo data (handy before a live demo)."""
    conn = sqlite3.connect(DB_PATH)
    for table in ("sos", "reports", "contacts", "edges", "nodes"):
        conn.execute(f"DELETE FROM {table}")
    conn.commit()
    conn.close()
    seed()
    return jsonify(ok=True)


# ---- Serve the built React app (after `npm run build`) so one server runs everything ----
@app.get("/", defaults={"path": ""})
@app.get("/<path:path>")
def frontend(path):
    if path.startswith("api/"):
        return bad_request("Not found", 404)
    if not os.path.isdir(DIST):
        return jsonify(status="SafeRoute API is running",
                       hint="Run the frontend with `npm run dev` (port 5173) or build it with `npm run build`.")
    if path and os.path.isfile(os.path.join(DIST, path)):
        return send_from_directory(DIST, path)
    return send_from_directory(DIST, "index.html")  # single-page app fallback (/track/<id>)


if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 5000)), debug=True)
