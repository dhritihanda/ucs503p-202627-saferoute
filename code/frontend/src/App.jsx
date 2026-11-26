import { useEffect, useRef, useState } from "react";
import "./App.css";
import "./live.css";
import * as api from "./api.js";
import { ISSUE_ICONS } from "./icons.jsx";
import MapView from "./MapView.jsx";
import Tracker from "./Tracker.jsx";

const ISSUES = ["Poor lighting", "Isolated area", "Past incident", "Construction", "Stray animals"];
const HOLD_MS = 3000;
const NO_HEAT = [];

const levelOf = (r) => (r < 0.3 ? "safe" : r < 0.6 ? "mixed" : "risk");
const LEVEL_TEXT = { safe: "Low risk", mixed: "Moderate", risk: "High risk" };
const LEVEL_COLOR = { safe: "var(--safe)", mixed: "var(--caution)", risk: "var(--danger)" };
const isNightNow = () => {
  const h = new Date().getHours();
  return h >= 19 || h < 6;
};
const scoreOf = (avgRisk) => Math.round((1 - avgRisk) * 100);
const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

// Ask the browser for GPS, but fall back to a chosen point (works indoors / on desktop / in demos).
const getPosition = (fallback, useGps) =>
  new Promise((resolve) => {
    if (!useGps || !navigator.geolocation) return resolve(fallback);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(fallback),
      { timeout: 4000, maximumAge: 30000 }
    );
  });

function Header({ onHome }) {
  return (
    <header className="topbar">
      <div className="brand" onClick={onHome}>
        <div className="brand-mark"><span>SR</span></div>
        <span className="brand-name">SafeRoute</span>
      </div>
    </header>
  );
}

function BackButton({ onClick }) {
  return (
    <button className="back-button" onClick={onClick}>
      <svg viewBox="0 0 20 20" fill="none" width="14" height="14">
        <path d="M12.5 4 6.5 10l6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Back to map
    </button>
  );
}

/* ------------------------------ HOME ------------------------------ */
function Home({ go, onReset }) {
  const [places, setPlaces] = useState([]);
  const [placesError, setPlacesError] = useState("");
  const [fromId, setFromId] = useState(null);
  const [toId, setToId] = useState(null);
  const [night, setNight] = useState(isNightNow);
  const [routeType, setRouteType] = useState("safest");
  const [view, setView] = useState("route");
  const [step, setStep] = useState(0);
  const [routeState, setRouteState] = useState({ key: "", data: null, error: "" });
  const [heatState, setHeatState] = useState({ key: "", heat: [], reports: [] });

  useEffect(() => {
    api.getPlaces().then(setPlaces).catch((e) => setPlacesError(e.message));
  }, []);

  const from = fromId ?? places[0]?.id;
  const to = toId ?? places[places.length - 1]?.id;
  const same = Boolean(from) && from === to;

  const routeKey = `${from}|${to}|${night}`;
  useEffect(() => {
    if (!from || !to || from === to) return;
    let alive = true;
    api.getRoute(from, to, night)
      .then((data) => alive && setRouteState({ key: routeKey, data, error: "" }))
      .catch((e) => alive && setRouteState({ key: routeKey, data: null, error: e.message }));
    return () => { alive = false; };
  }, [from, to, night, routeKey]);

  const heatKey = String(night);
  useEffect(() => {
    let alive = true;
    Promise.all([api.getHeatmap(night), api.getReports()])
      .then(([heat, reports]) => alive && setHeatState({ key: heatKey, heat, reports }))
      .catch(() => {});
    return () => { alive = false; };
  }, [night, heatKey]);

  const loading = Boolean(from) && !same && routeState.key !== routeKey;
  const route = !same && routeState.key === routeKey ? routeState.data : null;
  const routeError = same ? "Choose two different places." : routeState.key === routeKey ? routeState.error : "";
  const sel = route?.[routeType];
  const level = sel ? levelOf(sel.avg_risk) : "safe";
  const placeName = (id) => places.find((p) => p.id === id)?.name ?? "";
  const extra = route && routeType === "safest" ? route.safest.meters - route.fastest.meters : 0;
  const currentStep = sel ? sel.steps[Math.min(step, sel.steps.length - 1)] : null;
  const highlights = sel ? [...new Set(sel.steps.map((s) => s.note))].slice(0, 3) : [];

  const swap = () => { setFromId(to); setToId(from); setStep(0); };
  const pick = (setter) => (e) => { setter(e.target.value); setStep(0); };

  return (
    <div className="app">
      <Header onHome={() => {}} />
      <main className="page">
        {placesError && (
          <div className="banner-error">
            Cannot reach the backend ({placesError}). Start it with <code>python app.py</code> inside <code>code/backend</code>.
          </div>
        )}

        <section className="navigation-section">
          <div className="location-card">
            <div className="location-row">
              <span className="dot from-dot"></span>
              <div className="location-text">
                <small>From</small>
                <select className="place-select" value={from ?? ""} onChange={pick(setFromId)} aria-label="From">
                  {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
            <div className="location-line"></div>
            <div className="location-row">
              <span className="dot to-dot"></span>
              <div className="location-text">
                <small>To</small>
                <select className="place-select" value={to ?? ""} onChange={pick(setToId)} aria-label="To">
                  {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
            <button className="swap-btn" onClick={swap} aria-label="Swap start and destination" title="Swap">⇅</button>
          </div>

          <div className="route-toggle">
            <button className={routeType === "fastest" ? "active" : ""} onClick={() => setRouteType("fastest")}>
              <svg viewBox="0 0 16 16" fill="none" width="13" height="13">
                <path d="M2 8.5h7M6 4.5l4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Fastest
            </button>
            <button className={routeType === "safest" ? "active" : ""} onClick={() => setRouteType("safest")}>
              <svg viewBox="0 0 16 16" fill="none" width="13" height="13">
                <path d="M8 1.5 13 3.4v3.9c0 3.5-2.1 5.9-5 6.7-2.9-.8-5-3.2-5-6.7V3.4L8 1.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              Safest
            </button>
          </div>
        </section>

        <section className="status-row">
          <div className="safe-status">
            <span className="status-dot" style={{ background: LEVEL_COLOR[level] }}></span>
            <strong>
              {loading ? "Finding routes…"
                : routeError ? routeError
                : routeType === "fastest" ? "Fastest route"
                : route?.diverges ? "Safer route found" : "Safest route is also the fastest"}
            </strong>
          </div>

          <button className={`night-toggle ${night ? "on" : ""}`} onClick={() => setNight(!night)} title="Night raises risk on every road">
            {night ? "🌙 Night mode on" : "☀️ Day mode"}
          </button>

          {sel && (
            <span className="route-time">
              {sel.minutes} min · {km(sel.meters)}
              {routeType === "safest" && route.diverges ? ` · +${extra} m vs fastest` : ""}
            </span>
          )}

          {sel && (
            <div className="safety-score-chip">
              <span className="safety-score-value">{scoreOf(sel.avg_risk)}</span>
              <span className="safety-score-meta">
                <small>Safety score</small>
                <strong style={{ color: LEVEL_COLOR[level] }}>{LEVEL_TEXT[level]}</strong>
              </span>
            </div>
          )}
        </section>

        <div className="view-tabs">
          <button className={view === "route" ? "active" : ""} onClick={() => setView("route")}>Route</button>
          <button className={view === "heatmap" ? "active" : ""} onClick={() => setView("heatmap")}>Safety heatmap</button>
        </div>

        <section className="map-layout">
          <MapView
            mode={view}
            routes={route}
            routeType={routeType}
            heat={heatState.key === heatKey ? heatState.heat : NO_HEAT}
            reports={heatState.reports}
            places={places}
            from={from}
            to={to}
          >
            {view === "route" && sel && (
              <>
                <div className="map-status">
                  <span className="map-status-dot"></span>
                  {routeType === "safest" ? "Safest route" : "Fastest route"}
                </div>
                <div className="map-route-card">
                  <div className="map-route-card-top">
                    <span className="map-route-score">{scoreOf(sel.avg_risk)}</span>
                    <div>
                      <strong>Safety score</strong>
                      <span className="risk-pill" style={{ color: LEVEL_COLOR[level] }}>{LEVEL_TEXT[level]}</span>
                    </div>
                  </div>
                  <ul className="map-route-checklist">
                    {highlights.map((h) => <li key={h}>{h}</li>)}
                  </ul>
                  <div className="map-route-card-bottom">
                    <span>{sel.minutes} min</span>
                    <span>{km(sel.meters)}</span>
                  </div>
                </div>
              </>
            )}
            {view === "heatmap" && (
              <div className="heatmap-legend">
                <strong>Safety level{night ? " (night)" : ""}</strong>
                <div className="legend-row"><span className="legend-dot dot-low"></span>Low risk</div>
                <div className="legend-row"><span className="legend-dot dot-mid"></span>Moderate</div>
                <div className="legend-row"><span className="legend-dot dot-high"></span>High risk</div>
                <small>{heatState.reports.length} community reports</small>
              </div>
            )}
          </MapView>

          <aside className="directions">
            <div className="directions-header">
              <div>
                <small>{sel ? `Step ${Math.min(step, sel.steps.length - 1) + 1} of ${sel.steps.length}` : "Directions"}</small>
                <h2>{currentStep ? currentStep.text : loading ? "Loading…" : "No route"}</h2>
              </div>
              <span className="turn-icon">
                <svg viewBox="0 0 24 24" fill="none" width="22" height="22">
                  <path d="M12 19V5M12 5l-6 6M12 5l6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </div>

            {currentStep && (
              <div className="distance">
                <strong>{currentStep.meters} m</strong>
                <span>·</span>
                <span>about {currentStep.minutes} min</span>
              </div>
            )}

            <div className="directions-list">
              {sel?.steps.map((s, i) => (
                <div key={i} className={`direction-item ${i === step ? "current" : ""}`} onClick={() => setStep(i)} style={{ cursor: "pointer" }}>
                  <span>{i + 1}</span>
                  <div>
                    <strong>{s.text}</strong>
                    <p>
                      {s.meters} m to {s.to} · {s.note}{" "}
                      <em className={`risk-tag ${s.level}`}>{LEVEL_TEXT[s.level]}</em>
                    </p>
                  </div>
                </div>
              ))}
              {sel && (
                <div className="direction-item">
                  <span>{sel.steps.length + 1}</span>
                  <div><strong>Arrive</strong><p>{placeName(to)}</p></div>
                </div>
              )}
              {!sel && !loading && routeError && <p className="section-hint">{routeError}</p>}
            </div>
          </aside>
        </section>

        <div className="action-buttons">
          <button className="report-button" onClick={() => go("report", { from, places })}>
            <svg viewBox="0 0 18 18" fill="none" width="15" height="15">
              <path d="M3 2v14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M3 3h9.5l-1.6 2.6L12.5 8H3" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            Report
          </button>
          <button className="sos-floating" onClick={() => go("sos", { from, places })}>
            <span className="sos-floating-pulse"></span>
            SOS
          </button>
        </div>

        <button className="demo-reset" onClick={onReset}>Reset demo data</button>
      </main>
    </div>
  );
}

/* ------------------------------ REPORT ------------------------------ */
function Report({ ctx, back }) {
  const { places = [], from } = ctx;
  const [placeId, setPlaceId] = useState(from ?? places[0]?.id ?? "");
  const [issues, setIssues] = useState([]);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  const place = places.find((p) => p.id === placeId);
  const toggle = (issue) =>
    setIssues((cur) => (cur.includes(issue) ? cur.filter((i) => i !== issue) : [...cur, issue]));

  const submit = async () => {
    if (!place) return setError("Choose where you noticed this.");
    if (!issues.length && !note.trim()) return setError("Select an issue or describe what you saw.");
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("lat", place.lat);
      form.append("lng", place.lng);
      form.append("categories", issues.join(", "));
      form.append("description", note);
      if (photo) form.append("photo", photo);
      setDone(await api.postReport(form));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <Header onHome={back} />
      <main className="page report-page">
        <BackButton onClick={back} />
        <div className="report-header">
          <p className="eyebrow">Community safety</p>
          <h1>Report this stretch</h1>
          <p>Help improve SafeRoute for everyone.</p>
        </div>

        <div className="report-card">
          {done ? (
            <div className="success-card">
              <strong>Thanks, your report is live.</strong>
              <p>
                Risk on <b>{done.segment}</b> is now <b>{done.new_risk}</b>. Routes and the heatmap already use it.
              </p>
              <button className="primary-button" onClick={back}>See updated routes</button>
            </div>
          ) : (
            <>
              <div className="location-box">
                <span className="location-icon">
                  <svg viewBox="0 0 20 20" fill="none" width="18" height="18">
                    <path d="M10 18s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10Z" stroke="currentColor" strokeWidth="1.6" />
                    <circle cx="10" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </span>
                <div>
                  <small>Where did you notice this?</small>
                  <select className="place-select" value={placeId} onChange={(e) => setPlaceId(e.target.value)} aria-label="Report location">
                    {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="section">
                <label>What did you notice?</label>
                <p className="section-hint">Select all issues you noticed</p>
                <div className="issue-grid">
                  {ISSUES.map((issue) => (
                    <button key={issue} className={`issue-button ${issues.includes(issue) ? "selected" : ""}`} onClick={() => toggle(issue)}>
                      <span className="issue-icon">{ISSUE_ICONS[issue]}</span>
                      {issue}
                      {issues.includes(issue) && (
                        <span className="issue-check">
                          <svg viewBox="0 0 16 16" fill="none" width="12" height="12">
                            <path d="M3.5 8.3 6.4 11l6-6.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="section">
                <label htmlFor="note">Additional details</label>
                <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="Describe what you saw, when, and anything nearby users should know." />
              </div>

              <div className="section">
                <label htmlFor="photo">Photo (optional)</label>
                <input id="photo" className="file-input" type="file" accept="image/*"
                  onChange={(e) => setPhoto(e.target.files[0] ?? null)} />
              </div>

              {error && <p className="banner-error">{error}</p>}
              <button className="primary-button" onClick={submit} disabled={busy}>
                {busy ? "Submitting…" : "Submit report"}
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/* ------------------------------ SOS ------------------------------ */
function Sos({ ctx, back }) {
  const { places = [], from } = ctx;
  const start = places.find((p) => p.id === from) ?? places[0];
  const fallback = start ? { lat: start.lat, lng: start.lng } : { lat: 30.3545, lng: 76.364 };

  const [contacts, setContacts] = useState([]);
  const [contactId, setContactId] = useState(null);
  const [useGps, setUseGps] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sos, setSos] = useState(null);
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState("");
  const holdRef = useRef(null);

  useEffect(() => {
    api.getContacts().then((list) => {
      setContacts(list);
      setContactId((cur) => cur ?? list[0]?.id ?? null);
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { api.getStatus().then(setStatus).catch(() => {}); }, []);

  useEffect(() => () => clearInterval(holdRef.current), []);

  // while an alert is active, keep sending the latest location every 5 s
  useEffect(() => {
    if (!sos) return;
    const t = setInterval(async () => {
      const pos = await getPosition(fallback, useGps);
      api.updateSos(sos.id, pos.lat, pos.lng).catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [sos, useGps, fallback.lat, fallback.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const contact = contacts.find((c) => c.id === contactId);

  const activate = async () => {
    if (!contact) return setError("Add an emergency contact first.");
    setBusy(true);
    setError("");
    try {
      const pos = await getPosition(fallback, useGps);
      setSos(await api.startSos({ contact_id: contact.id, lat: pos.lat, lng: pos.lng }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const stopHold = () => {
    clearInterval(holdRef.current);
    holdRef.current = null;
    setProgress(0);
  };
  const startHold = () => {
    if (sos || busy || holdRef.current) return;
    const t0 = Date.now();
    holdRef.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / HOLD_MS);
      setProgress(p);
      if (p >= 1) {
        stopHold();
        activate();
      }
    }, 50);
  };

  const cancel = async () => {
    if (sos) await api.endSos(sos.id).catch(() => {});
    setSos(null);
  };

  const sendTest = async () => {
    setNotice("Sending test message…");
    try {
      const r = await api.testSms(contact.id);
      setNotice(r.delivery === "twilio" ? `Test SMS sent to ${contact.name}.`
        : r.delivery === "failed" ? `Test SMS failed: ${r.error}`
        : "SMS is in simulated mode: the test message was printed in the backend terminal.");
    } catch (e) {
      setNotice(e.message);
    }
  };

  const saveContact = async () => {
    try {
      const list = await api.addContact(form.name, form.phone);
      setContacts(list);
      setContactId(list[list.length - 1].id);
      setForm({ name: "", phone: "" });
      setAdding(false);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="app app-sos">
      <Header onHome={back} />
      <main className="page sos-page">
        <BackButton onClick={async () => { await cancel(); back(); }} />
        <div className="sos-header">
          <div className="sos-symbol">
            <span className="sos-symbol-ring ring-1"></span>
            <span className="sos-symbol-ring ring-2"></span>
            <span className="sos-symbol-core">SOS</span>
          </div>
          <p className="eyebrow">Emergency assistance</p>
          <h1>{sos ? "Alert sent" : "Need help?"}</h1>
          <p>{sos ? `${sos.notified} has your live location.` : "Your location can be shared with your emergency contact."}</p>
        </div>

        <div className="sos-card">
          {sos ? (
            <div className="sos-active">
              {sos.delivery === "twilio" && <p>An SMS with your live link was sent to <b>{sos.notified}</b>.</p>}
              {sos.delivery === "failed" && <p className="banner-error">The SMS could not be sent to <b>{sos.notified}</b>. Check the backend terminal and share the link below yourself.</p>}
              {(sos.delivery === "simulated" || !sos.delivery) && <p><b>{sos.notified}</b> was notified (SMS is simulated: the message is printed in the backend terminal. Add Twilio keys to send real SMS).</p>}
              <p>Live tracking link:</p>
              <a href={sos.link} target="_blank" rel="noreferrer">{sos.url || window.location.origin + sos.link}</a>
              <button className="cancel-button" onClick={cancel}>I'm safe — end alert</button>
            </div>
          ) : (
            <>
              <div className="sos-step"><span>01</span><div><strong>Hold the SOS button</strong><p>Hold for 3 seconds to activate.</p></div></div>
              <div className="sos-step"><span>02</span><div><strong>Location is shared</strong><p>Your current location is sent to your contact.</p></div></div>
              <div className="sos-step"><span>03</span><div><strong>Stand down</strong><p>You can cancel the alert if help is no longer needed.</p></div></div>

              <div className="emergency-contact">
                <div className="emergency-contact-info">
                  <small>Emergency contact</small>
                  {contacts.length > 1 ? (
                    <select className="place-select" value={contactId ?? ""} onChange={(e) => setContactId(Number(e.target.value))}>
                      {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  ) : (
                    <strong>{contact ? contact.name : "None yet"}</strong>
                  )}
                  <span className="emergency-contact-number">{contact ? contact.phone : "Add a contact below"}</span>
                </div>
                <span className="location-ready">
                  <span className="location-ready-dot"></span>
                  Location ready to share
                </span>
              </div>

              {status && (
                <p className="sms-status">
                  SMS mode: <b>{status.sms === "twilio" ? "real (Twilio)" : "simulated"}</b>
                  {status.sms === "twilio" && status.public_url_is_local && " · the link uses localhost, so other phones cannot open it (set PUBLIC_URL)"}
                  {contact && <button className="link-button" onClick={sendTest}>Send test SMS</button>}
                </p>
              )}
              {notice && <p className="section-hint">{notice}</p>}

              <label className="gps-check">
                <input type="checkbox" checked={useGps} onChange={(e) => setUseGps(e.target.checked)} />
                Use device GPS (off: uses your selected start point)
              </label>

              {adding ? (
                <div className="contact-form">
                  <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  <button className="primary-button" onClick={saveContact}>Save contact</button>
                </div>
              ) : (
                <button className="link-button" onClick={() => setAdding(true)}>＋ Add emergency contact</button>
              )}

              {error && <p className="banner-error">{error}</p>}

              <button className="sos-button" disabled={busy}
                onPointerDown={startHold} onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold}
                onContextMenu={(e) => e.preventDefault()}>
                <span>{busy ? "Sending…" : "Hold to activate SOS"}</span>
                <small>Hold for 3 seconds</small>
                <i className="hold-bar" style={{ width: `${progress * 100}%` }}></i>
              </button>
              <button className="cancel-button" onClick={back}>Cancel</button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/* ------------------------------ ROOT ------------------------------ */
function MainApp() {
  const [screen, setScreen] = useState("home");
  const [ctx, setCtx] = useState({});
  const [homeKey, setHomeKey] = useState(0); // changing it remounts Home, which refetches everything

  const go = (name, context = {}) => { setCtx(context); setScreen(name); };
  const home = () => { setScreen("home"); setHomeKey((k) => k + 1); };
  const reset = async () => {
    try { await api.resetDemo(); } catch { /* backend offline: banner already explains */ }
    setHomeKey((k) => k + 1);
  };

  if (screen === "report") return <Report ctx={ctx} back={home} />;
  if (screen === "sos") return <Sos ctx={ctx} back={home} />;
  return <Home key={homeKey} go={go} onReset={reset} />;
}

export default function App() {
  const m = window.location.pathname.match(/^\/track\/([A-Za-z0-9_-]+)/);
  return m ? <Tracker id={m[1]} /> : <MainApp />;
}
