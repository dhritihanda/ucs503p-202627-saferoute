import { useEffect, useRef, useState } from "react";
import * as api from "../api.js";
import Icon, { KIND_ICON } from "./Icon.jsx";
import { loadRecents, saveRecent } from "../lib/store.js";

/**
 * A search box with live suggestions, like the one in Google Maps.
 *  value    the chosen place (shown when you are not typing)
 *  quick    landmark shortcuts shown on focus (and matched while typing, even before they have coordinates)
 *  actions  extra rows such as "Your location" and "Choose on map"
 */
export default function PlaceInput({ value, placeholder, onPick, quick = [], actions = [], near, tone = "field", autoFocus = false, label }) {
  const [draft, setDraft] = useState(null);       // null = not typing
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const inputRef = useRef(null);

  const typing = draft !== null;
  const q = (draft || "").trim();

  useEffect(() => {
    if (q.length < 2) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await api.geocode(q, near);
        if (id === seq.current) { setResults(r); setNote(r.length ? "" : "No matches. Try a landmark, a road or a sector name."); }
      } catch (e) {
        if (id === seq.current) { setResults([]); setNote(e.message); }
      } finally {
        if (id === seq.current) setBusy(false);
      }
    }, 260);
    return () => clearTimeout(t);
  }, [q, near]);

  const lower = q.toLowerCase();
  const matchingQuick = q.length >= 2 ? quick.filter((p) => p.name.toLowerCase().includes(lower)) : [];
  const rows = q.length >= 2
    ? [...matchingQuick.map((p) => ({ ...p, kindIcon: KIND_ICON(p.category) })), ...results.filter((r) => !matchingQuick.some((p) => p.name === r.name))]
    : [];
  const recents = typing && q.length < 2 || !typing ? loadRecents() : [];

  const finish = (place) => {
    saveRecent(place);
    setDraft(null);
    setResults([]);
    inputRef.current?.blur();
    onPick(place);
  };

  const choose = async (p) => {
    if (p.lat != null) return finish({ name: p.name, subtitle: p.subtitle || "", lat: p.lat, lng: p.lng, kind: p.kind || p.category || "place" });
    setBusy(true);
    try {  // a landmark whose position is looked up on OpenStreetMap the first time it is used
      const [hit] = await api.geocode(p.query, near, 1);
      if (!hit) { setNote(`Could not find "${p.name}" on the map. Try searching for it.`); return; }
      finish({ name: p.name, subtitle: hit.subtitle || "Patiala", lat: hit.lat, lng: hit.lng, kind: p.category });
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e) => {
    if (e.key === "Escape") { setDraft(null); inputRef.current?.blur(); }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    if (e.key === "Enter" && rows[Math.max(active, 0)]) { e.preventDefault(); choose(rows[Math.max(active, 0)]); }
  };

  const shown = typing ? draft : value?.name ?? "";
  return (
    <div className={`place-input ${tone}`}>
      <div className="place-input-box">
        {label}
        <input
          ref={inputRef} value={shown} placeholder={placeholder} autoFocus={autoFocus} autoComplete="off" spellCheck="false"
          aria-label={placeholder} role="combobox" aria-expanded={typing}
          onFocus={(e) => { setDraft(""); setActive(-1); e.target.select?.(); }}
          onBlur={() => setDraft(null)}
          onChange={(e) => { setDraft(e.target.value); setActive(-1); }}
          onKeyDown={onKey}
        />
        {busy ? <span className="spinner" aria-label="Searching" /> : value && !typing && <Icon name="search" size={16} className="faint" />}
      </div>

      {typing && (
        <div className="suggest" onPointerDown={(e) => e.preventDefault()} role="listbox">
          {q.length < 2 && actions.map((a) => (
            <button key={a.label} type="button" className="suggest-row action" onClick={() => { setDraft(null); inputRef.current?.blur(); a.run(); }}>
              <span className="suggest-icon accent"><Icon name={a.icon} size={18} /></span>
              <span className="suggest-text"><strong>{a.label}</strong>{a.hint && <small>{a.hint}</small>}</span>
            </button>
          ))}
          {q.length < 2 && recents.length > 0 && <p className="suggest-head">Recent</p>}
          {q.length < 2 && recents.map((p) => (
            <button key={p.name + p.lat} type="button" className="suggest-row" onClick={() => choose(p)}>
              <span className="suggest-icon"><Icon name="history" size={18} /></span>
              <span className="suggest-text"><strong>{p.name}</strong><small>{p.subtitle}</small></span>
            </button>
          ))}
          {q.length < 2 && quick.length > 0 && <p className="suggest-head">Popular in Patiala</p>}
          {q.length < 2 && quick.slice(0, 7).map((p) => (
            <button key={p.id} type="button" className="suggest-row" onClick={() => choose(p)}>
              <span className="suggest-icon"><Icon name={KIND_ICON(p.category)} size={18} /></span>
              <span className="suggest-text"><strong>{p.name}</strong><small>{p.category}</small></span>
            </button>
          ))}
          {rows.map((p) => (
            <button key={p.id} type="button" className="suggest-row" onClick={() => choose(p)}>
              <span className="suggest-icon"><Icon name={KIND_ICON(p.kind || p.category)} size={18} /></span>
              <span className="suggest-text"><strong>{p.name}</strong><small>{p.subtitle || p.category || ""}</small></span>
            </button>
          ))}
          {q.length >= 2 && !busy && !rows.length && <p className="suggest-empty">{note || "Searching…"}</p>}
          {q.length >= 2 && actions.filter((a) => a.icon === "pin").map((a) => (
            <button key={a.label} type="button" className="suggest-row action" onClick={() => { setDraft(null); inputRef.current?.blur(); a.run(); }}>
              <span className="suggest-icon accent"><Icon name={a.icon} size={18} /></span>
              <span className="suggest-text"><strong>{a.label}</strong></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
