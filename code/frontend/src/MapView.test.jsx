import { render } from "@testing-library/react";
import { test, expect } from "vitest";
import MapView from "./MapView.jsx";
import { places, route, heat } from "./fixtures.js";

// Smoke test: the real Leaflet map must draw every mode without throwing.
test("draws route, heatmap and pin modes", () => {
  const { container, rerender } = render(
    <MapView mode="route" routes={route} routeType="safest" heat={heat} places={places} from="G1" to="BUS" />
  );
  expect(container.querySelector(".leaflet-container")).toBeTruthy();
  rerender(<MapView mode="heatmap" routes={route} heat={heat} places={places} from="G1" to="BUS"
    reports={[{ lat: 30.358, lng: 76.367, categories: "Poor lighting", description: "<b>dark</b>", road: "Link Ln" }]} />);
  rerender(<MapView mode="pin" pin={{ lat: 30.3545, lng: 76.364, active: true }} />);
  expect(container.querySelector(".sr-pin")).toBeTruthy();
});
