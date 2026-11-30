// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
const route = vi.hoisted(() => ({ component: null as React.ComponentType | null }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: React.ComponentType }) => {
    route.component = options.component;
    return options;
  },
}));
vi.mock("@/lib/trixus-api", () => ({ trixusApiBaseUrl: () => "/api" }));
import "./c";
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  root = undefined;
  sessionStorage.clear();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
it("retains the invitation across a remount after removing its fragment", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const token = "A".repeat(43);
  window.history.replaceState(null, "", "/c#" + token);
  const request = vi.fn((_url: string, _options: RequestInit) => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", request);
  const Component = route.component!;
  const host = document.createElement("div");
  root = createRoot(host);
  await React.act(async () => root!.render(<Component />));
  expect(request).toHaveBeenCalledTimes(1);
  expect(window.location.hash).toBe("");
  await React.act(async () => root!.unmount());
  root = createRoot(host);
  await React.act(async () => root!.render(<Component />));
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(request.mock.calls[1][1].body))).toEqual({ token });
  expect(host.textContent).not.toContain("Convite inválido");
});
