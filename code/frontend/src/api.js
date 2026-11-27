// All calls to the Flask backend live here. Paths are relative (/api/...):
//  - in development Vite forwards them to http://127.0.0.1:5000 (see vite.config.js)
//  - in production Flask serves the built app, so the same paths work.

async function request(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error("Cannot reach the backend");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getPlaces = () => request("/api/places");
export const getRoute = (from, to, night) =>
  request(`/api/route?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&night=${night ? 1 : 0}`);
export const getHeatmap = (night) => request(`/api/heatmap?night=${night ? 1 : 0}`);
export const getReports = () => request("/api/reports");
export const postReport = (formData) => request("/api/reports", { method: "POST", body: formData });

export const getContacts = () => request("/api/contacts");
export const addContact = (name, phone) => request("/api/contacts", json("POST", { name, phone }));

export const startSos = (payload) => request("/api/sos", json("POST", payload));
export const getSos = (id) => request(`/api/sos/${id}`);
export const updateSos = (id, lat, lng) => request(`/api/sos/${id}`, json("PUT", { lat, lng }));
export const endSos = (id) => request(`/api/sos/${id}`, { method: "DELETE" });

export const resetDemo = () => request("/api/demo/reset", { method: "POST" });

export const getStatus = () => request("/api/status");
export const testSms = (contactId) => request(`/api/contacts/${contactId}/test-sms`, { method: "POST" });

// ---- search anywhere, routes on real roads, safety layer ----
export const geocode = (q, near) =>
  request(`/api/geocode?q=${encodeURIComponent(q)}${near ? `&lat=${near.lat}&lng=${near.lng}` : ""}`);
export const reverse = (lat, lng) => request(`/api/reverse?lat=${lat}&lng=${lng}`);
export const navigate = (from, to, night) =>
  request(`/api/navigate?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}&night=${night ? 1 : 0}`);
export const getRiskLayer = (night) =>
  Promise.all([getHeatmap(night), request("/api/reports?limit=300")]).then(([zones, reports]) => ({ zones, reports }));
export const getServices = () => request("/api/status?check=1");
