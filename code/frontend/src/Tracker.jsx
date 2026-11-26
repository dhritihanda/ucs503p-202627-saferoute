import { useEffect, useState } from "react";
import * as api from "./api.js";
import MapView from "./MapView.jsx";

// Page opened from the SOS link (/track/<id>): shows the sender's live location.
export default function Tracker({ id }) {
  const [state, setState] = useState({ data: null, error: "" });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    let es = null;
    let poll = null;
    const apply = (data) => alive && setState({ data, error: "" });
    // safety net for browsers without EventSource or when the stream drops
    const startPolling = () => {
      if (poll) return;
      const load = () =>
        api.getSos(id).then(apply).catch((e) => alive && setState((s) => ({ ...s, error: e.message })));
      load();
      poll = setInterval(load, 3000);
    };

    if ("EventSource" in window) {
      es = new EventSource(`/api/sos/${id}/stream`); // real-time push from the server
      es.onmessage = (e) => {
        const data = JSON.parse(e.data);
        apply(data);
        if (data.active === 0) es.close(); // alert ended: nothing more will arrive
      };
      es.addEventListener("gone", () => {
        es.close();
        if (alive) setState({ data: null, error: "This alert does not exist." });
      });
      es.onerror = startPolling;
    } else {
      startPolling();
    }
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      if (es) es.close();
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [id]);

  const { data, error } = state;
  const active = data && data.active === 1;
  const ago = data ? Math.max(0, Math.round(now / 1000 - data.updated)) : 0;

  return (
    <div className="app app-sos">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><span>SR</span></div>
          <span className="brand-name">SafeRoute</span>
        </div>
      </header>
      <main className="page tracker-page">
        <div className="tracker-head">
          <p className="eyebrow">Live location</p>
          <h1>{!data ? "Looking for this alert…" : active ? "Someone needs help" : "Alert ended"}</h1>
          {data && (
            <p>
              {active ? "Live" : "Ended"} · updated {ago}s ago · {data.lat.toFixed(5)}, {data.lng.toFixed(5)}
            </p>
          )}
          {error && <p className="banner-error">{error}</p>}
        </div>
        {data && (
          <MapView
            mode="pin"
            pin={{ lat: data.lat, lng: data.lng, active }}
          />
        )}
      </main>
    </div>
  );
}
