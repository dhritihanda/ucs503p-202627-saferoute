import { useState } from "react";
import * as api from "../api.js";
import Icon, { ISSUES, ISSUE_ICONS } from "./Icon.jsx";
import PlaceInput from "./PlaceInput.jsx";

export default function ReportPanel({ loc, onLoc, actions, quick, near, onBack, onDone }) {
  const [issues, setIssues] = useState([]);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const toggle = (i) => setIssues((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));

  const submit = async () => {
    if (!loc) return setError("Choose where you noticed this: search, use your location, or tap the map.");
    if (!issues.length && !note.trim()) return setError("Select an issue or describe what you saw.");
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("lat", loc.lat);
      form.append("lng", loc.lng);
      form.append("categories", issues.join(", "));
      form.append("description", note);
      form.append("place", loc.name || "");
      if (photo) form.append("photo", photo);
      setDone(await api.postReport(form));
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-page">
      <button type="button" className="back" onClick={onBack}><Icon name="back" size={16} />Back to map</button>
      <h2>Report a safety issue</h2>
      <p className="lead">Your report changes the safety score of routes through this area for everyone, and fades over time.</p>

      {done ? (
        <div className="success">
          <span className="success-icon"><Icon name="check" size={26} strokeWidth={2.4} /></span>
          <strong>Thanks, your report is live.</strong>
          <p>The area around <b>{done.segment}</b> now scores a risk of <b>{done.new_risk}</b>. Routes and the heatmap already use it.</p>
          <button type="button" className="btn primary" onClick={onBack}>Back to routes</button>
        </div>
      ) : (
        <>
          <label className="label">Where did you notice this?</label>
          <PlaceInput value={loc} placeholder="Search a place or tap the map" onPick={onLoc} quick={quick} near={near} actions={actions} />

          <label className="label">What did you notice?</label>
          <div className="issue-grid">
            {ISSUES.map((i) => (
              <button key={i} type="button" className={`issue ${issues.includes(i) ? "on" : ""}`} onClick={() => toggle(i)} aria-pressed={issues.includes(i)}>
                <Icon name={ISSUE_ICONS[i]} size={19} />{i}
                {issues.includes(i) && <Icon name="check" size={15} strokeWidth={2.6} className="issue-check" />}
              </button>
            ))}
          </div>

          <label className="label" htmlFor="note">Details (optional)</label>
          <textarea id="note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="What did you see, and at what time? Anything that helps the next person." />

          <label className="label" htmlFor="photo">Photo (optional)</label>
          <label className="file" htmlFor="photo"><Icon name="image" size={18} />{photo ? photo.name : "Add a photo"}</label>
          <input id="photo" className="sr-only" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0] ?? null)} />

          {error && <p className="banner-error">{error}</p>}
          <button type="button" className="btn primary wide" onClick={submit} disabled={busy}>{busy ? "Submitting…" : "Submit report"}</button>
        </>
      )}
    </div>
  );
}
