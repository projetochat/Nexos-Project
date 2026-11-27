// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("@/components/dashboard-component-renderer", () => ({
  DashboardComponentRenderer: ({
    visualization,
    data,
  }: import("react").ComponentProps<
    typeof import("@/components/dashboard-component-renderer").DashboardComponentRenderer
  >) => <div data-visualization={visualization}>{data.map((x) => x.total).join(",")}</div>,
}));
import { ElementDictionary, ELEMENT_CONTEXTS } from "./index";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(() => {
    throw Error("NO_NETWORK_ALLOWED");
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  React.act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
async function setup() {
  await React.act(() => root.render(<ElementDictionary />));
}
async function context(label: string) {
  await React.act(() => {
    [...document.querySelectorAll<HTMLButtonElement>("[role=tab]")]
      .find((x) => x.textContent === label)!
      .click();
  });
}
async function click(text: string) {
  await React.act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((x) => x.textContent?.trim() === text)!
      .click(),
  );
}
async function input(field: HTMLInputElement, value: string) {
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("renders every context without network or persistence side effects", async () => {
  await setup();
  expect(document.querySelectorAll("[role=tab]")).toHaveLength(ELEMENT_CONTEXTS.length);
  for (const entry of ELEMENT_CONTEXTS) await context(entry.label);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("dados são fictícios");
});
it("searches contexts and never leaves a panel linked to a missing tab", async () => {
  await setup();
  await input(
    document.querySelector<HTMLInputElement>('input[placeholder^="Buscar campos"]')!,
    "sidebar",
  );
  expect(document.querySelector("[role=tabpanel]")?.getAttribute("aria-labelledby")).toBe(
    "dictionary-tab-navegacao",
  );
  await input(
    document.querySelector<HTMLInputElement>('input[placeholder^="Buscar campos"]')!,
    "inexistente123",
  );
  expect(document.querySelector("[role=tabpanel]")).toBeNull();
  expect(document.body.textContent).toContain("Nenhum contexto encontrado");
});
it("shows clear only while filters are applied and hides it again after clearing", async () => {
  await setup();
  await context("Filtros");
  const empty = document.querySelector('[data-filter-example="empty"]')!,
    applied = document.querySelector('[data-filter-example="applied"]')!;
  expect(empty.querySelector('button[aria-label="Limpar filtros"]')).toBeNull();
  const clear = applied.querySelector<HTMLButtonElement>('button[aria-label="Limpar filtros"]')!;
  expect(clear.disabled).toBe(false);
  expect(clear.textContent).toBe("");
  await React.act(() => clear.click());
  expect(applied.querySelector('button[aria-label="Limpar filtros"]')).toBeNull();
  expect(applied.querySelector<HTMLInputElement>("input")!.value).toBe("");
  expect(fetchMock).not.toHaveBeenCalled();
});
it("validates a new mock record, omits new audit and only changes local list", async () => {
  await setup();
  await context("Tabelas e cards");
  await click("Novo cadastro");
  const dialog = document.querySelector("[role=dialog]")!;
  expect(dialog.textContent).not.toContain("Criado:");
  await click("Salvar");
  expect(dialog.textContent).toContain("Informe o nome.");
  const field = dialog.querySelector<HTMLInputElement>("input")!;
  await input(field, "Novo exemplo");
  const email = dialog.querySelector<HTMLInputElement>("input[type=email]")!;
  await input(email, "email-invalido");
  await click("Salvar");
  expect(dialog.textContent).toContain("Informe um e-mail válido.");
  await input(email, "exemplo@example.test");
  await click("Salvar");
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(document.querySelectorAll("tbody tr")).toHaveLength(4);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("preserves audit in edit and asks before a purely local deletion", async () => {
  await setup();
  await context("Tabelas e cards");
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Editar exemplo"]')!.click(),
  );
  expect(document.querySelector("[role=dialog]")?.textContent).toContain("Criado:");
  await click("Cancelar");
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Excluir exemplo"]')!.click(),
  );
  expect(document.querySelectorAll("tbody tr")).toHaveLength(3);
  await click("Excluir");
  expect(document.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("changes sidebar preview locally and accepts typed menu search", async () => {
  await setup();
  await context("Sidebar e menus");
  const search = document.querySelector<HTMLInputElement>(
    'input[placeholder="Pesquisar no menu..."]',
  )!;
  await input(search, "Chat");
  expect(search.value).toBe("Chat");
  expect(
    document.querySelector('aside[aria-label="Sidebar demonstrativa"]')?.textContent,
  ).not.toContain("Dashboards");
  expect(fetchMock).not.toHaveBeenCalled();
});
it("shows all eight canonical BI views and mock period changes", async () => {
  await setup();
  await context("Dashboard e BI");
  expect(document.querySelectorAll("[data-visualization]")).toHaveLength(8);
  const select = document.querySelector<HTMLSelectElement>(
    'select[aria-label="Período demonstrativo"]',
  )!;
  await React.act(() => {
    select.value = "semana";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(document.querySelector("[data-visualization]")?.textContent).toBe("24,16,10");
  expect(fetchMock).not.toHaveBeenCalled();
});
it("sends a message only into the local conversation preview", async () => {
  await setup();
  await context("Chat e histórico");
  const box = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Mensagem demonstrativa"]',
  )!;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      box,
      "Mensagem fictícia",
    );
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(document.body.textContent).toContain("Mensagem fictícia");
  expect(box.value).toBe("");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("opens the last context directly when its tab is outside the visible row", async () => {
  await setup();
  const select = document.querySelector<HTMLSelectElement>(
    'select[aria-label="Ir para contexto"]',
  )!;
  expect(select.options.length).toBe(ELEMENT_CONTEXTS.length);
  await React.act(() => {
    select.value = "chat";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(document.getElementById("dictionary-tab-chat")?.getAttribute("aria-selected")).toBe(
    "true",
  );
  expect(document.body.textContent).toContain("Conversa e composição");
  expect(fetchMock).not.toHaveBeenCalled();
});
it("provides the attendant photo menu without triggering camera or network on opening", async () => {
  await setup();
  await context("Arquivos e mídia");
  await React.act(() =>
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Opções da foto de exemplo"]')!
      .click(),
  );
  for (const text of ["Mostrar foto", "Tirar foto", "Carregar foto", "Remover foto"])
    expect([...document.querySelectorAll("button")].some((x) => x.textContent === text)).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("uses the standard country selector and phone mask, skipping the DDI on forward Tab", async () => {
  await setup();
  await context("Campos");
  const phone = document.querySelector<HTMLInputElement>(
    'input[aria-label="Telefone de exemplo"]',
  )!;
  expect(phone.parentElement?.textContent).toContain("+55");
  await input(phone, "11987654321");
  expect(phone.value).toBe("(11) 98765-4321");
  const time = document.querySelector<HTMLInputElement>("input[type=time]")!;
  await React.act(() => {
    time.focus();
    time.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
  });
  expect(document.activeElement).toBe(phone);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("shares mock records between both presentations while allowing independent view switches", async () => {
  await setup();
  await context("Tabelas e cards");
  const first = document.querySelector('section[aria-label="Apresentação em lista"]')!,
    second = document.querySelector('section[aria-label="Apresentação em cards"]')!;
  expect(first.querySelector("table")).not.toBeNull();
  expect(second.querySelector("table")).toBeNull();
  await React.act(() =>
    first.querySelector<HTMLButtonElement>('button[aria-label="Cards demonstrativos"]')!.click(),
  );
  expect(first.querySelector("table")).toBeNull();
  await React.act(() =>
    second.querySelector<HTMLButtonElement>('button[aria-label="Lista demonstrativa"]')!.click(),
  );
  expect(second.querySelector("table")).not.toBeNull();
  expect(first.textContent).toContain("São Paulo-SP");
  expect(second.textContent).toContain("Brasília-DF");
  expect(first.textContent).toContain("Em andamento");
  expect(second.textContent).toContain("Em andamento");
  expect(fetchMock).not.toHaveBeenCalled();
});
it("uses the standard dashboard editor with create, restore and local preview only", async () => {
  await setup();
  await context("Dashboard e BI");
  await click("Config. Dashboard");
  expect(document.body.textContent).toContain("Config. Dashboard - Exemplo");
  expect(document.body.textContent).toContain(
    "Arraste e solte para definir a posição dos componentes.",
  );
  expect(
    [...document.querySelectorAll("button")].some(
      (x) => x.textContent?.trim() === "Novo componente",
    ),
  ).toBe(true);
  expect(
    [...document.querySelectorAll("button")].some(
      (x) => x.textContent?.trim() === "Restaurar padrão",
    ),
  ).toBe(true);
  await click("Novo componente");
  expect(document.body.textContent).toContain("Configurar Componente");
  expect(document.body.textContent).toContain("Registros fictícios");
  expect(fetchMock).not.toHaveBeenCalled();
});
it("keeps the static glossary last, with names and explanations and no actionable examples", async () => {
  await setup();
  expect(ELEMENT_CONTEXTS.at(-1)?.label).toBe("Dicionário");
  await context("Dicionário");
  const glossary = document.querySelector("[data-element-glossary]")!;
  expect(glossary.querySelectorAll("dt").length).toBeGreaterThan(80);
  expect(glossary.textContent).toContain("Seletor de quantidade por página");
  expect(glossary.textContent).toContain("Define quantos registros");
  expect(glossary.querySelectorAll("[data-glossary-preview][inert]").length).toBe(
    glossary.querySelectorAll("dt").length,
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
it("uses the Customers compact page-size font in dictionary pagination", async () => {
  await setup();
  await context("Tabelas e cards");
  for (const select of document.querySelectorAll(
    'select[aria-label="Itens por página demonstrativa"]',
  ))
    expect([...select.classList].some((name) => name === "text-xs" || name === "!text-xs")).toBe(
      true,
    );
});

it("collapses sections initially and supports individual and global expansion", async () => {
  await setup();
  await context("Dicionário");
  const glossary = document.querySelector("[data-element-glossary]")!;
  const sections = () =>
    [...glossary.querySelectorAll<HTMLElement>("[id][hidden],div[id]")].filter((x) =>
      x.querySelector("dl"),
    );
  expect(sections().every((x) => x.hidden)).toBe(true);
  const first = glossary.querySelector<HTMLButtonElement>("h3 button")!;
  await React.act(() => first.click());
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(sections().filter((x) => !x.hidden)).toHaveLength(1);
  await click("Expandir todos");
  expect(sections().every((x) => !x.hidden)).toBe(true);
  await click("Recolher todos");
  expect(sections().every((x) => x.hidden)).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("renders real inert controls in the glossary including a destructive trash button", async () => {
  await setup();
  await context("Dicionário");
  await click("Expandir todos");
  const preview = document.querySelector('[data-glossary-preview="Excluir registro"]')!;
  const button = preview.querySelector("button")!;
  expect(preview.hasAttribute("inert")).toBe(true);
  expect(button.className).toContain("bg-destructive");
  expect(button.querySelector("svg.lucide-trash-2")).not.toBeNull();
  expect(document.querySelector('[data-glossary-preview="Campo de texto"] input')).not.toBeNull();
  expect(document.querySelector('[data-glossary-preview="Tabela"] table')).not.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});
