import { useState } from "react";
import Icon from "./Icon.jsx";

const BASES = [["streets", "Streets"], ["satellite", "Satellite"], ["terrain", "Terrain"]];

export default function MapControls({ base, onBase, heat, onHeat, night, onNight, onZoomIn, onZoomOut, onLocate, locating }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="map-controls">
      <div className="control-group">
        <button className="ctl" aria-label="Map layers" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="layers" /></button>
        {open && (
          <div className="layer-pop" role="menu">
            <p>Map style</p>
            <div className="seg">
              {BASES.map(([id, name]) => (
                <button key={id} className={base === id ? "on" : ""} onClick={() => onBase(id)}>{name}</button>
              ))}
            </div>
            <label className="switch-row">
              <span><strong>Safety layer</strong><small>Community reports and risk zones</small></span>
              <input type="checkbox" checked={heat} onChange={(e) => onHeat(e.target.checked)} />
            </label>
          </div>
        )}
      </div>
      <button className={`ctl wide ${night ? "dark" : ""}`} aria-pressed={night} onClick={onNight}
        title="Safety is scored differently after dark">
        <Icon name={night ? "moon" : "sun"} size={18} />
        <span>{night ? "Night" : "Day"}</span>
      </button>
      <div className="ctl-stack">
        <button className="ctl" aria-label="Zoom in" onClick={onZoomIn}><Icon name="plus" /></button>
        <button className="ctl" aria-label="Zoom out" onClick={onZoomOut}><Icon name="minus" /></button>
      </div>
      <button className="ctl" aria-label="Show my location" onClick={onLocate} disabled={locating}>
        <Icon name="locate" />
      </button>
    </div>
  );
}
