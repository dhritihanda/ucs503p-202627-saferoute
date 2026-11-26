import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const riskColor = (r) => (r < 0.3 ? "#1f9d5c" : r < 0.6 ? "#d9971f" : "#e2314a");

const pinIcon = (cls, text) =>
  L.divIcon({
    className: "",
    html: `<div class="sr-pin ${cls}">${text}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

// Build popup content with textContent so user-written report text can never inject HTML.
function reportPopup(r) {
  const box = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = r.categories || "Report";
  box.appendChild(title);
  if (r.road) box.appendChild(Object.assign(document.createElement("div"), { textContent: r.road }));
  if (r.description) box.appendChild(Object.assign(document.createElement("div"), { textContent: r.description }));
  if (r.photo) {
    const img = document.createElement("img");
    img.src = `/api/uploads/${encodeURIComponent(r.photo)}`;
    img.alt = "Report photo";
    img.style.cssText = "width:160px;margin-top:6px;border-radius:6px";
    box.appendChild(img);
  }
  return box;
}

/**
 * A real map (Leaflet + OpenStreetMap data) that draws data coming from the backend.
 * mode "route"   -> both routes, selected one highlighted
 * mode "heatmap" -> every road segment coloured by its risk, plus submitted reports
 * pin            -> a single moving marker (used by the SOS tracking page)
 */
export default function MapView({
  mode = "route", routes, routeType = "safest", heat = [], reports = [], places = [],
  from, to, pin, children,
}) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const boundsRef = useRef(null);
  const fitKeyRef = useRef("");

  useEffect(() => {
    const map = L.map(hostRef.current, { zoomControl: false }).setView([30.357, 76.366], 16);
    // OpenStreetMap tiles need no API key. Set VITE_TILE_URL in frontend/.env to use another provider.
    L.tileLayer(import.meta.env.VITE_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      keepBuffer: 6,            // keep more tiles around the view so panning does not show blank squares
      updateWhenZooming: false, // load tiles once the zoom animation ends instead of during it
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const t = setTimeout(() => map.invalidateSize(), 150);
    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const pts = [];
    const byId = Object.fromEntries(places.map((p) => [p.id, p]));

    if (pin) {
      L.marker([pin.lat, pin.lng], { icon: pinIcon(pin.active ? "pin-sos" : "pin-end", "!") })
        .addTo(layer);
      map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 17));
      boundsRef.current = L.latLngBounds([[pin.lat, pin.lng]]);
      return;
    }

    // every road segment, coloured by risk (faint in route mode, strong in heatmap mode)
    const strong = mode === "heatmap";
    heat.forEach((e) => {
      if (strong) L.polyline(e.path, { color: riskColor(e.risk), weight: 22, opacity: 0.18 }).addTo(layer);
      L.polyline(e.path, { color: riskColor(e.risk), weight: strong ? 8 : 4, opacity: strong ? 0.9 : 0.55 })
        .bindTooltip(`${e.name}: ${e.note} (risk ${e.risk.toFixed(2)})`, { sticky: true })
        .addTo(layer);
      if (strong) pts.push(...e.path);
    });

    if (routes) {
      const other = routeType === "safest" ? routes.fastest : routes.safest;
      const sel = routes[routeType];
      if (routes.diverges && mode === "route") {
        L.polyline(other.coords, { color: "#5b5b68", weight: 4, opacity: 0.9, dashArray: "6 8" }).addTo(layer);
      }
      if (strong) {
        L.polyline(sel.coords, { color: "#14141c", weight: 3, opacity: 1, dashArray: "4 8" }).addTo(layer);
      } else {
        L.polyline(sel.coords, { color: "#14141c", weight: 12, opacity: 0.85 }).addTo(layer); // casing
        L.polyline(sel.coords, { color: "#ffc633", weight: 7, opacity: 1 }).addTo(layer);
      }
      if (!strong) pts.push(...sel.coords, ...other.coords);
    }

    places.forEach((p) => {
      if (p.id === from || p.id === to) return;
      L.circleMarker([p.lat, p.lng], { radius: 4, color: "#ffffff", weight: 1.5, fillColor: "#24242f", fillOpacity: 1 })
        .bindTooltip(p.name).addTo(layer);
    });
    if (byId[from]) L.marker([byId[from].lat, byId[from].lng], { icon: pinIcon("pin-start", "A") }).bindTooltip(byId[from].name).addTo(layer);
    if (byId[to]) L.marker([byId[to].lat, byId[to].lng], { icon: pinIcon("pin-end", "B") }).bindTooltip(byId[to].name).addTo(layer);

    if (strong) {
      reports.forEach((r) => {
        L.circleMarker([r.lat, r.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#e2314a", fillOpacity: 1 })
          .bindPopup(reportPopup(r)).addTo(layer);
      });
    }

    if (pts.length) {
      const bounds = L.latLngBounds(pts);
      boundsRef.current = bounds;
      const fitKey = `${mode}|${from}|${to}`;
      if (fitKey !== fitKeyRef.current) { // switching Fastest/Safest must not move the map
        fitKeyRef.current = fitKey;
        map.fitBounds(bounds, { padding: [60, 60], maxZoom: 17 });
      }
    }
  }, [mode, routes, routeType, heat, reports, places, from, to, pin]);

  const recenter = () => boundsRef.current && mapRef.current?.fitBounds(boundsRef.current, { padding: [60, 60], maxZoom: 17 });

  return (
    <div className="map-container">
      <div className="leaflet-host" ref={hostRef} />
      <div className="map-controls">
        <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>−</button>
        <button type="button" aria-label="Recenter" onClick={recenter}>
          <svg viewBox="0 0 16 16" fill="none" width="13" height="13">
            <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 1v2.4M8 12.6V15M1 8h2.4M12.6 8H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {children}
    </div>
  );
}
