import { useState } from "react";
import Icon, { maneuverIcon } from "./Icon.jsx";
import SafetyRing, { LEVEL_TEXT, levelColor } from "./SafetyRing.jsx";
import PlaceInput from "./PlaceInput.jsx";
import { clock, fmtDist, fmtMinutes } from "../lib/geo.js";

const MODES = [["foot", "walk", "Walk"], ["bike", "bike", "Cycle"], ["car", "car", "Drive"]];

// The road that most of the route follows: "via Mall Road".
const mainRoad = (route) => {
  const by = {};
  route.steps.forEach((s) => { if (s.street) by[s.street] = (by[s.street] || 0) + s.meters; });
  return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0];
};

function RouteCard({ r, selected, fastest, onSelect }) {
  const diff = Math.round((r.seconds - fastest.seconds) / 60);
  const road = mainRoad(r);
  return (
    <button type="button" className={`route-card ${selected ? "selected" : ""}`} onClick={() => onSelect(r.id)} aria-pressed={selected}>
      <SafetyRing score={r.safety_score} level={r.level} />
      <div className="route-card-body">
        <div className="route-card-top">
          <strong>{fmtMinutes(r.seconds)}</strong>
          {r.tags.map((t) => <span key={t} className={`tag tag-${t.toLowerCase()}`}>{t}</span>)}
          {!r.tags.length && <span className="tag">Alternative</span>}
        </div>
        <p>{fmtDist(r.meters)}{road ? `, via ${road}` : ""}</p>
        <p className="route-card-meta" style={{ color: levelColor(r.level) }}>
          {LEVEL_TEXT[r.level]}
          {r.cautions.length > 0 && <span className="muted"> &nbsp;{r.cautions.length} caution {r.cautions.length === 1 ? "spot" : "spots"}</span>}
        </p>
      </div>
      {diff !== 0 && r.id !== fastest.id && <span className="route-diff">+{diff} min</span>}
    </button>
  );
}

export default function RoutePanel({
  origin, dest, onOrigin, onDest, onSwap, mode, onMode, night, onNight, data, loading, error, selectedId, onSelect,
  onStart, onShare, onClose, quick, near, actionsFor, onReport, onSos,
}) {
  const [showSteps, setShowSteps] = useState(false);
  const routes = data?.routes;
  const sel = routes?.find((r) => r.id === selectedId) ?? routes?.[0];
  const fastest = routes?.find((r) => r.id === data?.fastest_id) ?? sel;
  const arrive = sel ? clock(new Date(Date.now() + sel.seconds * 1000)) : "";

  return (
    <div className="route-panel">
      <div className="fields">
        <div className="fields-rail" aria-hidden="true"><i className="rail-dot" /><i className="rail-line" /><Icon name="pin" size={16} className="rail-pin" /></div>
        <div className="fields-inputs">
          <PlaceInput value={origin} placeholder="Choose start" onPick={onOrigin} quick={quick} near={near} actions={actionsFor("origin")} />
          <PlaceInput value={dest} placeholder="Choose destination" onPick={onDest} quick={quick} near={near} actions={actionsFor("dest")} />
        </div>
        <button type="button" className="icon-btn" onClick={onSwap} aria-label="Swap start and destination" title="Swap"><Icon name="swap" size={18} /></button>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Clear directions" title="Close"><Icon name="close" size={18} /></button>
      </div>

      <div className="modes" role="tablist" aria-label="Travel mode">
        {MODES.map(([id, icon, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "on" : ""} onClick={() => onMode(id)}>
            <Icon name={icon} size={18} />{label}
          </button>
        ))}
        <div className="time-toggle" role="group" aria-label="Time of day">
          <button type="button" className={!night ? "on" : ""} onClick={() => onNight(false)} aria-pressed={!night}><Icon name="sun" size={15} />Day</button>
          <button type="button" className={night ? "on" : ""} onClick={() => onNight(true)} aria-pressed={night}><Icon name="moon" size={15} />Night</button>
        </div>
      </div>

      {!origin && <p className="hint">Choose where you are starting from. Tap <b>Your location</b> or pick a point on the map.</p>}
      {origin && dest && loading && (
        <div className="skeleton" aria-live="polite">
          <div /><div /><div />
          <p>Finding routes and checking lighting, shops and reports along the way…</p>
        </div>
      )}
      {error && !loading && <p className="banner-error">{error}</p>}
      {data?.source === "estimate" && !loading && (
        <p className="banner-warn">The routing service could not be reached, so this is a straight-line estimate. Check your internet connection and try again.</p>
      )}

      {routes && !loading && sel && (
        <>
          <div className="route-list" role="list">
            {routes.map((r) => <RouteCard key={r.id} r={r} fastest={fastest} selected={r.id === sel.id} onSelect={onSelect} />)}
          </div>
          {!data.diverges && routes.length > 0 && <p className="hint">The fastest way is also the safest one found for this trip.</p>}

          <section className="detail">
            <h3>Why this score</h3>
            <div className="facts">
              <div><strong>{sel.stats.lit_pct}%</strong><span>of the way near mapped lighting</span></div>
              <div><strong>{sel.stats.busy_pct}%</strong><span>passes shops or busy places</span></div>
              <div><strong>{sel.stats.help_points}</strong><span>police or hospitals within 250 m</span></div>
              <div><strong>{sel.stats.reports}</strong><span>community reports nearby</span></div>
            </div>
            {!data.data.map_data && <p className="hint">Street and shop data is still loading for this area, so the score leans on the time of day and community reports.</p>}
            {sel.cautions.map((c) => (
              <div key={c.start_m} className="caution-row"><Icon name="alert" size={16} /><span><b>{fmtDist(c.start_m)}</b> from the start: {c.note.toLowerCase()}</span></div>
            ))}
          </section>

          <button type="button" className="linklike" onClick={() => setShowSteps(!showSteps)} aria-expanded={showSteps}>
            <Icon name={showSteps ? "up" : "down"} size={16} />{showSteps ? "Hide steps" : `Show ${sel.steps.length} steps`}
          </button>
          {showSteps && (
            <ol className="steps">
              {sel.steps.map((s, i) => (
                <li key={i}>
                  <span className="step-icon"><Icon name={maneuverIcon(s)} size={18} /></span>
                  <div>
                    <strong>{s.text}</strong>
                    <p>{s.meters ? `${fmtDist(s.meters)}` : ""}{s.meters && s.note ? ", " : ""}{s.note?.toLowerCase()}</p>
                  </div>
                  <i className={`dot dot-${s.level}`} title={LEVEL_TEXT[s.level]} />
                </li>
              ))}
            </ol>
          )}

          <div className="cta-row">
            <button type="button" className="btn primary" onClick={onStart}>
              <Icon name="navigate" size={18} />Start
            </button>
            <button type="button" className="btn" onClick={onShare}><Icon name="share" size={18} />Share trip</button>
          </div>
          <p className="arrive">Arrive about {arrive}. Ends at {dest?.name}.</p>
        </>
      )}

      <div className="quick-actions">
        <button type="button" className="btn ghost" onClick={onReport}><Icon name="flag" size={17} />Report an issue</button>
        <button type="button" className="btn ghost danger-text" onClick={onSos}><Icon name="alert" size={17} />SOS</button>
      </div>
    </div>
  );
}
