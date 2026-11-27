import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api.js";
import Icon from "./Icon.jsx";
import ScoreRing from "./ScoreRing.jsx";
import {
  WALK_M_PER_S, bearing, cumulative, etaClock, fmtDistance, fmtMinutes, maneuverIcon, pointAt, project,
  riskAhead, stepMarks, upcoming,
} from "../lib/nav.js";

/**
 * Full-screen turn-by-turn navigation. The position comes either from the device GPS or from a
 * "demo walk" that moves along the route, so it can be shown on a laptop that is standing still.
 */
export default function NavView({ route, destination, night, startMode, onProgress, onExit, onReroute }) {
  const coords = route.coords;
  const cum = useMemo(() => cumulative(coords), [coords]);
  const total = cum[cum.length - 1];
  const marks = useMemo(() => stepMarks(route.steps, coords, cum), [route.steps, coords, cum]);

  const [sim, setSim] = useState(startMode === "sim");
  const [speed, setSpeed] = useState(10);
  const [voice, setVoice] = useState(false);
  const [msg, setMsg] = useState("");
  const [pos, setPos] = useState({ along: 0, point: coords[0], heading: 0 });
  const offCount = useRef(0);
  const rerouting = useRef(false);
  const spoken = useRef(new Set());

  const remaining = Math.max(0, total - pos.along);
  const arrived = remaining < 15;
  const next = upcoming(marks, pos.along);
  const nextIdx = marks.indexOf(next);
  const following = marks[nextIdx + 1];
  const toNext = Math.max(0, next.along - pos.along);
  const minutes = Math.max(1, Math.round(remaining / (WALK_M_PER_S * 60)));
  const warn = arrived ? null : riskAhead(route.risk_points, coords, cum, pos.along, 150);

  // demo walk: advance along the route twice a second
  useEffect(() => {
    if (!sim || arrived) return;
    const id = setInterval(() => {
      setPos((prev) => {
        const along = Math.min(total, prev.along + WALK_M_PER_S * speed * 0.5);
        const point = pointAt(coords, cum, along);
        return { along, point, heading: bearing(point, pointAt(coords, cum, Math.min(total, along + 8))) };
      });
    }, 500);
    return () => clearInterval(id);
  }, [sim, arrived, speed, total, coords, cum]);

  // live GPS, with re-routing when the walker leaves the route
  useEffect(() => {
    if (sim || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const here = [p.coords.latitude, p.coords.longitude];
        const pr = project(coords, cum, here);
        if (pr.dist > 50) {
          offCount.current += 1;
          if (offCount.current >= 3 && !rerouting.current) {
            rerouting.current = true;
            setMsg("You left the route. Finding a new way…");
            api.navigate({ lat: here[0], lng: here[1] }, destination, night)
              .then((d) => onReroute(d, { lat: here[0], lng: here[1] }))
              .catch(() => setMsg("Could not find a new route"))
              .finally(() => { rerouting.current = false; offCount.current = 0; });
          }
        } else {
          offCount.current = 0;
        }
        setPos((prev) => ({ along: pr.along, point: pr.dist > 50 ? here : pr.point,
          heading: p.coords.heading ?? bearing(prev.point, here) }));
      },
      () => setMsg("GPS is not available. Switch to Demo walk."),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [sim, coords, cum, destination, night, onReroute]);

  // tell the map where the walker is and what has been walked
  const passed = useMemo(() => {
    const out = coords.filter((_, i) => cum[i] <= pos.along);
    out.push(pos.point);
    return out;
  }, [coords, cum, pos]);
  useEffect(() => { onProgress({ point: pos.point, heading: pos.heading, passed }); }, [pos, passed, onProgress]);

  // spoken guidance (browser speech synthesis), each prompt only once
  useEffect(() => {
    if (!voice || !("speechSynthesis" in window)) return;
    const say = (key, text) => {
      if (spoken.current.has(key)) return;
      spoken.current.add(key);
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    };
    if (toNext < 40) say(`${nextIdx}-near`, next.text);
    else if (toNext < 160) say(`${nextIdx}-far`, `In ${Math.round(toNext / 10) * 10} metres, ${next.text}`);
    if (warn) say(`risk-${warn.reason}-${warn.meters}`, `Caution. ${warn.reason} ahead.`);
  }, [voice, next, nextIdx, toNext, warn]);

  return (
    <>
      <div className="nav-top">
        <div className="nav-banner">
          <div className="nav-ico"><Icon name={arrived ? "arrive" : maneuverIcon(next)} size={38} stroke={2.4} /></div>
          <div className="nav-text">
            <span className="nav-dist">{arrived ? "You're here" : fmtDistance(toNext)}</span>
            <strong>{arrived ? `Arrived at ${destination.name}` : next.text}</strong>
          </div>
        </div>
        {following && !arrived && <div className="nav-then">Then: {following.text}</div>}
        {warn && (
          <div className="nav-warn" role="alert">
            <Icon name="warning" size={18} />
            <span><b>{warn.reason}</b> in {fmtDistance(warn.distance)}. Stay alert and keep to lit, busy areas.</span>
          </div>
        )}
        {msg && <div className="nav-msg">{msg}</div>}
      </div>

      <div className="nav-bottom">
        <div className="nav-stats">
          <ScoreRing score={route.score} level={route.level} size={46} />
          <div><strong>{etaClock(minutes)}</strong><small>arrival</small></div>
          <div><strong>{fmtMinutes(minutes)}</strong><small>left</small></div>
          <div><strong>{fmtDistance(remaining)}</strong><small>to go</small></div>
        </div>
        {arrived ? (
          <div className="arrived-bar"><span>You have reached your destination safely.</span><button className="exit" onClick={onExit}>Done</button></div>
        ) : (
          <div className="nav-tools">
            <div className="seg" role="group" aria-label="Position source">
              <button className={!sim ? "on" : ""} onClick={() => { setSim(false); setMsg(""); }}>GPS</button>
              <button className={sim ? "on" : ""} onClick={() => setSim(true)}>Demo walk</button>
            </div>
            {sim && (
              <div className="seg" role="group" aria-label="Demo speed">
                {[1, 10, 30, 60].map((s) => <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>{s}×</button>)}
              </div>
            )}
            <button className="ctl" aria-label={voice ? "Turn voice off" : "Turn voice on"} aria-pressed={voice} onClick={() => setVoice(!voice)}>
              <Icon name={voice ? "volume" : "mute"} />
            </button>
            <button className="exit" onClick={onExit}>Exit</button>
          </div>
        )}
      </div>
    </>
  );
}
