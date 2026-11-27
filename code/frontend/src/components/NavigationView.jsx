import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api.js";
import Icon, { maneuverIcon } from "./Icon.jsx";
import HoldButton from "./HoldButton.jsx";
import SafetyRing, { LEVEL_TEXT, levelColor } from "./SafetyRing.jsx";
import { clock, cumulative, fmtDist, fmtMinutes, pointAt } from "../lib/geo.js";
import { navProgress, voicePrompt } from "../lib/nav.js";
import { speak, stopSpeaking, voiceSupported } from "../lib/voice.js";

const SPEED = { foot: 1.4, bike: 4.5, car: 9 };
const SIM_X = { foot: 8, bike: 4, car: 3 };

/**
 * Full-screen turn-by-turn. The map itself lives in App (it follows `pos`); this draws the controls on top.
 * `pos` comes from the phone's GPS or, when "Simulate" is on, from a walker moving along the route.
 */
export default function NavigationView({ route, dest, mode, gps, onPos, onExit, onReroute, onRecenter, following, rerouting }) {
  const cum = useMemo(() => cumulative(route.coords), [route]);
  const [sim, setSim] = useState(false);
  const [simAlong, setSimAlong] = useState(0);
  const [muted, setMuted] = useState(!voiceSupported());
  const [contacts, setContacts] = useState([]);
  const [trip, setTrip] = useState(null);       // shared journey
  const [alert, setAlert] = useState(null);     // SOS sent from here
  const [toast, setToast] = useState("");
  const [showSteps, setShowSteps] = useState(false);
  const hint = useRef(0);
  const said = useRef({});
  const off = useRef({ n: 0, last: 0 });
  const posRef = useRef(null);

  // where we are: simulated walker, real GPS, or (before GPS arrives) the start of the route
  const pos = useMemo(() => {
    if (sim) {
      const p = pointAt(route.coords, cum, simAlong);
      const ahead = pointAt(route.coords, cum, Math.min(cum[cum.length - 1], simAlong + 8));
      const heading = (Math.atan2((ahead[1] - p[1]) * Math.cos((p[0] * Math.PI) / 180), ahead[0] - p[0]) * 180) / Math.PI;
      return { lat: p[0], lng: p[1], heading: (heading + 360) % 360, accuracy: 5, simulated: true };
    }
    return gps ? { ...gps } : null;
  }, [sim, simAlong, gps, route, cum]);
  posRef.current = pos;

  const progress = useMemo(() => {
    const p = pos ? navProgress(route, cum, [pos.lat, pos.lng], hint.current) : navProgress(route, cum, route.coords[0], 0);
    hint.current = p.idx;
    return p;
  }, [pos, route, cum]);

  // tell App where the arrow is, and which part of the route is behind us
  useEffect(() => {
    onPos(pos ? { ...pos, heading: pos.heading ?? progress.heading } : null, progress);
  }, [pos, progress, onPos]);

  // simulation clock
  useEffect(() => {
    if (!sim) return;
    const t = setInterval(() => setSimAlong((a) => Math.min(cum[cum.length - 1], a + SPEED[mode] * SIM_X[mode] * 0.5)), 500);
    return () => clearInterval(t);
  }, [sim, mode, cum]);

  // spoken directions
  useEffect(() => {
    if (muted || !pos) return;
    const line = voicePrompt(progress, mode, said.current);
    if (line) speak(line);
  }, [progress, muted, mode, pos]);
  useEffect(() => () => stopSpeaking(), []);

  // off route for a while -> ask for a new route
  useEffect(() => {
    if (!pos || sim || progress.arrived) return;
    if (progress.offRoute > 50) {
      off.current.n += 1;
      if (off.current.n >= 3 && Date.now() - off.current.last > 15000) { off.current = { n: 0, last: Date.now() }; onReroute({ lat: pos.lat, lng: pos.lng }); }
    } else off.current.n = 0;
  }, [progress, pos, sim, onReroute]);

  useEffect(() => { api.getContacts().then(setContacts).catch(() => {}); }, []);

  // keep any shared trip / SOS up to date with the latest position
  const sessions = useRef([]);
  sessions.current = [trip?.id, alert?.id].filter(Boolean);
  useEffect(() => {
    const t = setInterval(() => {
      const p = posRef.current;
      if (p) sessions.current.forEach((id) => api.updateSos(id, p.lat, p.lng).catch(() => {}));
    }, 5000);
    return () => clearInterval(t);
  }, []);

  const here = () => posRef.current || { lat: route.coords[0][0], lng: route.coords[0][1] };
  const shareTrip = async () => {
    if (!contacts[0]) return setToast("Add an emergency contact first (open SOS).");
    try {
      const p = here();
      setTrip(await api.startSos({ contact_id: contacts[0].id, lat: p.lat, lng: p.lng, kind: "trip", label: dest.name }));
      setToast(`Trip shared with ${contacts[0].name}`);
    } catch (e) { setToast(e.message); }
  };
  const sendSos = async () => {
    if (!contacts[0]) return setToast("Add an emergency contact first (open SOS).");
    try {
      const p = here();
      setAlert(await api.startSos({ contact_id: contacts[0].id, lat: p.lat, lng: p.lng }));
    } catch (e) { setToast(e.message); }
  };
  const exit = useCallback(async () => {
    await Promise.all([trip?.id, alert?.id].filter(Boolean).map((id) => api.endSos(id).catch(() => {})));
    stopSpeaking();
    onExit();
  }, [trip, alert, onExit]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 4000); return () => clearTimeout(t); }, [toast]);

  const { next, toNext, remaining, remainingSec, caution, arrived, level, step } = progress;
  const banner = arrived ? { type: "arrive", text: `You have arrived at ${dest.name}` } : next || step;
  const eta = clock(new Date(Date.now() + remainingSec * 1000));
  const waiting = !pos && !sim;

  return (
    <div className="nav-ui">
      <header className="nav-banner" role="status" aria-live="polite">
        <span className="nav-icon"><Icon name={maneuverIcon(banner)} size={44} strokeWidth={2.2} /></span>
        <div>
          {!arrived && <strong className="nav-dist">{fmtDist(toNext)}</strong>}
          <p>{waiting ? "Waiting for your location…" : rerouting ? "Finding a new route…" : banner.text}</p>
          {!arrived && next?.street && <small>{next.street}</small>}
        </div>
      </header>

      {caution && !arrived && (
        <div className="nav-caution" role="alert">
          <Icon name="alert" size={18} />
          <span><b>{caution.inside ? "Caution here" : `Caution in ${fmtDist(caution.ahead)}`}</b>: {caution.note.toLowerCase()}. Stay alert or move to a busier road.</span>
        </div>
      )}

      <div className="nav-side">
        <button type="button" className={`round-btn ${!muted ? "on" : ""}`} onClick={() => { setMuted(!muted); stopSpeaking(); }} aria-label={muted ? "Turn voice on" : "Mute voice"} aria-pressed={!muted} disabled={!voiceSupported()}>
          <Icon name={muted ? "mute" : "volume"} size={20} />
        </button>
        <button type="button" className={`round-btn ${sim ? "on" : ""}`} onClick={() => { setSim(!sim); setSimAlong(progress.along); }} aria-label="Simulate the journey" aria-pressed={sim} title="Simulate the journey (for demos and indoors)">
          <Icon name="play" size={18} />
        </button>
        <button type="button" className="round-btn" onClick={shareTrip} aria-label="Share trip with my contact" disabled={!!trip}><Icon name="share" size={19} /></button>
        {!following && <button type="button" className="round-btn on" onClick={onRecenter} aria-label="Re-centre the map"><Icon name="locate" size={20} /></button>}
      </div>

      {toast && <div className="toast" role="status">{toast}</div>}
      {sim && <div className="sim-chip">Simulated journey, {SIM_X[mode]}x speed</div>}

      {(trip || alert) && (
        <div className="nav-share" role="status">
          {alert ? <><b>SOS sent to {alert.notified}.</b> They can see your live location.</> : <><b>Sharing your trip with {trip.notified}.</b> They get your live location until you finish.</>}
          {(alert || trip).delivery !== "twilio" && (
            <span className="nav-share-links">
              <a href={(alert || trip).sms_uri}>Send by SMS</a>
            </span>
          )}
        </div>
      )}

      {showSteps && (
        <div className="nav-steps" role="dialog" aria-label="All steps">
          <ol className="steps">
            {route.steps.map((s, i) => (
              <li key={i} className={i === progress.stepIndex ? "current" : i < progress.stepIndex ? "done" : ""}>
                <span className="step-icon"><Icon name={maneuverIcon(s)} size={18} /></span>
                <div><strong>{s.text}</strong><p>{s.meters ? fmtDist(s.meters) : ""}</p></div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <footer className="nav-bar">
        {arrived ? (
          <div className="nav-arrived">
            <div><strong>You have arrived</strong><p>{dest.name}</p></div>
            <button type="button" className="btn primary" onClick={exit}>Done</button>
          </div>
        ) : (
          <>
            <div className="nav-eta">
              <strong>{eta}</strong><span>arrival</span>
            </div>
            <div className="nav-eta"><strong>{fmtMinutes(remainingSec)}</strong><span>left</span></div>
            <div className="nav-eta"><strong>{fmtDist(remaining)}</strong><span>to go</span></div>
            <button type="button" className="nav-safe" onClick={() => setShowSteps(!showSteps)} aria-expanded={showSteps} title="Show all steps">
              <SafetyRing score={Math.round((1 - (step?.risk ?? route.avg_risk)) * 100)} level={level} size={44} />
              <span style={{ color: levelColor(level) }}>{LEVEL_TEXT[level]}</span>
            </button>
            <HoldButton className="nav-sos" onComplete={sendSos} ms={2000} disabled={!!alert}>{alert ? "SOS sent" : "SOS"}</HoldButton>
            <button type="button" className="btn end" onClick={exit}>End</button>
          </>
        )}
      </footer>
    </div>
  );
}
