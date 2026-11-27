// @vitest-environment jsdom
import { planCompositionTotal } from "@/lib/plan-composition";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CatalogProduct } from "@/lib/product-catalog-api";
import type { PlatformPlanComposition } from "@/lib/trixus-api";
import { PlanCompositionEditor } from "./plan-composition-editor";

const product = {
  id: "chat",
  name: "Chat",
  description: "Atendimento",
  icon: "MessageCircle",
  status: "ACTIVE",
  moduleKey: "chat",
  revision: 1,
  createdAt: "",
  updatedAt: "",
  items: [{ id: "users", name: "Usuários", icon: "Users", kind: "USERS" }],
} satisfies CatalogProduct;
let root: Root;
let host: HTMLDivElement;
let latest: PlatformPlanComposition[];
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  latest = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network forbidden in isolated editor test");
    }),
  );
});
afterEach(() => {
  React.act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
async function click(text: string) {
  const button = [...document.querySelectorAll("button")].find(
    (entry) => entry.textContent?.trim() === text,
  );
  expect(button).toBeTruthy();
  await React.act(async () => button!.click());
}
async function input(label: string, value: string) {
  const element = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  expect(element).toBeTruthy();
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function Harness() {
  const [value, setValue] = React.useState<PlatformPlanComposition[]>([]);
  latest = value;
  return (
    <PlanCompositionEditor
      value={value}
      products={[product, { ...product, id: "hidden", name: "Suspenso", status: "SUSPENDED" }]}
      onChange={setValue}
    />
  );
}
it("selects active products once, updates calculated references and removes the product", async () => {
  await React.act(async () => root.render(<Harness />));
  await click("Produto");
  expect(document.body.textContent).not.toContain("Suspenso");
  await click("Selecionar");
  expect(latest).toHaveLength(0);
  const selected = [...document.querySelectorAll("button")].find(
    (entry) => entry.textContent === "Adicionado",
  );
  expect(selected?.disabled).toBe(false);
  await click("Adicionado");
  expect(latest).toHaveLength(0);
  expect(
    [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Adicionado"),
  ).toBe(false);
  await click("Selecionar");
  await click("Adicionar selecionados");
  expect(latest).toHaveLength(1);
  await input("Quantidade de Usuários em Chat", "15");
  await input("Valor de referência de Usuários em Chat", "16,00");
  expect(planCompositionTotal(latest)).toBe(24000);
  expect(document.body.textContent).toContain("240,00");
  await React.act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="Remover produto Chat"]')!.click(),
  );
  expect(latest).toEqual([]);
});
it("preserves a contracted product snapshot absent from the current active catalog", async () => {
  const value: PlatformPlanComposition[] = [
    {
      productId: "old",
      productName: "Produto anterior",
      description: "",
      icon: "Package",
      totalCents: 900,
      items: [
        {
          itemId: "license",
          itemName: "Licença",
          icon: "Key",
          kind: "TENANT_LICENSE",
          quantity: 1,
          referencePriceCents: 900,
          totalCents: 900,
        },
      ],
    },
  ];
  const onChange = vi.fn();
  await React.act(async () =>
    root.render(<PlanCompositionEditor value={value} products={[]} onChange={onChange} />),
  );
  expect(document.body.textContent).toContain("Produto anterior");
  expect(
    document.querySelector<HTMLInputElement>(
      '[aria-label="Quantidade de Licença em Produto anterior"]',
    )?.max,
  ).toBe("1");
  expect(onChange).not.toHaveBeenCalled();
});

it("cancels selected products without changing the plan draft", async () => {
  await React.act(async () => root.render(<Harness />));
  await click("Produto");
  await click("Selecionar");
  expect(latest).toHaveLength(0);
  await click("Cancelar");
  expect(latest).toHaveLength(0);
  await click("Produto");
  expect(
    [...document.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Selecionar",
    )?.disabled,
  ).toBe(false);
});
