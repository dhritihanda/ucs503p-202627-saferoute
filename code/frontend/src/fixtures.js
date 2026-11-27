// A small sample of what the backend returns, used only by the tests.
export const places = [
  { id: "G1", name: "Thapar Gate 1", lat: 30.3545, lng: 76.364 },
  { id: "BUS", name: "Rajpura Bus Stand", lat: 30.361, lng: 76.37 },
];
const step = (text, type, distance, extra = {}) => ({ text, type, modifier: "", name: "", distance, duration: distance, location: [30.3545, 76.364], ...extra });
const route = (id, label, score, level, minutes, distance, highlights) => ({
  id, label, score, level, minutes, distance, avg_risk: (100 - score) / 100, confidence: "medium", signals: {},
  coords: [[30.3545, 76.364], [30.358, 76.367], [30.361, 76.37]],
  segments: [{ level, risk: 0.2, coords: [[30.3545, 76.364], [30.361, 76.37]] }],
  steps: [step("Head north on Campus Road", "depart", 500), step("You have arrived", "arrive", 0, { location: [30.361, 76.37] })],
  risk_points: [], highlights,
});
export const navigateResult = {
  source: "osrm", night: false, diverges: true, safest_id: "r0", fastest_id: "r1", data: { lighting: true, reports: 3 },
  routes: [
    route("r0", "safest", 88, "safe", 14, 1100, ["Lit along 90% of the route"]),
    route("r1", "fastest", 68, "mixed", 12, 950, ["Lit along 19% of the route"]),
  ],
};
