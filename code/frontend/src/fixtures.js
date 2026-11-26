// Small sample of what the backend returns, used only by the tests.
export const places = [
  { id: "G1", name: "Thapar Gate 1", lat: 30.3545, lng: 76.364 },
  { id: "A", name: "Bus Stand Rd Jn", lat: 30.356, lng: 76.365 },
  { id: "BUS", name: "Rajpura Bus Stand", lat: 30.361, lng: 76.37 },
];
const step = (text, to, meters, risk, note, level) => ({ text, to, meters, minutes: 2, risk, note, level });
export const route = {
  diverges: true,
  fastest: {
    coords: [[30.3545, 76.364], [30.356, 76.365], [30.361, 76.37]],
    meters: 976, minutes: 12, avg_risk: 0.32,
    steps: [step("Continue on Link Ln", "Station Rd Jn", 500, 0.62, "Poorly lit after 8 pm", "risk")],
    risk_points: [step("Continue on Link Ln", "Station Rd Jn", 500, 0.62, "Poorly lit after 8 pm", "risk")],
  },
  safest: {
    coords: [[30.3545, 76.364], [30.358, 76.366], [30.361, 76.37]],
    meters: 1030, minutes: 12, avg_risk: 0.14,
    steps: [step("Continue on Campus Rd", "Campus Rd North", 600, 0.12, "Verified safe", "safe")],
    risk_points: [],
  },
};
export const heat = [
  { id: 1, name: "Link Ln", note: "Poorly lit after 8 pm", risk: 0.62, path: [[30.3575, 76.3665], [30.358, 76.3685]] },
  { id: 2, name: "Campus Rd", note: "Verified safe", risk: 0.12, path: [[30.359, 76.366], [30.36, 76.368]] },
];
