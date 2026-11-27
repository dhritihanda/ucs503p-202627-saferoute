import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi, test, expect, beforeEach } from "vitest";
import { navigateResult, places } from "./fixtures.js";

vi.mock("./components/MapCanvas.jsx", async () => {
  const { useImperativeHandle } = await import("react");
  function MapStub({ ref }) {
    useImperativeHandle(ref, () => ({ center: () => ({ lat: 30.33, lng: 76.38 }), zoomIn() {}, zoomOut() {}, flyTo() {} }));
    return <div data-testid="map" />;
  }
  return { default: MapStub };
});
import App from "./App.jsx";

const calls = [];
beforeEach(() => {
  calls.length = 0;
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url, opts });
    let body = [];
    if (url.startsWith("/api/places")) body = places;
    else if (url.startsWith("/api/geocode")) body = { results: [{ id: "n1", name: "Qila Mubarak", label: "Qila Mubarak, Patiala", lat: 30.33, lng: 76.4, kind: "castle" }] };
    else if (url.startsWith("/api/navigate")) body = navigateResult;
    else if (url.startsWith("/api/reverse")) body = { label: "Mock Street, Patiala", name: "Mock Street" };
    else if (url.startsWith("/api/reports") && opts.method === "POST") body = { ok: true };
    return { ok: true, status: 200, json: async () => body };
  });
});

async function planTrip() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /Thapar Gate 1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Rajpura Bus Stand/ }));
}

test("choosing two places lists the routes with their safety scores", async () => {
  await planTrip();
  await screen.findByText("2 walking routes");
  expect(screen.getAllByText("88").length).toBeGreaterThan(0);
  expect(screen.getAllByText("68").length).toBeGreaterThan(0);
  expect(screen.getByText(/safety \+20/)).toBeInTheDocument();
  expect(calls.some((c) => c.url.includes("/api/navigate?from=30.361,76.37&to=30.3545,76.364"))).toBe(true);
});

test("selecting the other route moves the highlight", async () => {
  await planTrip();
  await screen.findByText("2 walking routes");
  const fastest = screen.getAllByRole("button", { pressed: false }).find((b) => b.className.includes("route-card"));
  fireEvent.click(fastest);
  await waitFor(() => expect(fastest).toHaveAttribute("aria-pressed", "true"));
});

test("switching between day and night asks for the routes again", async () => {
  await planTrip();
  await screen.findByText("2 walking routes");
  const before = calls.filter((c) => c.url.startsWith("/api/navigate")).length;
  fireEvent.click(screen.getByRole("button", { name: /Night|Day/ }));
  await waitFor(() => expect(calls.filter((c) => c.url.startsWith("/api/navigate")).length).toBe(before + 1));
});

test("typing in the search box asks the backend for places anywhere", async () => {
  render(<App />);
  const to = await screen.findByRole("textbox", { name: "Destination" });
  fireEvent.focus(to);
  fireEvent.change(to, { target: { value: "qila" } });
  await screen.findByText("Qila Mubarak", {}, { timeout: 3000 });
  expect(calls.some((c) => c.url.startsWith("/api/geocode?q=qila"))).toBe(true);
});

test("a report is sent with the chosen problem", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /Report/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Poor lighting/ }));
  fireEvent.click(screen.getByRole("button", { name: "Submit report" }));
  await screen.findByText(/Thank you/);
});

test("the Safest | Fastest toggle switches the highlighted route", async () => {
  await planTrip();
  await screen.findByText("2 walking routes");
  const safest = screen.getByRole("button", { name: /^Safest/ });
  const fastest = screen.getByRole("button", { name: /^Fastest/ });
  expect(safest).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(fastest);
  await waitFor(() => expect(fastest).toHaveAttribute("aria-pressed", "true"));
  expect(safest).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText(/Safest adds 150 m \(\+2 min\) and scores 20 points higher/)).toBeInTheDocument();
});
