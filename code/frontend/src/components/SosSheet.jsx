import { useEffect, useRef, useState } from "react";
import * as api from "../api.js";
import Icon from "./Icon.jsx";

const HOLD_MS = 3000;

const getPosition = (fallback, useGps) =>
  new Promise((resolve) => {
    if (!useGps || !navigator.geolocation) return resolve(fallback());
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(fallback()),
      { timeout: 4000, maximumAge: 30000 },
    );
  });

/** Emergency alert: hold the button for 3 seconds, the contact gets an SMS with a live tracking link. */
export default function SosSheet({ fallback, onClose }) {
  const [contacts, setContacts] = useState([]);
  const [contactId, setContactId] = useState(null);
  const [useGps, setUseGps] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sos, setSos] = useState(null);
  const [status, setStatus] = useState(null);
  const holdRef = useRef(null);

  useEffect(() => {
    api.getContacts().then((list) => { setContacts(list); setContactId((cur) => cur ?? list[0]?.id ?? null); }).catch((e) => setError(e.message));
    api.getStatus().then(setStatus).catch(() => {});
    return () => clearInterval(holdRef.current);
  }, []);

  // while an alert is active, keep sending the latest location
  useEffect(() => {
    if (!sos) return;
    const t = setInterval(async () => {
      const pos = await getPosition(fallback, useGps);
      api.updateSos(sos.id, pos.lat, pos.lng).catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [sos, useGps, fallback]);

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

  const stopHold = () => { clearInterval(holdRef.current); holdRef.current = null; setProgress(0); };
  const startHold = () => {
    if (sos || busy || holdRef.current) return;
    const t0 = Date.now();
    holdRef.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / HOLD_MS);
      setProgress(p);
      if (p >= 1) { stopHold(); activate(); }
    }, 50);
  };

  const end = async () => { if (sos) await api.endSos(sos.id).catch(() => {}); setSos(null); };
  const close = async () => { await end(); onClose(); };

  const saveContact = async () => {
    try {
      const list = await api.addContact(form.name, form.phone);
      setContacts(list);
      setContactId(list[list.length - 1].id);
      setForm({ name: "", phone: "" });
      setAdding(false);
      setError("");
    } catch (e) { setError(e.message); }
  };

  const sendTest = async () => {
    setNotice("Sending test message…");
    try {
      const r = await api.testSms(contact.id);
      setNotice(r.delivery === "twilio" ? `Test SMS sent to ${contact.name}.`
        : r.delivery === "failed" ? `Test SMS failed: ${r.error}`
        : "SMS is in simulated mode, so the message was printed in the backend terminal.");
    } catch (e) { setNotice(e.message); }
  };

  return (
    <section className="sheet sos" aria-label="Emergency SOS">
      <header className="sheet-head">
        <div><p className="eyebrow red">Emergency assistance</p><h2>{sos ? "Alert sent" : "Need help?"}</h2></div>
        <button className="icon-btn" aria-label="Close" onClick={close}><Icon name="close" /></button>
      </header>

      {sos ? (
        <div className="sos-live">
          <p><span className="live-dot" /> Sharing your live location with <b>{sos.notified}</b>.</p>
          {sos.delivery === "twilio" && <p className="alert ok"><Icon name="check" size={18} />An SMS with your tracking link was sent.</p>}
          {sos.delivery === "failed" && <p className="alert danger"><Icon name="warning" size={18} />The SMS could not be sent. Share the link below yourself.</p>}
          {(sos.delivery === "simulated" || !sos.delivery) && <p className="alert info"><Icon name="info" size={18} />SMS is simulated: the message is printed in the backend terminal.</p>}
          <a className="track-link" href={sos.link} target="_blank" rel="noreferrer">{sos.url || window.location.origin + sos.link}</a>
          <button className="ghost-btn" onClick={end}>I'm safe, end the alert</button>
        </div>
      ) : (
        <>
          <div className="contact-row">
            <span className="avatar"><Icon name="phone" size={18} /></span>
            <div className="grow">
              <small>Emergency contact</small>
              {contacts.length > 1 ? (
                <select value={contactId ?? ""} onChange={(e) => setContactId(Number(e.target.value))}>
                  {contacts.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
                </select>
              ) : (
                <strong>{contact ? `${contact.name} · ${contact.phone}` : "No contact yet"}</strong>
              )}
            </div>
            {contact && <button className="mini" onClick={sendTest}>Test SMS</button>}
          </div>
          {adding ? (
            <div className="add-contact">
              <input placeholder="Name" aria-label="Contact name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input placeholder="Phone, e.g. +91 98765 43210" aria-label="Contact phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <button className="primary small" onClick={saveContact}>Save contact</button>
            </div>
          ) : (
            <button className="linklike" onClick={() => setAdding(true)}>＋ Add emergency contact</button>
          )}
          {status && <p className="fine">SMS mode: <b>{status.sms === "twilio" ? "real (Twilio)" : "simulated"}</b>{status.sms === "twilio" && status.public_url_is_local ? " · links use localhost, so other phones cannot open them (set PUBLIC_URL)" : ""}</p>}
          {notice && <p className="fine">{notice}</p>}
          <label className="check"><input type="checkbox" checked={useGps} onChange={(e) => setUseGps(e.target.checked)} />Use my device location (otherwise the map centre)</label>
          {error && <p className="alert danger"><Icon name="warning" size={18} />{error}</p>}
          <button className="sos-hold" disabled={busy} onPointerDown={startHold} onPointerUp={stopHold} onPointerLeave={stopHold}
            onPointerCancel={stopHold} onContextMenu={(e) => e.preventDefault()}>
            <span>{busy ? "Sending…" : "Hold to send SOS"}</span><small>Hold for 3 seconds</small>
            <i style={{ width: `${progress * 100}%` }} />
          </button>
        </>
      )}
    </section>
  );
}
