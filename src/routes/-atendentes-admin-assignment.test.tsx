// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  redirect: vi.fn(),
  lazyRouteComponent: () => () => null,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  PageContainer: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
const f = vi.hoisted(() => ({ capability: false, fail: false, users: [] as unknown[] }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: (s: unknown) => unknown) =>
    selector({
      user: {
        id: "original",
        empresaId: "tenant-a",
        roleKey: "tenant_admin",
        permissions: ["users.read", "users.create", "users.update"],
      },
    }),
  capturePresentedSessionUpdater: () => vi.fn(),
}));
vi.mock("@/lib/trixus-api", () => ({
  organizationApi: {
    listUsers: async () => f.users,
    listRoles: async () => [
      { id: "admin", key: "tenant_admin", name: "Administrador", active: true },
      {
        id: "agent",
        key: "agent",
        name: "Atendente",
        active: true,
        metadata: { color: "#E12ABC" },
      },
    ],
    userCapabilities: async () => {
      if (f.fail) throw Error("Unavailable");
      return { capabilities: { canAssignAdministratorProfile: f.capability } };
    },
  },
}));
import { AtendentesPage } from "./atendentes";
for (const [name, capability, fail] of [
  ["original", true, false],
  ["delegated administrator", false, false],
  ["capability unavailable", false, true],
] as const) {
  it(`offers Administrator only with server authority: ${name}`, async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    f.capability = capability;
    f.fail = fail;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host),
      client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    try {
      await React.act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <AtendentesPage />
          </QueryClientProvider>,
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      await React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const button = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Novo Atendente"),
      )!;
      expect(button).toBeTruthy();
      await React.act(async () => button.click());
      const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
      expect(document.querySelector('[role="listbox"]')).toBeTruthy();
      expect(options).not.toContain("Selecione...");
      const profileInput = document.querySelector<HTMLInputElement>(
        'input[role="combobox"][aria-label="Perfil de acesso"]',
      );
      expect(profileInput?.value).toBe("");
      expect(options.includes("Administrador")).toBe(capability && !fail);
      expect(options).toContain("Atendente");
    } finally {
      await React.act(async () => root.unmount());
      client.clear();
      host.remove();
    }
  });
}

for (const allowed of [true, false]) {
  it(`keeps administrator edit/duplicate enabled without granting assignment capability: ${allowed}`, async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    f.capability = allowed;
    f.fail = false;
    f.users = [
      {
        id: "own",
        presentationName: "Original",
        status: "ACTIVE",
        user: {
          id: "original",
          name: "Original",
          email: "original@example.test",
          status: "ACTIVE",
        },
        role: { id: "admin", key: "tenant_admin", name: "Administrador" },
      },
    ];
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host),
      client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    try {
      await React.act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <AtendentesPage />
          </QueryClientProvider>,
        );
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      await React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      const labels = [...host.querySelectorAll("button")].map(
        (b) => b.getAttribute("aria-label") || "",
      );
      expect(labels.some((l) => l.startsWith("Editar"))).toBe(true);
      expect(labels.some((l) => l.startsWith("Duplicar"))).toBe(true);
      expect(
        host.querySelector<HTMLButtonElement>('button[aria-label="Editar Original"]')?.disabled,
      ).toBe(false);
      expect(
        host.querySelector<HTMLButtonElement>('button[aria-label="Duplicar Original"]')?.disabled,
      ).toBe(false);
      const deleteButton = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Excluir Original"]',
      );
      expect(deleteButton).toBeTruthy();
      expect(deleteButton?.disabled).toBe(true);
    } finally {
      await React.act(async () => root.unmount());
      client.clear();
      host.remove();
      f.users = [];
    }
  });
}

it("sorts all attendants then restores the original list on the third click", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  f.capability = true;
  f.fail = false;
  f.users = [
    {
      id: "z",
      lastAccessAt: "2026-11-17T12:00:00Z",
      presentationName: "Zélia",
      status: "ACTIVE",
      user: { id: "z", name: "Zélia", email: "z@example.test", status: "ACTIVE" },
      role: { id: "agent", key: "agent", name: "Atendente" },
    },
    {
      id: "a",
      lastAccessAt: "2026-11-16T12:00:00Z",
      presentationName: "Ana",
      status: "ACTIVE",
      user: { id: "a", name: "Ana", email: "a@example.test", status: "ACTIVE" },
      role: { id: "agent", key: "agent", name: "Atendente" },
    },
  ];
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host),
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  try {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <AtendentesPage />
        </QueryClientProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const columnLabels = [...host.querySelectorAll("thead button")].map((b) => b.textContent);
    expect(columnLabels).toEqual([
      "Atendente",
      "Perfil",
      "E-mail",
      "Modo férias",
      "Último acesso",
      "Ativo",
    ]);
    const access = host.querySelector("tbody tr td:nth-child(5)")?.textContent;
    expect(access).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    const button = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Ordenar por Atendente"]',
    )!;
    const names = () =>
      [...host.querySelectorAll("tbody tr td:first-child p")].map((p) => p.textContent);
    expect(names()).toEqual(["Ana", "Zélia"]);
    const headings = [...host.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(headings.indexOf("Último acesso")).toBe(headings.indexOf("Modo férias") + 1);
    expect(headings.indexOf("Ativo")).toBe(headings.indexOf("Último acesso") + 1);
    expect(host.querySelector("tbody tr td:nth-child(5)")?.textContent).toMatch(
      /16\/11\/2026 \d{2}:\d{2}$/,
    );
    expect(host.querySelector<HTMLElement>("[data-profile-color]")?.style.backgroundColor).toBe(
      "rgb(225, 42, 188)",
    );
    await React.act(async () => button.click());
    expect(names()).toEqual(["Ana", "Zélia"]);
    expect(button.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    await React.act(async () => button.click());
    expect(names()).toEqual(["Zélia", "Ana"]);
    expect(button.closest("th")?.getAttribute("aria-sort")).toBe("descending");
    await React.act(async () => button.click());
    expect(names()).toEqual(["Ana", "Zélia"]);
    expect(button.closest("th")?.getAttribute("aria-sort")).toBe("none");
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
    f.users = [];
  }
});
