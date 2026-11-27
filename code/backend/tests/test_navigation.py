"""City-wide navigation: search, routing on real roads (mocked), safety ranking and the offline fallback."""
import os, sys, tempfile

_tmp = tempfile.mkdtemp()
os.environ["SAFEROUTE_DB"] = os.path.join(_tmp, "nav.db")
os.environ["SAFEROUTE_UPLOADS"] = os.path.join(_tmp, "uploads")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import pytest
import providers
from app import app
from mock_services import start

A, B = "30.3300,76.3800", "30.3400,76.3900"  # two spots in Patiala, far from the seeded demo roads


@pytest.fixture(scope="module")
def mock_url():
    server, port = start()
    yield f"http://127.0.0.1:{port}"
    server.shutdown()


@pytest.fixture()
def client(mock_url, monkeypatch):
    monkeypatch.setenv("PHOTON_URL", mock_url)
    monkeypatch.setenv("OSRM_URL", mock_url)
    monkeypatch.setenv("OVERPASS_URL", mock_url + "/interpreter")
    providers.clear_cache()
    c = app.test_client()
    c.post("/api/demo/reset")
    return c


def nav(client, night=1, a=A, b=B):
    return client.get(f"/api/navigate?from={a}&to={b}&night={night}")


def test_search_mixes_campus_places_and_openstreetmap(client):
    res = client.get("/api/geocode?q=thapar").get_json()["results"]
    assert any(r["kind"] == "demo" for r in res) and any("Technology" in r["name"] for r in res)
    assert client.get("/api/geocode?q=qila").get_json()["results"][0]["name"] == "Qila Mubarak"
    assert client.get("/api/geocode?q=a").get_json()["results"] == []


def test_reverse_geocode(client):
    assert "Mock Street" in client.get("/api/reverse?lat=30.33&lng=76.38").get_json()["label"]


def test_navigate_returns_real_alternatives_with_turn_by_turn(client):
    data = nav(client).get_json()
    assert data["source"] == "osrm" and len(data["routes"]) >= 2 and data["data"]["lighting"] is True
    r = data["routes"][0]
    assert r["steps"][0]["text"].startswith("Head") and r["steps"][-1]["text"] == "You have arrived"
    assert r["segments"] and {"coords", "level", "risk"} <= set(r["segments"][0])
    assert 0 <= r["score"] <= 100


def test_safest_prefers_the_lit_road_with_shops_at_night(client):
    data = nav(client, night=1).get_json()
    by_id = {r["id"]: r for r in data["routes"]}
    safest, fastest = by_id[data["safest_id"]], by_id[data["fastest_id"]]
    assert data["diverges"] and safest["id"] != fastest["id"]
    assert safest["score"] > fastest["score"] and safest["distance"] >= fastest["distance"]
    assert any("Lit along" in h for h in safest["highlights"])


def test_community_reports_change_the_ranking(client):
    before = nav(client).get_json()
    safest_before = before["safest_id"]
    route = {r["id"]: r for r in before["routes"]}[safest_before]
    mid = route["coords"][len(route["coords"]) // 2]
    for _ in range(3):
        res = client.post("/api/reports", data={"lat": mid[0], "lng": mid[1], "categories": "Past incident"})
        assert res.status_code == 201 and res.get_json()["new_risk"] is None  # far from the demo roads
    after = nav(client).get_json()
    assert after["safest_id"] != safest_before
    assert any("community report" in h for r in after["routes"] for h in r["highlights"])


def test_reports_far_from_demo_roads_leave_them_untouched(client):
    before = client.get("/api/heatmap").get_json()
    client.post("/api/reports", data={"lat": 30.3300, "lng": 76.3800, "categories": "Poor lighting"})
    assert client.get("/api/heatmap").get_json() == before


def test_night_is_riskier_than_day(client):
    day, night = nav(client, 0).get_json(), nav(client, 1).get_json()
    assert max(r["avg_risk"] for r in night["routes"]) > max(r["avg_risk"] for r in day["routes"])


def test_validation(client):
    assert client.get("/api/navigate?from=abc&to=1,2").status_code == 400
    assert client.get(f"/api/navigate?from={A}&to={A}").status_code == 400


def test_falls_back_to_demo_roads_when_routing_is_down(client, monkeypatch):
    monkeypatch.setenv("OSRM_URL", "http://127.0.0.1:9")  # nothing listens here
    providers.clear_cache()
    data = nav(client, 1, "30.3545,76.3640", "30.3610,76.3700").get_json()
    assert data["source"] == "demo-graph" and data["routes"] and "offline" in data["notice"] and data["detail"]
    far = nav(client, 1, A, B)
    assert far.status_code == 503


def test_status_check_reports_each_service(client):
    services = client.get("/api/status?check=1").get_json()["services"]
    assert all(services[k]["ok"] for k in ("geocoding", "routing", "lighting_data"))
