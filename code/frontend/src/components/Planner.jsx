import SearchField from "./SearchField.jsx";
import ScoreRing from "./ScoreRing.jsx";
import Icon from "./Icon.jsx";
import { LEVEL_TEXT, etaClock, fmtDistance, fmtMinutes } from "../lib/nav.js";

const LABEL = { safest: "Safest", fastest: "Fastest", both: "Fastest & safest", alternative: "Alternative" };
const CONFIDENCE = {
  high: "Based on solid data", medium: "Partly based on data", low: "Estimate, little data here yet",
};

function RouteCard({ route, fastest, selected, onSelect }) {
  const extraMin = route.minutes - fastest.minutes;
  return (
    <button className={`route-card ${selected ? "selected" : ""}`} onClick={() => onSelect(route.id)} aria-pressed={selected}>
      <ScoreRing score={route.score} level={route.level} />
      <span className="rc-main">
        <span className="rc-top">
          <span className={`rc-tag tag-${route.label}`}>{LABEL[route.label]}</span>
          <span className="rc-time">{fmtMinutes(route.minutes)}</span>
        </span>
        <span className="rc-sub">
          {fmtDistance(route.distance)} · arrive {etaClock(route.minutes)}
          {route.label === "safest" && (
            <b className="rc-delta"> · safety +{route.score - fastest.score}{extraMin > 0 ? ` for +${extraMin} min` : ""}</b>
          )}
        </span>
        <span className="rc-note">{route.highlights[0]}</span>
      </span>
    </button>
  );
}

function ModeOption({ active, route, icon, title, onSelect }) {
  return (
    <button className={`mode ${active ? "on" : ""}`} aria-pressed={active} onClick={() => onSelect(route.id)}>
      <span className="mode-title"><Icon name={icon} size={17} />{title}</span>
      <span className="mode-sub">{fmtMinutes(route.minutes)} · safety {route.score}</span>
    </button>
  );
}

function ModeToggle({ routes, safestId, fastestId, selected, onSelect }) {
  const safest = routes.find((r) => r.id === safestId) || routes[0];
  const fastest = routes.find((r) => r.id === fastestId) || routes[0];
  const same = safest.id === fastest.id;
  return (
    <div className="mode-wrap">
      <div className="mode-toggle" role="group" aria-label="Route preference">
        <ModeOption active={same || selected?.id === safest.id} route={safest} icon="shield" title="Safest" onSelect={onSelect} />
        <ModeOption active={same || selected?.id === fastest.id} route={fastest} icon="navigate" title="Fastest" onSelect={onSelect} />
      </div>
      <p className="mode-note">
        {same ? "For this trip the fastest route is also the safest one, so there is nothing to trade off."
          : `Safest adds ${fmtDistance(Math.max(0, safest.distance - fastest.distance))} ${safest.minutes > fastest.minutes ? `(+${safest.minutes - fastest.minutes} min)` : "(about the same time)"} and scores ${safest.score - fastest.score} points higher.`}
      </p>
    </div>
  );
}

export default function Planner({
  hidden, origin, dest, places, nearLat, nearLng, onOrigin, onDest, onSwap, onLocate, locating,
  pin, onPinAs, onPinClear, routes, loading, error, notice, noticeDetail, safestId, fastestId, selected, onSelect, onStart, night, dataInfo, onCheckServices,
}) {
  const quick = places.slice(0, 8).map((p) => ({ id: `q-${p.id}`, name: p.name, label: "Campus & demo place", lat: p.lat, lng: p.lng, kind: "demo" }));
  const here = { id: "me", name: "My location", label: "Use your device location", special: true, here: true };
  const fastest = routes?.find((r) => r.label === "fastest" || r.label === "both");

  const choose = (setter) => (item) => (item.here ? onLocate(setter === onOrigin ? "origin" : "dest") : setter(item));
  const smartPick = (item) => (!dest ? onDest(item) : !origin ? onOrigin(item) : onDest(item));

  return (
    <aside className={`panel ${hidden ? "hidden" : ""}`} aria-label="Plan a route">
      <header className="brand">
        <span className="brand-mark">SR</span>
        <span className="brand-text"><strong>SafeRoute</strong><small>Walk the safer way</small></span>
        {locating && <span className="spinner" />}
      </header>

      <div className="fields">
        <SearchField key={`o-${origin?.lat}-${origin?.lng}`} dot="start" placeholder="Choose a starting point"
          initial={origin?.name || ""} extras={[here, ...quick]} nearLat={nearLat} nearLng={nearLng}
          onPick={choose(onOrigin)} onClear={() => onOrigin(null)} label="Starting point" />
        <SearchField key={`d-${dest?.lat}-${dest?.lng}`} dot="end" placeholder="Where to?"
          initial={dest?.name || ""} extras={[here, ...quick]} nearLat={nearLat} nearLng={nearLng}
          onPick={choose(onDest)} onClear={() => onDest(null)} label="Destination" />
        <button className="swap" aria-label="Swap start and destination" onClick={onSwap} disabled={!origin && !dest}>
          <Icon name="swap" size={18} />
        </button>
      </div>

      {pin && (
        <div className="pin-card">
          <Icon name="pin" />
          <div><strong>{pin.name}</strong><small>{pin.label}</small></div>
          <div className="pin-actions">
            <button onClick={() => onPinAs("dest")}>Directions to here</button>
            <button className="ghost" onClick={() => onPinAs("origin")}>Start here</button>
            <button className="icon-only" aria-label="Remove pin" onClick={onPinClear}><Icon name="close" size={16} /></button>
          </div>
        </div>
      )}

      {!routes && !loading && !error && (
        <section className="intro">
          <h2>{dest || origin ? "Now choose the other end" : "Where are you walking?"}</h2>
          <p>Search any place in Patiala, tap the map to drop a pin, or start with a standard place:</p>
          <div className="chips">
            {quick.map((q) => (
              <button key={q.id} className="chip" onClick={() => smartPick(q)}><Icon name="pin" size={14} />{q.name}</button>
            ))}
          </div>
          <div className="how">
            <strong><Icon name="shield" size={16} /> How safety is scored</strong>
            <ul>
              <li><b>Community reports</b> near your route, newer ones count more</li>
              <li><b>Street lighting and open shops</b> from OpenStreetMap, where mapped</li>
              <li><b>Time of day</b>: after dark everything is riskier, unlit streets much more</li>
            </ul>
          </div>
        </section>
      )}

      {loading && (
        <div className="skeletons" aria-busy="true" aria-label="Finding routes">
          {[0, 1].map((i) => <div key={i} className="skeleton" />)}
        </div>
      )}

      {error && !loading && <div className="alert danger"><Icon name="warning" size={18} /><span>{error}</span></div>}
      {notice && !loading && (
        <div className="alert info"><Icon name="info" size={18} />
          <span>{notice}{noticeDetail && <small className="why-not">Reason: {noticeDetail}</small>}</span>
        </div>
      )}

      {routes && !loading && (
        <section className="results">
          <ModeToggle routes={routes} safestId={safestId} fastestId={fastestId} selected={selected} onSelect={onSelect} />
          <h2>{routes.length > 1 ? `${routes.length} walking routes` : "Walking route"}</h2>
          <div className="route-list">
            {routes.map((r) => <RouteCard key={r.id} route={r} fastest={fastest || routes[0]} selected={selected?.id === r.id} onSelect={onSelect} />)}
          </div>

          {selected && (
            <div className="detail">
              <div className="detail-head">
                <strong>{LEVEL_TEXT[selected.level]} route</strong>
                <span className={`conf conf-${selected.confidence}`}>{CONFIDENCE[selected.confidence]}</span>
              </div>
              <ul className="why">
                {selected.highlights.map((h) => <li key={h}><Icon name="check" size={16} />{h}</li>)}
                {selected.risk_points.map((r, i) => (
                  <li key={i} className="bad"><Icon name="warning" size={16} />{r.reason} · {r.meters} m</li>
                ))}
              </ul>
              <button className="primary" onClick={onStart}><Icon name="navigate" size={18} /> Start navigation</button>
              <details className="steps">
                <summary>Directions · {selected.steps.length} steps <Icon name="chevronDown" size={16} /></summary>
                <ol>
                  {selected.steps.map((s, i) => (
                    <li key={i}><span>{s.text}</span>{s.distance > 0 && <small>{fmtDistance(s.distance)}</small>}</li>
                  ))}
                </ol>
              </details>
              <p className="fine">
                {night ? "Night scoring" : "Daytime scoring"}
                {dataInfo?.lighting ? " · street-lighting data used" : " · no lighting data for this area"}
                {` · ${dataInfo?.reports ?? 0} community report${dataInfo?.reports === 1 ? "" : "s"} on record`}
              </p>
            </div>
          )}
        </section>
      )}

      <footer className="panel-foot">
        <button className="linklike" onClick={onCheckServices}>Check services</button>
        <span>Map data © OpenStreetMap contributors</span>
      </footer>
    </aside>
  );
}
