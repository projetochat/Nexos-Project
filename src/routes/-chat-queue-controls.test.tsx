// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => () => ({}) }));
vi.mock("@/components/module-settings-tabs", () => ({ ModuleSettingsTabs: () => null }));
import { GeralPage } from "./configuracoes.geral";
it("only Stand By has an activation toggle; no queue has movement buttons or legends", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await React.act(() => root.render(<GeralPage />));
    const rows = [...host.querySelectorAll("li")];
    expect(rows).toHaveLength(4);
    for (const i of [0, 2, 3]) {
      expect(rows[i].querySelector('input[type="checkbox"]')).toBeNull();
      expect(rows[i].querySelector("button")).toBeNull();
      expect(rows[i].querySelector("input")).toBeTruthy();
    }
    expect(rows[1].querySelector('[role="switch"]')).toBeTruthy();
    expect(host.querySelector('button[aria-label="Mover para cima"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Mover para baixo"]')).toBeNull();
    expect(host.textContent).not.toContain("Conversas atribuídas");
    expect(host.querySelector("ul")?.className).toContain("lg:grid-cols-2");
  } finally {
    await React.act(() => root.unmount());
    host.remove();
    localStorage.clear();
  }
});
