import { useEffect, useRef, useState } from "react";
import * as api from "../api.js";
import Icon from "./Icon.jsx";

/**
 * A search box with suggestions. Typing asks the backend (OpenStreetMap search biased to `near`);
 * focusing an empty box offers `extras` such as "My location" and the standard campus places.
 * Remount it with a new `key` to change the text from outside.
 */
export default function SearchField({ placeholder, initial = "", dot, extras = [], nearLat, nearLng, onPick, onClear, label }) {
  const [text, setText] = useState(initial);
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  const root = useRef(null);

  useEffect(() => {
    const q = text.trim();
    if (!open || q.length < 2) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      setBusy(true);
      api.geocode(q, nearLat == null ? null : { lat: nearLat, lng: nearLng })
        .then((r) => { if (mine === seq.current) { setResults(r.results); setError(r.error ? "Place search is offline right now" : ""); } })
        .catch((e) => { if (mine === seq.current) setError(e.message); })
        .finally(() => { if (mine === seq.current) setBusy(false); });
    }, 300);
    return () => clearTimeout(timer);
  }, [text, open, nearLat, nearLng]);

  useEffect(() => {
    const close = (e) => { if (root.current && !root.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const typed = text.trim().length >= 2;
  const items = typed ? results : extras;
  const pick = (item) => { setText(item.name); setOpen(false); onPick(item); };

  return (
    <div className="field" ref={root}>
      <span className={`field-dot dot-${dot}`} />
      <input aria-label={label || placeholder} placeholder={placeholder} value={text} autoComplete="off"
        onFocus={(e) => { setOpen(true); e.target.select(); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); if (e.target.value.trim().length < 2) setResults([]); }}
        onKeyDown={(e) => { if (e.key === "Enter" && items[0]) pick(items[0]); if (e.key === "Escape") setOpen(false); }} />
      {busy && <span className="spinner" aria-label="Searching" />}
      {text && !busy && (
        <button type="button" className="field-clear" aria-label="Clear" onClick={() => { setText(""); setResults([]); onClear?.(); }}>
          <Icon name="close" size={16} />
        </button>
      )}
      {open && (items.length > 0 || error || (typed && !busy)) && (
        <ul className="suggest" role="listbox">
          {!typed && <li className="suggest-head">Suggestions</li>}
          {items.map((it, i) => (
            <li key={`${it.id}-${i}`}>
              <button type="button" role="option" onClick={() => pick(it)}>
                <span className={`suggest-ico ${it.special ? "special" : ""}`}><Icon name={it.special ? "locate" : "pin"} size={16} /></span>
                <span className="suggest-text"><strong>{it.name}</strong><small>{it.special ? it.label : it.label?.replace(it.name, "").replace(/^, /, "") || it.kind}</small></span>
              </button>
            </li>
          ))}
          {typed && !busy && items.length === 0 && !error && <li className="suggest-empty">No places found. Try a different spelling.</li>}
          {error && <li className="suggest-empty warn">{error}</li>}
        </ul>
      )}
    </div>
  );
}
