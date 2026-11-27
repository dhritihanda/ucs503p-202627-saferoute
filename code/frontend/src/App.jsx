import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./maps.css";
import * as api from "./api.js";
import Icon from "./components/Icon.jsx";
import MapCanvas from "./components/MapCanvas.jsx";
import MapControls from "./components/MapControls.jsx";
import NavView from "./components/NavView.jsx";
import Planner from "./components/Planner.jsx";
import ReportSheet from "./components/ReportSheet.jsx";
import SosSheet from "./components/SosSheet.jsx";
import Tracker from "./Tracker.jsx";
import { boundsOf } from "./lib/nav.js";

const PATIALA = { lat: 30.3398, lng: 76.3869 };
const isNightNow = () => { const h = new Date().getHours(); return h >= 19 || h < 6; };
const keyOf = (o, d, night, refresh) => (o && d ? `${o.lat},${o.lng}|${d.lat},${d.lng}|${night}|${refresh}` : "");
const wide = () => window.innerWidth >= 900;

function ServicesDialog({ onClose }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  useEffect(() => {
    api.getServices().then((data) => setState({ loading: false, data, error: "" }))
      .catch((e) => setState({ loading: false, data: null, error: e.message }));
  }, []);
  const names = { geocoding: "Place search", routing: "Walking routes", lighting_data: "Street-lighting data" };
  return (
    <div className="dialog-back" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label="Service check" onClick={(e) => e.stopPropagation()}>
        <h2>Service check</h2>
        {state.loading && <p>Testing the services from your backend…</p>}
        {state.error && <p className="alert danger">{state.error}</p>}
        {state.data && (
          <>
            <ul className="svc">
              {Object.entries(state.data.services || {}).map(([k, v]) => (
                <li key={k} className={v.ok ? "ok" : "bad"}>
                  <Icon name={v.ok ? "check" : "warning"} size={18} />
                  <span><b>{names[k] || k}</b><small>{v.ok ? `working, ${v.ms} ms` : v.error}</small></span>
                </li>
              ))}
              <li className={state.data.sms === "twilio" ? "ok" : "mid"}>
                <Icon name={state.data.sms === "twilio" ? "check" : "info"} size={18} />
                <span><b>SOS text messages</b><small>{state.data.sms === "twilio" ? "real SMS through Twilio" : "simulated (add Twilio keys for real SMS)"}</small></span>
              </li>
            </ul>
            <p className="fine">If a service fails, the app still works: routes fall back to the offline campus demo network.</p>
          </>
        )}
        <button className="primary small" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function Main() {
  const mapRef = useRef(null);
  const have = useRef("");
  const toastTimer = useRef(null);

  const [places, setPlaces] = useState([]);
  const [origin, setOrigin] = useState(null);
  const [dest, setDest] = useState(null);
  const [me, setMe] = useState(null);
  const [locating, setLocating] = useState(false);
  const [night, setNight] = useState(isNightNow);
  const [refresh, setRefresh] = useState(0);
  const [plan, setPlan] = useState({ key: "", data: null, error: "" });
  const [selectedId, setSelectedId] = useState(null);
  const [pin, setPin] = useState(null);
  const [base, setBase] = useState("streets");
  const [heatOn, setHeatOn] = useState(false);
  const [risk, setRisk] = useState(null);
  const [center, setCenter] = useState(PATIALA);
  const [mode, setMode] = useState("explore");
  const [nav, setNav] = useState({ key: 0, sim: true });
  const [progress, setProgress] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState("");
  const [dialog, setDialog] = useState(false);

  const flash = useCallback((text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  }, []);

  useEffect(() => { api.getPlaces().then(setPlaces).catch(() => flash("Cannot reach the backend. Start it with python app.py")); }, [flash]);

  // routes between the two chosen points
  const planKey = keyOf(origin, dest, night, refresh);
  useEffect(() => {
    if (!planKey || have.current === planKey) return;
    let alive = true;
    api.navigate(origin, dest, night)
      .then((data) => { if (alive) { have.current = planKey; setSelectedId(null); setPlan({ key: planKey, data, error: "" }); } })
      .catch((e) => alive && setPlan({ key: planKey, data: null, error: e.message }));
    return () => { alive = false; };
  }, [planKey, origin, dest, night]);

  const ready = planKey && plan.key === planKey;
  const loading = Boolean(planKey) && !ready;
  const routes = ready ? plan.data?.routes ?? null : null;
  const selected = routes ? routes.find((r) => r.id === selectedId) || routes[0] : null;
  const error = ready ? plan.error : "";

  // community safety layer
  useEffect(() => {
    if (!heatOn) return;
    let alive = true;
    api.getRiskLayer(night).then((d) => alive && setRisk({
      zones: d.zones, reports: d.reports })).catch(() => {});
    return () => { alive = false; };
  }, [heatOn, night, refresh]);

  const view = useMemo(() => {
    const padding = wide() ? { topLeft: [440, 70], bottomRight: [90, 70] } : { topLeft: [30, 110], bottomRight: [30, 340] };
    if (routes) return { key: planKey, bounds: boundsOf(routes), padding };
    const p = dest || origin;
    return p ? { key: `pt:${p.lat},${p.lng}`, center: [p.lat, p.lng], zoom: 16 } : null;
  }, [routes, planKey, dest, origin]);

  const locate = (target) => {
    if (!navigator.geolocation) return flash("Location is not available in this browser.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
        const place = { id: "me", name: "My location", label: "Your current location", ...here, fromGps: true };
        setMe(here);
        setLocating(false);
        if (target === "origin") setOrigin(place);
        else if (target === "dest") setDest(place);
        else mapRef.current?.flyTo(here.lat, here.lng, 16);
      },
      () => { setLocating(false); flash("Could not get your location. Allow location access and try again."); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const dropPin = ({ lat, lng }) => {
    if (sheet === "report" || mode === "nav") return;
    setPin({ lat, lng, name: "Dropped pin", label: "Looking up the address…" });
    api.reverse(lat, lng)
      .then((r) => setPin((cur) => (cur && cur.lat === lat && cur.lng === lng ? { ...cur, name: r.name || "Dropped pin", label: r.label } : cur)))
      .catch(() => {});
  };
  const pinAs = (role) => {
    const place = { id: `pin-${pin.lat}`, name: pin.name === "Dropped pin" ? pin.label : pin.name, label: pin.label, lat: pin.lat, lng: pin.lng };
    if (role === "dest") setDest(place); else setOrigin(place);
    setPin(null);
  };

  const swap = () => { setOrigin(dest); setDest(origin); };
  const startNav = () => { setNav({ key: Date.now(), sim: !origin?.fromGps }); setProgress(null); setMode("nav"); setSheet(null); };
  const exitNav = () => { setMode("explore"); setProgress(null); };
  const onProgress = useCallback((p) => setProgress(p), []);

  const reroute = useCallback((data, here) => {
    const newOrigin = { id: "me", name: "My location", label: "Your current location", ...here, fromGps: true };
    const key = keyOf(newOrigin, dest, night, refresh);
    have.current = key;
    setOrigin(newOrigin);
    setSelectedId(null);
    setPlan({ key, data, error: "" });
    setNav((n) => ({ ...n, key: n.key + 1 }));
  }, [dest, night, refresh]);

  const afterReport = () => { setRefresh((n) => n + 1); };
  const sosFallback = useCallback(() => (me ? { lat: me.lat, lng: me.lng } : origin ? { lat: origin.lat, lng: origin.lng } : center), [me, origin, center]);

  const navigating = mode === "nav" && selected;
  const mapRoutes = routes ?? [];

  return (
    <div className={`shell ${navigating ? "is-nav" : ""} ${sheet ? "has-sheet" : ""}`}>
      <MapCanvas ref={mapRef} base={base} routes={mapRoutes} selectedId={selected?.id} onSelect={setSelectedId}
        origin={origin} dest={dest} me={me} pin={pin} heat={heatOn ? risk : null} view={navigating ? null : view}
        follow={navigating && progress ? { point: progress.point, heading: progress.heading } : null}
        passed={navigating ? progress?.passed : null} crosshair={sheet === "report" ? (wide() ? 0.28 : 0.24) : 0}
        onMapClick={dropPin} onMove={setCenter} />

      {!navigating && (
        <>
          <Planner hidden={Boolean(sheet)} origin={origin} dest={dest} places={places} nearLat={center.lat} nearLng={center.lng}
            onOrigin={setOrigin} onDest={setDest} onSwap={swap} onLocate={locate} locating={locating}
            pin={pin} onPinAs={pinAs} onPinClear={() => setPin(null)}
            routes={routes} loading={loading} error={error} notice={ready ? plan.data?.notice : ""} noticeDetail={ready ? plan.data?.detail : ""}
            safestId={ready ? plan.data?.safest_id : null} fastestId={ready ? plan.data?.fastest_id : null}
            selected={selected} onSelect={setSelectedId} onStart={startNav} night={night} dataInfo={ready ? plan.data?.data : null}
            onCheckServices={() => setDialog(true)} />
          <MapControls base={base} onBase={setBase} heat={heatOn} onHeat={setHeatOn} night={night} onNight={() => setNight(!night)}
            onZoomIn={() => mapRef.current?.zoomIn()} onZoomOut={() => mapRef.current?.zoomOut()} onLocate={() => locate()} locating={locating} />
          {!sheet && (
            <div className="fabs">
              <button className="fab report" onClick={() => setSheet("report")}><Icon name="flag" size={20} /><span>Report</span></button>
              <button className="fab sos" onClick={() => setSheet("sos")} aria-label="Emergency SOS"><span className="ring" />SOS</button>
            </div>
          )}
          {sheet === "report" && <ReportSheet center={center} getCenter={() => mapRef.current?.center()} onClose={() => setSheet(null)} onDone={afterReport} />}
          {sheet === "sos" && <SosSheet fallback={sosFallback} onClose={() => setSheet(null)} />}
        </>
      )}

      {navigating && (
        <NavView key={nav.key} route={selected} destination={dest} night={night} startMode={nav.sim ? "sim" : "gps"}
          onProgress={onProgress} onExit={exitNav} onReroute={reroute} />
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
      {dialog && <ServicesDialog onClose={() => setDialog(false)} />}
    </div>
  );
}

export default function App() {
  const m = window.location.pathname.match(/^\/track\/([A-Za-z0-9_-]+)/);
  return m ? <Tracker id={m[1]} /> : <Main />;
}
