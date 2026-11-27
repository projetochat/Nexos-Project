// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
vi.mock("./access", () => ({ useTelemetryAccess: () => ({ key: "test", allowed: false }) }));
import { VehicleAvatar } from "./vehicle-avatar";
it("updates the unphotographed avatar when category changes, preserving its size", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(async () => root.render(<VehicleAvatar category="moto" size="lg" />));
    expect(host.querySelector(".lucide-motorbike")).not.toBeNull();
    expect(host.firstElementChild?.className).toContain("h-28");
    await React.act(async () => root.render(<VehicleAvatar category="caminhao" size="lg" />));
    expect(host.querySelector(".lucide-truck")).not.toBeNull();
    expect(host.querySelector(".lucide-motorbike")).toBeNull();
    await React.act(async () => root.render(<VehicleAvatar category="unknown" />));
    expect(host.querySelector(".lucide-car")).not.toBeNull();
  } finally {
    await React.act(async () => root.unmount());
  }
});
