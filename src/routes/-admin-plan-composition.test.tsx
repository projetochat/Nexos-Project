// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PlatformPlan } from "@/lib/trixus-api";
const api = vi.hoisted(() => ({ products: vi.fn(), createPlan: vi.fn(), updatePlan: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({ platformApi: api }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => () => ({}),
}));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { PlanForm } from "./admin.planos";
const initial: PlatformPlan = {
  id: "plan-a",
  code: "P001",
  name: "Plano PRO",
  description: null,
  status: "ACTIVE",
  billingPeriod: "MONTHLY",
  priceCents: 32700,
  currency: "BRL",
  trialDays: 0,
  features: { chat: true, campaigns: false, tickets: false },
  limits: { maxUsers: 15, maxConnections: 1, maxCampaigns: 0 },
  version: 1,
  composition: [
    {
      productId: "chat",
      productName: "Chat",
      description: "",
      icon: "MessageCircle",
      totalCents: 24000,
      items: [
        {
          itemId: "users",
          itemName: "Usuários",
          icon: "Users",
          kind: "USERS",
          quantity: 15,
          referencePriceCents: 1600,
          totalCents: 24000,
        },
      ],
    },
  ],
};
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  api.products.mockReset().mockResolvedValue([]);
  api.createPlan.mockReset().mockResolvedValue({});
  api.updatePlan.mockReset().mockResolvedValue({});
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("External network forbidden in plan form test");
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  React.act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
async function input(label: string, value: string) {
  const element = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  expect(element).toBeTruthy();
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("saves composition references without changing the commercial price or deriving entitlements", async () => {
  const onSaved = vi.fn();
  await React.act(async () =>
    root.render(<PlanForm open initial={initial} onClose={vi.fn()} onSaved={onSaved} />),
  );
  await input("Quantidade de Usuários em Chat", "20");
  expect(
    document.querySelector<HTMLInputElement>('[aria-label="Total do plano (referência)"]')?.value,
  ).toContain("320,00");
  expect(document.querySelector<HTMLInputElement>('[aria-label="Preço do plano"]')?.value).toBe(
    "327,00",
  );
  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Salvar alterações",
  )!;
  await React.act(async () => save.click());
  expect(api.updatePlan).toHaveBeenCalledWith(
    "plan-a",
    expect.objectContaining({
      priceCents: 32700,
      limits: initial.limits,
      features: initial.features,
      composition: [
        {
          productId: "chat",
          items: [{ itemId: "users", quantity: 20, referencePriceCents: 1600 }],
        },
      ],
    }),
  );
  expect(onSaved).toHaveBeenCalledOnce();
  expect(initial.composition?.[0].items[0].quantity).toBe(15);
});
it("preserves a legacy plan without inventing a product composition or price", async () => {
  const legacy = { ...initial, composition: undefined, priceCents: null };
  await React.act(async () =>
    root.render(<PlanForm open initial={legacy} onClose={vi.fn()} onSaved={vi.fn()} />),
  );
  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Salvar alterações",
  )!;
  await React.act(async () => save.click());
  expect(api.updatePlan).toHaveBeenCalledWith(
    "plan-a",
    expect.objectContaining({ features: initial.features, limits: initial.limits }),
  );
  const payload = api.updatePlan.mock.calls[0][1];
  expect(payload).not.toHaveProperty("composition");
  expect(payload).not.toHaveProperty("priceCents");
});

it("does not resolve an unchanged snapshot against a catalog where the product is no longer active", async () => {
  await React.act(async () =>
    root.render(<PlanForm open initial={initial} onClose={vi.fn()} onSaved={vi.fn()} />),
  );
  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Salvar alterações",
  )!;
  await React.act(async () => save.click());
  expect(api.updatePlan).toHaveBeenCalledOnce();
  expect(api.updatePlan.mock.calls[0][1]).not.toHaveProperty("composition");
  expect(api.updatePlan.mock.calls[0][1].priceCents).toBe(32700);
});
