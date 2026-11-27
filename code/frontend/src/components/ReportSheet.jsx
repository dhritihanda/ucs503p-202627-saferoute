import { useEffect, useState } from "react";
import * as api from "../api.js";
import Icon from "./Icon.jsx";

const ISSUES = [
  ["Poor lighting", "💡"], ["Isolated area", "🌑"], ["Past incident", "⚠️"], ["Construction", "🚧"], ["Stray animals", "🐕"],
];

/** Report a problem at the centre of the map (the crosshair), like dropping a pin. */
export default function ReportSheet({ center, getCenter, onClose, onDone }) {
  const [label, setLabel] = useState("");
  const [issues, setIssues] = useState([]);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!center) return;
    let alive = true;
    const t = setTimeout(() => api.reverse(center.lat, center.lng).then((r) => alive && setLabel(r.label)).catch(() => {}), 400);
    return () => { alive = false; clearTimeout(t); };
  }, [center]);

  const toggle = (name) => setIssues((cur) => (cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]));

  const submit = async () => {
    const c = getCenter();
    if (!c) return;
    if (!issues.length && !note.trim()) return setError("Pick at least one issue or describe what you saw.");
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("lat", c.lat);
      form.append("lng", c.lng);
      form.append("categories", issues.join(", "));
      form.append("description", note);
      if (photo) form.append("photo", photo);
      await api.postReport(form);
      setSent(true);
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sheet" aria-label="Report a safety problem">
      <header className="sheet-head">
        <div><p className="eyebrow">Community safety</p><h2>Report a problem</h2></div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </header>
      {sent ? (
        <div className="sent">
          <span className="sent-ico"><Icon name="check" size={26} /></span>
          <strong>Thank you. Your report is on the map.</strong>
          <p>Routes that pass near this spot now take it into account, and it fades gradually over the coming weeks.</p>
          <button className="primary" onClick={onClose}>Done</button>
        </div>
      ) : (
        <>
          <div className="loc-line"><Icon name="pin" size={18} /><span><b>Move the map</b> so the pin is on the spot.<small>{label || "Finding address…"}</small></span></div>
          <div className="issue-grid">
            {ISSUES.map(([name, emoji]) => (
              <button key={name} className={`issue ${issues.includes(name) ? "on" : ""}`} aria-pressed={issues.includes(name)} onClick={() => toggle(name)}>
                <span>{emoji}</span>{name}
              </button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything else people should know? (optional)" aria-label="Details" />
          <label className="file"><Icon name="camera" size={18} />{photo ? photo.name : "Add a photo (optional)"}
            <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0] ?? null)} />
          </label>
          {error && <p className="alert danger"><Icon name="warning" size={18} />{error}</p>}
          <button className="primary" onClick={submit} disabled={busy}>{busy ? "Submitting…" : "Submit report"}</button>
        </>
      )}
    </section>
  );
}
