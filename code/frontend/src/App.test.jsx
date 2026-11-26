import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi, test, expect, beforeEach } from "vitest";
import { places, route, heat } from "./fixtures.js";

vi.mock("./MapView.jsx", () => ({ default: ({ children }) => <div data-testid="map">{children}</div> }));
import App from "./App.jsx";

const calls = [];
beforeEach(() => {
  calls.length = 0;
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url, opts });
    const body =
      url.startsWith("/api/places") ? places
      : url.startsWith("/api/route") ? route
      : url.startsWith("/api/heatmap") ? heat
      : url.startsWith("/api/reports") && opts.method === "POST" ? { ok: true, segment: "Link Ln", new_risk: 0.65 }
      : url.startsWith("/api/reports") ? []
      : [];
    return { ok: true, status: 200, json: async () => body };
  });
});

test("shows the real route returned by the API and switches modes", async () => {
  render(<App />);
  await screen.findByText(/\+54 m vs fastest/);
  expect(calls.some((c) => c.url.includes("/api/route?from=G1&to=BUS"))).toBe(true);
  expect(screen.getAllByText("86").length).toBeGreaterThan(0); // 100 - 0.14*100
  fireEvent.click(screen.getByRole("button", { name: /Fastest/ }));
  await waitFor(() => expect(screen.getAllByText("68").length).toBeGreaterThan(0));
  expect(screen.getAllByText(/976 m/).length).toBeGreaterThan(0);
});

test("night toggle re-requests the route with night=1", async () => {
  render(<App />);
  const toggle = await screen.findByRole("button", { name: /mode/i });
  const wantNight = /Day/.test(toggle.textContent);
  if (wantNight) fireEvent.click(toggle);
  await waitFor(() => expect(calls.some((c) => c.url.includes("night=1"))).toBe(true));
});

test("submitting a report posts to the API and confirms", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /^Report/ }));
  await screen.findByText("Report this stretch");
  fireEvent.click(screen.getByRole("button", { name: /Poor lighting/ }));
  fireEvent.click(screen.getByRole("button", { name: "Submit report" }));
  await screen.findByText(/your report is live/);
  const post = calls.find((c) => c.url === "/api/reports" && c.opts.method === "POST");
  expect(post.opts.body.get("categories")).toBe("Poor lighting");
});
