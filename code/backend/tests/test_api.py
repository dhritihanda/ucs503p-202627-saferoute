"""Backend API tests. Run from code/backend with:  python -m pytest -q"""
import os, sys, tempfile

_tmp = tempfile.mkdtemp()
os.environ["SAFEROUTE_DB"] = os.path.join(_tmp, "test.db")
os.environ["SAFEROUTE_UPLOADS"] = os.path.join(_tmp, "uploads")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from app import app


@pytest.fixture()
def client():
    c = app.test_client()
    c.post("/api/demo/reset")
    return c


def test_places_are_seeded(client):
    data = client.get("/api/places").get_json()
    assert len(data) == 13 and {"id", "name", "lat", "lng"} <= set(data[0])


def test_safest_route_avoids_risky_lane_at_night(client):
    r = client.get("/api/route?from=G1&to=BUS&night=1").get_json()
    assert r["diverges"] is True
    assert r["safest"]["avg_risk"] < r["fastest"]["avg_risk"]
    assert r["safest"]["meters"] >= r["fastest"]["meters"]
    assert r["fastest"]["risk_points"] and r["safest"]["risk_points"] == []


def test_route_validation(client):
    assert client.get("/api/route").status_code == 400
    assert client.get("/api/route?from=G1&to=NOPE").status_code == 404
    assert client.get("/api/route?from=G1&to=G1").status_code == 400


def test_report_raises_risk_and_updates_heatmap(client):
    before = {e["id"]: e["risk"] for e in client.get("/api/heatmap").get_json()}
    res = client.post("/api/reports", data={"lat": "30.3577", "lng": "76.3675",
                                            "categories": "Poor lighting", "description": "dark"})
    assert res.status_code == 201 and res.get_json()["new_risk"] > 0
    after = {e["id"]: e["risk"] for e in client.get("/api/heatmap").get_json()}
    assert sum(after.values()) > sum(before.values())
    assert client.get("/api/reports").get_json()[0]["categories"] == "Poor lighting"


def test_report_validation(client):
    assert client.post("/api/reports", data={"lat": "x", "lng": "1"}).status_code == 400
    assert client.post("/api/reports", data={"lat": "30.35", "lng": "76.36"}).status_code == 400


def test_contacts_and_sos_flow(client):
    assert client.post("/api/contacts", json={"name": "", "phone": ""}).status_code == 400
    contacts = client.post("/api/contacts", json={"name": "Dad", "phone": "+91 90000 00000"}).get_json()
    cid = contacts[-1]["id"]
    started = client.post("/api/sos", json={"contact_id": cid, "lat": 30.3545, "lng": 76.364})
    assert started.status_code == 201
    sid = started.get_json()["id"]
    moved = client.put(f"/api/sos/{sid}", json={"lat": 30.356, "lng": 76.365}).get_json()
    assert moved["lat"] == 30.356 and moved["active"] == 1
    ended = client.delete(f"/api/sos/{sid}").get_json()
    assert ended["active"] == 0
    assert client.get("/api/sos/doesnotexist").status_code == 404
    assert client.post("/api/sos", json={"contact_id": 9999, "lat": 1, "lng": 1}).status_code == 404


# ---------- SMS sending and admin view ----------
import json, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs


def test_phone_normalisation():
    from notify import normalize_phone
    assert normalize_phone("+91 98765-43210") == "+919876543210"
    assert normalize_phone("98765 43210") == "+919876543210"


def test_sos_sends_real_sms_when_twilio_configured(client, monkeypatch):
    got = {}

    class Fake(BaseHTTPRequestHandler):
        def do_POST(self):
            got["path"] = self.path
            got["auth"] = self.headers.get("Authorization")
            got["form"] = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
            body = json.dumps({"sid": "SM123", "status": "queued"}).encode()
            self.send_response(201); self.send_header("Content-Length", str(len(body))); self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    server = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "ACtest")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "secret")
    monkeypatch.setenv("TWILIO_FROM", "+15550001111")
    monkeypatch.setenv("TWILIO_API_BASE", f"http://127.0.0.1:{server.server_port}")
    res = client.post("/api/sos", json={"contact_id": 1, "lat": 30.35, "lng": 76.36})
    server.shutdown()
    assert res.get_json()["delivery"] == "twilio"
    assert got["path"] == "/2010-04-01/Accounts/ACtest/Messages.json"
    assert got["form"]["To"] == ["+919876543210"] and got["form"]["From"] == ["+15550001111"]
    assert "/track/" in got["form"]["Body"][0]
    assert got["auth"].startswith("Basic ")


def test_sos_is_simulated_without_keys(client, monkeypatch):
    for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"):
        monkeypatch.delenv(k, raising=False)
    assert client.post("/api/sos", json={"contact_id": 1, "lat": 1, "lng": 1}).get_json()["delivery"] == "simulated"


def test_admin_view_is_off_by_default_and_on_when_enabled(client, monkeypatch):
    monkeypatch.delenv("SAFEROUTE_ADMIN", raising=False)
    assert client.get("/api/admin/sos").status_code == 404
    monkeypatch.setenv("SAFEROUTE_ADMIN", "1")
    assert client.get("/api/admin/sos").status_code == 200
    assert client.get("/api/admin/users").status_code == 404
    assert client.get("/admin").status_code == 200


# ---------- status, test message and live stream ----------
def test_status_reports_sms_mode(client, monkeypatch):
    for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"):
        monkeypatch.delenv(k, raising=False)
    assert client.get("/api/status").get_json()["sms"] == "simulated"
    for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"):
        monkeypatch.setenv(k, "x")
    assert client.get("/api/status").get_json()["sms"] == "twilio"


def test_test_sms_endpoint(client, monkeypatch):
    for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"):
        monkeypatch.delenv(k, raising=False)
    assert client.post("/api/contacts/1/test-sms").get_json()["delivery"] == "simulated"
    assert client.post("/api/contacts/999/test-sms").status_code == 404


def test_stream_sends_state_then_closes_when_ended(client):
    sid = client.post("/api/sos", json={"contact_id": 1, "lat": 30.35, "lng": 76.36}).get_json()["id"]
    client.delete(f"/api/sos/{sid}")
    body = client.get(f"/api/sos/{sid}/stream").get_data(as_text=True)
    assert body.startswith("data: ") and '"active": 0' in body
    assert "event: gone" in client.get("/api/sos/nope/stream").get_data(as_text=True)


def test_most_trips_have_a_meaningful_choice(client):
    """The seeded map must give the Fastest/Safest toggle something to do for a good share of trips."""
    import itertools
    codes = [p["id"] for p in client.get("/api/places").get_json()]
    differ = sum(client.get(f"/api/route?from={a}&to={b}&night=1").get_json()["diverges"]
                 for a, b in itertools.combinations(codes, 2))
    assert differ >= 25
