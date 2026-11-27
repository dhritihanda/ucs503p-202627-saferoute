import { useEffect, useRef, useState } from "react";
import * as api from "../api.js";
import Icon from "./Icon.jsx";
import HoldButton from "./HoldButton.jsx";

export default function SosPanel({ position, onBack }) {
  const [contacts, setContacts] = useState([]);
  const [contactId, setContactId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sos, setSos] = useState(null);
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState("");
  const posRef = useRef(position);
  posRef.current = position;

  useEffect(() => {
    api.getContacts().then((list) => { setContacts(list); setContactId((c) => c ?? list[0]?.id ?? null); }).catch((e) => setError(e.message));
    api.getStatus().then(setStatus).catch(() => {});
  }, []);

  // while an alert is active, keep sending the latest location every 5 s
  useEffect(() => {
    if (!sos) return;
    const t = setInterval(() => { const p = posRef.current; if (p) api.updateSos(sos.id, p.lat, p.lng).catch(() => {}); }, 5000);
    return () => clearInterval(t);
  }, [sos]);

  const contact = contacts.find((c) => c.id === contactId);

  const activate = async () => {
    if (!contact) return setError("Add an emergency contact first.");
    setBusy(true); setError("");
    try { setSos(await api.startSos({ contact_id: contact.id, lat: position.lat, lng: position.lng })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const cancel = async () => { if (sos) await api.endSos(sos.id).catch(() => {}); setSos(null); };
  const sendTest = async () => {
    setNotice("Sending test message…");
    try {
      const r = await api.testSms(contact.id);
      setNotice(r.delivery === "twilio" ? `Test SMS sent to ${contact.name}.` : r.delivery === "failed" ? `Test SMS failed: ${r.error}` : "SMS is in simulated mode: the message was printed in the backend terminal.");
    } catch (e) { setNotice(e.message); }
  };
  const save = async () => {
    try {
      const list = await api.addContact(form.name, form.phone);
      setContacts(list); setContactId(list[list.length - 1].id); setForm({ name: "", phone: "" }); setAdding(false); setError("");
    } catch (e) { setError(e.message); }
  };
  const remove = async (id) => { const list = await api.deleteContact(id).catch(() => null); if (list) { setContacts(list); setContactId(list[0]?.id ?? null); } };

  return (
    <div className="sheet-page sos-page">
      <button type="button" className="back" onClick={async () => { await cancel(); onBack(); }}><Icon name="back" size={16} />Back to map</button>
      <div className="sos-head">
        <span className="sos-badge"><i /><b>SOS</b></span>
        <h2>{sos ? "Alert sent" : "Need help?"}</h2>
        <p className="lead">{sos ? `${sos.notified} has your live location.` : "Hold the button for 3 seconds. Your emergency contact gets a text with a live link to where you are."}</p>
      </div>

      {sos ? (
        <div className="sos-active">
          {sos.delivery === "twilio" && <p className="banner-ok">A text with your live link was sent to <b>{sos.notified}</b>.</p>}
          {sos.delivery === "failed" && <p className="banner-error">The automatic text could not be sent ({sos.error}). Tap Send by SMS so {sos.notified} still gets the message.</p>}
          {sos.delivery === "simulated" && <p className="banner-warn">Automatic SMS is not set up yet, so nothing was sent by the server. Tap Send by SMS to send it from your own phone.</p>}
          <div className="cta-row">
            <a className="btn primary" href={sos.sms_uri}><Icon name="sms" size={18} />Send by SMS</a>
          </div>
          <p className="muted">Live tracking link</p>
          <a className="track-link" href={sos.link} target="_blank" rel="noreferrer">{sos.url}</a>
          <button type="button" className="btn wide" onClick={cancel}>I'm safe, end the alert</button>
        </div>
      ) : (
        <>
          <div className="contact-card">
            <div>
              <small>Emergency contact</small>
              {contacts.length > 1
                ? <select value={contactId ?? ""} onChange={(e) => setContactId(Number(e.target.value))} aria-label="Emergency contact">{contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                : <strong>{contact ? contact.name : "None yet"}</strong>}
              <span>{contact ? contact.phone : "Add a contact below"}</span>
            </div>
            {contact && <button type="button" className="icon-btn" onClick={() => remove(contact.id)} aria-label={`Remove ${contact.name}`}><Icon name="trash" size={18} /></button>}
          </div>
          <p className="loc-line"><span className={`live-dot ${position.live ? "on" : ""}`} />{position.live ? "Using your live GPS location" : `Using ${position.name}. Allow location access on the map for live GPS.`}</p>

          {status && (
            <p className="sms-status">
              Automatic SMS: <b>{status.sms === "twilio" ? "on (Twilio)" : "off (simulated)"}</b>
              {status.sms === "twilio" && status.public_url_is_local && ". The link uses localhost, so other phones cannot open it (set PUBLIC_URL)."}
              {contact && <button type="button" className="linklike inline" onClick={sendTest}>Send test SMS</button>}
            </p>
          )}
          {notice && <p className="hint">{notice}</p>}

          {adding ? (
            <div className="contact-form">
              <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Contact name" />
              <input placeholder="Phone, for example 98765 43210" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} aria-label="Contact phone" />
              <div className="cta-row"><button type="button" className="btn primary" onClick={save}>Save contact</button><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button></div>
            </div>
          ) : (
            <button type="button" className="linklike" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add emergency contact</button>
          )}
          {error && <p className="banner-error">{error}</p>}
          {contact && (
            <div className="cta-row">
              <a className="btn" href={`sms:${contact.phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(`My location: https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`)}`}><Icon name="sms" size={18} />Share my location</a>
            </div>
          )}
          <HoldButton className="sos-hold" onComplete={activate} disabled={busy} hint="Hold for 3 seconds">{busy ? "Sending…" : "Hold to send SOS"}</HoldButton>
        </>
      )}
    </div>
  );
}
