// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const access = vi.hoisted(() => ({ rootCapability: true }));
const api = vi.hoisted(() => ({
  products: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  archiveProduct: vi.fn(),
}));
vi.mock("@/lib/trixus-api", () => ({ platformApi: api }));
vi.mock("@/hooks/use-app-shell-navigation", () => ({ useRegistrationBackLink: () => false }));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/hooks/use-platform-capabilities", () => ({
  usePlatformCapabilities: () => ({ can: () => access.rootCapability }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  redirect: vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
import { ProductsPage } from "./admin.produtos";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
const product = {
  id: "product-chat",
  name: "Chat",
  description: "Atendimento",
  icon: "MessageCircle",
  status: "SUSPENDED",
  moduleKey: "chat",
  revision: 7,
  items: [
    { id: "item-users", name: "Usuários", icon: "Users", kind: "USERS" },
    { id: "item-connections", name: "Instâncias", icon: "Layers3", kind: "CONNECTIONS" },
  ],
  createdAt: "now",
  updatedAt: "now",
};
beforeEach(() => {
  access.rootCapability = true;
  api.products.mockResolvedValue([product]);
  api.createProduct.mockResolvedValue({});
  api.updateProduct.mockResolvedValue({});
});
afterEach(() => {
  React.act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => root.render(<ProductsPage />));
}
async function click(selector: string) {
  const button = document.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  await React.act(async () => button!.click());
}
function action(label: string) {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === label,
  )!;
}
it("keeps icon and item changes local until Save and preserves linked feature and existing item type", async () => {
  await mount();
  await click('[aria-label="Editar Chat"]');
  expect(document.querySelector('[aria-label="Status do produto"]')?.textContent).toContain(
    "Suspenso",
  );
  await click('[aria-label="Selecionar ícone do produto"]');
  expect(document.body.textContent).toContain("Escolher ícone");
  const iconSearch = document.querySelector<HTMLInputElement>('[aria-label="Buscar ícones"]')!;
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      iconSearch,
      "Telefone",
    );
    iconSearch.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await React.act(async () =>
    document
      .querySelector("button:has(svg.lucide-phone)")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true })),
  );
  await React.act(async () => action("Selecionar").click());
  expect(action("Adicionar item")).toBeUndefined();
  expect(document.querySelector('[aria-label="Descrição do item 2"]')).toBeNull();
  expect(document.querySelector('[aria-label="Ícone do item 2"]')).toBeNull();
  expect(api.createProduct).not.toHaveBeenCalled();
  expect(api.updateProduct).not.toHaveBeenCalled();
  expect(document.querySelector('[aria-label="Tipo da Licença"]')).not.toBeNull();
  expect(document.querySelector("details")).toBeNull();
  await React.act(async () => action("Salvar alterações").click());
  expect(api.updateProduct).toHaveBeenCalledOnce();
  expect(api.updateProduct).toHaveBeenCalledWith(
    "product-chat",
    expect.objectContaining({
      moduleKey: "chat",
      icon: "Phone",
      status: "SUSPENDED",
      revision: 7,
      items: [
        expect.objectContaining({ id: "item-users", kind: "USERS", name: "Usuários" }),
        expect.objectContaining({ id: "item-connections", kind: "CONNECTIONS" }),
      ],
    }),
  );
  expect(api.createProduct).not.toHaveBeenCalled();
});
it("opens duplicate as an unsaved draft and cancelling does not create or update products", async () => {
  await mount();
  await click('[aria-label="Duplicar Chat"]');
  expect(document.querySelector<HTMLInputElement>('[aria-label="Nome do produto"]')?.value).toBe(
    "Chat - Cópia",
  );
  expect(document.querySelector('[aria-label="Tipo da Licença"]')).not.toBeNull();
  await React.act(async () => action("Cancelar").click());
  expect(api.createProduct).not.toHaveBeenCalled();
  expect(api.updateProduct).not.toHaveBeenCalled();
  expect(api.archiveProduct).not.toHaveBeenCalled();
});

it("does not offer root advanced configuration without the server-derived platform capability", async () => {
  access.rootCapability = false;
  await mount();
  // A stale visible product must not grant write or advanced configuration access.
  expect(document.querySelector('[aria-label="Editar Chat"]')).toBeNull();
  expect(document.querySelector('[aria-label="Duplicar Chat"]')).toBeNull();
  expect(document.querySelector('[aria-label="Configurações avançadas"]')).toBeNull();
  expect(document.querySelector('[aria-label="Tipo da Licença"]')).toBeNull();
  expect(api.createProduct).not.toHaveBeenCalled();
  expect(api.updateProduct).not.toHaveBeenCalled();
});
