import { useEffect, useImperativeHandle, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LEVEL_COLOR, levelOf } from "../lib/nav.js";

const BASES = {
  streets: {
    url: import.meta.env.VITE_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors", maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics", maxZoom: 19,
  },
  terrain: {
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", subdomains: "abc",
    attribution: "&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap", maxZoom: 17,
  },
};

const PATIALA = [30.3398, 76.3869];

// The point the user is looking at: the map centre, or the report pin that sits higher up (above the sheet).
function focusPoint(m, crossFraction) {
  if (!m) return null;
  if (!crossFraction) { const c = m.getCenter(); return { lat: c.lat, lng: c.lng }; }
  const size = m.getSize();
  const c = m.containerPointToLatLng([size.x / 2, size.y * crossFraction]);
  return { lat: c.lat, lng: c.lng };
}

const pin = (cls, html = "") =>
  L.divIcon({ className: "", html: `<div class="mk ${cls}">${html}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] });
const dest = () => L.divIcon({ className: "", html: '<div class="mk-dest"><span></span></div>', iconSize: [34, 44], iconAnchor: [17, 38] });

// Text from users is added with textContent so it can never inject HTML into a popup.
function reportPopup(r) {
  const box = document.createElement("div");
  box.className = "popup";
  const add = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    box.appendChild(el);
  };
  add("strong", r.categories || "Community report");
  if (r.description) add("p", r.description);
  if (r.photo) {
    const img = document.createElement("img");
    img.src = `/api/uploads/${encodeURIComponent(r.photo)}`;
    img.alt = "Report photo";
    box.appendChild(img);
  }
  return box;
}

/**
 * The map. It only draws what it is told to draw:
 *   base      "streets" | "satellite" | "terrain"
 *   routes    [{id, coords, segments, risk_points}] with `selectedId` highlighted (click another to select it)
 *   origin, dest, me, pin, sos   markers
 *   heat      {reports, zones} community safety layer, or null
 *   follow    {point, heading} keeps the view on the walker during navigation
 *   passed    coordinates already walked (drawn grey)
 *   view      {key, bounds | center+zoom, padding} fit the map whenever `key` changes
 */
export default function MapCanvas({
  ref, base = "streets", routes = [], selectedId, onSelect, origin, dest: destination, me, pin: dropped, sos,
  heat, follow, passed, view, crosshair, onMapClick, onMove,
}) {
  const host = useRef(null);
  const map = useRef(null);
  const tiles = useRef(null);
  const layers = useRef({});
  const followMarker = useRef(null);
  const following = useRef(false);
  const crossRef = useRef(null);
  const callbacks = useRef({});

  useEffect(() => { callbacks.current = { onMapClick, onMove, onSelect }; crossRef.current = crosshair || null; });

  useImperativeHandle(ref, () => ({
    zoomIn: () => map.current?.zoomIn(),
    zoomOut: () => map.current?.zoomOut(),
    flyTo: (lat, lng, zoom = 17) => map.current?.flyTo([lat, lng], zoom, { duration: 0.8 }),
    center: () => focusPoint(map.current, crossRef.current),
  }));

  // create the map once
  useEffect(() => {
    const m = L.map(host.current, { zoomControl: false, attributionControl: true }).setView(PATIALA, 13);
    m.attributionControl.setPrefix(false);
    for (const name of ["heat", "routes", "markers", "walk"]) layers.current[name] = L.layerGroup().addTo(m);
    m.on("click", (e) => callbacks.current.onMapClick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    m.on("moveend", () => {
      const c = focusPoint(m, crossRef.current);
      callbacks.current.onMove?.({ lat: c.lat, lng: c.lng, zoom: m.getZoom() });
    });
    map.current = m;
    const t = setTimeout(() => m.invalidateSize(), 150);
    return () => { clearTimeout(t); m.remove(); map.current = null; tiles.current = null; layers.current = {}; followMarker.current = null; };
  }, []);

  // base layer
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (tiles.current) m.removeLayer(tiles.current);
    const b = BASES[base] || BASES.streets;
    tiles.current = L.tileLayer(b.url, { maxZoom: b.maxZoom, subdomains: b.subdomains || "abc", attribution: b.attribution,
      keepBuffer: 4, updateWhenZooming: false }).addTo(m);
    tiles.current.bringToBack();
  }, [base]);

  // safety layer: community reports and the seeded demo zones
  useEffect(() => {
    const g = layers.current.heat;
    if (!g) return;
    g.clearLayers();
    if (!heat) return;
    for (const z of heat.zones || []) {
      const color = LEVEL_COLOR[levelOf(z.risk)];
      L.polyline(z.path, { color, weight: 16, opacity: 0.16, interactive: false }).addTo(g);
      L.polyline(z.path, { color, weight: 6, opacity: 0.85 }).bindTooltip(`${z.name}: ${z.note}`, { sticky: true }).addTo(g);
    }
    for (const r of heat.reports || []) {
      L.circle([r.lat, r.lng], { radius: 130, stroke: false, fillColor: "#e2314a", fillOpacity: 0.16, interactive: false }).addTo(g);
      L.circleMarker([r.lat, r.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#e2314a", fillOpacity: 1 })
        .bindPopup(reportPopup(r)).addTo(g);
    }
  }, [heat]);

  // routes: unselected ones are grey and clickable, the selected one is coloured by safety
  useEffect(() => {
    const g = layers.current.routes;
    if (!g) return;
    g.clearLayers();
    const line = (coords, opts) => L.polyline(coords, { lineCap: "round", lineJoin: "round", bubblingMouseEvents: false, ...opts });
    const selected = routes.find((r) => r.id === selectedId) || routes[0];
    for (const r of routes) {
      if (r === selected) continue;
      line(r.coords, { color: "#ffffff", weight: 10, opacity: 0.9, interactive: false }).addTo(g);
      line(r.coords, { color: "#8b8a95", weight: 6, opacity: 0.95 }).on("click", () => callbacks.current.onSelect?.(r.id)).addTo(g);
    }
    if (selected) {
      line(selected.coords, { color: "#14141c", weight: 13, opacity: 0.9, interactive: false }).addTo(g);
      line(selected.coords, { color: "#ffffff", weight: 10, opacity: 1, interactive: false }).addTo(g);
      for (const s of selected.segments || []) {
        line(s.coords, { color: LEVEL_COLOR[s.level] || LEVEL_COLOR.mixed, weight: 6, opacity: 1, interactive: false }).addTo(g);
      }
      for (const p of selected.risk_points || []) {
        L.marker(p.location, { icon: pin("mk-warn", "!"), zIndexOffset: 400 })
          .bindTooltip(`${p.reason} (${p.meters} m)`).addTo(g);
      }
    }
  }, [routes, selectedId]);

  // markers
  useEffect(() => {
    const g = layers.current.markers;
    if (!g) return;
    g.clearLayers();
    if (origin) L.marker([origin.lat, origin.lng], { icon: pin("mk-start", "A") }).bindTooltip(origin.name || "Start").addTo(g);
    if (destination) L.marker([destination.lat, destination.lng], { icon: dest() }).bindTooltip(destination.name || "Destination").addTo(g);
    if (dropped) L.marker([dropped.lat, dropped.lng], { icon: pin("mk-drop", "") }).addTo(g);
    if (me) {
      L.circleMarker([me.lat, me.lng], { radius: 9, color: "#fff", weight: 3, fillColor: "#2f6bff", fillOpacity: 1 }).addTo(g);
      if (me.accuracy && me.accuracy < 400) L.circle([me.lat, me.lng], { radius: me.accuracy, stroke: false, fillColor: "#2f6bff", fillOpacity: 0.1, interactive: false }).addTo(g);
    }
    if (sos) L.marker([sos.lat, sos.lng], { icon: pin(sos.active ? "mk-sos" : "mk-drop", "!") }).addTo(g);
  }, [origin, destination, me, dropped, sos]);

  // the walker during navigation (a single marker that is moved, not redrawn) and the part already walked
  useEffect(() => {
    const m = map.current;
    const g = layers.current.walk;
    if (!m || !g) return;
    g.clearLayers();
    followMarker.current = null;
    if (passed && passed.length > 1) L.polyline(passed, { color: "#6e6d78", weight: 8, opacity: 0.95, interactive: false, lineCap: "round" }).addTo(g);
    if (follow) {
      followMarker.current = L.marker(follow.point, { icon: L.divIcon({ className: "", iconSize: [44, 44], iconAnchor: [22, 22],
        html: `<div class="mk-walker"><div class="mk-walker-arrow" style="transform:rotate(${follow.heading || 0}deg)"></div></div>` }), zIndexOffset: 900 }).addTo(g);
      if (!following.current) { following.current = true; m.setView(follow.point, Math.max(m.getZoom(), 18), { animate: true }); }
      else m.panTo(follow.point, { animate: true, duration: 0.45, easeLinearity: 0.5 });
    } else {
      following.current = false;
    }
  }, [follow, passed]);

  // move the view
  useEffect(() => {
    const m = map.current;
    if (!m || !view) return;
    const pad = view.padding || {};
    const tl = pad.topLeft || [50, 50];
    const br = pad.bottomRight || [50, 50];
    if (view.bounds) m.fitBounds(view.bounds, { paddingTopLeft: tl, paddingBottomRight: br, maxZoom: view.maxZoom || 17, animate: true, duration: 0.7 });
    else if (view.center) m.flyTo(view.center, view.zoom || 16, { duration: 0.8 });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.key]);

  return (
    <div className={`map-canvas ${crosshair ? "has-crosshair" : ""}`}>
      <div ref={host} className="map-host" />
      {crosshair && <div className="crosshair" style={{ "--cy": `${crosshair * 100}%` }} aria-hidden="true"><span /></div>}
    </div>
  );
}
