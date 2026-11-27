// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => () => ({}), redirect: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({ platformApi: { settingsLicenses: request } }));
import { LicencasSettingsContent } from "./admin.licencas";
it("collects all pages and cycles sorting without losing the original alphabetical order", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const tenants = [
    { id: "z", name: "Zélia", slug: "z", status: "ACTIVE", connections: 2 },
    { id: "a", name: "Ana", slug: "a", status: "ACTIVE", connections: 10 },
  ];
  request.mockImplementation(async ({ page, pageSize }) => ({
    items: [tenants[page - 1]],
    page,
    pageSize,
    total: 2,
    totalPages: 2,
  }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await React.act(async () => {
      root.render(<LicencasSettingsContent />);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(request).toHaveBeenCalledTimes(2);
    const names = () => [...host.querySelectorAll("tbody tr")].map((row) => row.textContent);
    const click = async (label: string) =>
      React.act(async () => {
        (
          host.querySelector(`button[aria-label="Ordenar por ${label}"]`) as HTMLButtonElement
        ).click();
      });
    expect(names()[0]).toContain("Ana");
    await click("Tenant");
    expect(names()[0]).toContain("Ana");
    await click("Tenant");
    expect(names()[0]).toContain("Zélia");
    await click("Tenant");
    expect(names()[0]).toContain("Ana");
    await click("Connections");
    expect(names()[0]).toContain("Zélia");
    expect(host.querySelector('th[aria-sort="ascending"]')?.textContent).toBe("Connections");
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
});
