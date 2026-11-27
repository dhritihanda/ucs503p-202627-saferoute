import { useEffect, useState } from "react";
import * as api from "./api.js";
import MapCanvas from "./components/MapCanvas.jsx";

// Page opened from the SOS text message (/track/<id>): shows the sender's live location.
export default function Tracker({ id }) {
  const [state, setState] = useState({ data: null, error: "" });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    let es = null;
    let poll = null;
    const apply = (data) => alive && setState({ data, error: "" });
    const startPolling = () => {  // safety net when the live stream is not available
      if (poll) return;
      const load = () => api.getSos(id).then(apply).catch((e) => alive && setState((s) => ({ ...s, error: e.message })));
      load();
      poll = setInterval(load, 3000);
    };
    if ("EventSource" in window) {
      es = new EventSource(`/api/sos/${id}/stream`);
      es.onmessage = (e) => {
        const data = JSON.parse(e.data);
        apply(data);
        if (data.active === 0) es.close();
      };
      es.addEventListener("gone", () => { es.close(); if (alive) setState({ data: null, error: "This alert does not exist." }); });
      es.onerror = startPolling;
    } else {
      startPolling();
    }
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; if (es) es.close(); clearInterval(poll); clearInterval(tick); };
  }, [id]);

  const { data, error } = state;
  const active = data && data.active === 1;
  const ago = data ? Math.max(0, Math.round(now / 1000 - data.updated)) : 0;

  return (
    <div className="shell tracker">
      <MapCanvas sos={data ? { lat: data.lat, lng: data.lng, active } : null}
        view={data ? { key: "first", center: [data.lat, data.lng], zoom: 17 } : null} />
      <div className="tracker-card">
        <div className="brand"><span className="brand-mark">SR</span><span className="brand-text"><strong>SafeRoute</strong><small>Live location</small></span></div>
        <h1 className={active ? "live" : ""}>{!data ? "Looking for this alert…" : active ? "Someone needs help" : "This alert has ended"}</h1>
        {data && (
          <p>
            {active && <span className="live-dot" />}
            {active ? "Live" : "Ended"} · updated {ago}s ago
            <small>{data.lat.toFixed(5)}, {data.lng.toFixed(5)}</small>
          </p>
        )}
        {error && <p className="alert danger">{error}</p>}
        {data && <a className="primary link" href={`https://www.google.com/maps?q=${data.lat},${data.lng}`} target="_blank" rel="noreferrer">Open in a maps app</a>}
      </div>
    </div>
  );
}
