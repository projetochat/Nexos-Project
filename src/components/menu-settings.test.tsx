// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, it, expect, vi } from "vitest";
import { MenuSettings } from "./menu-settings";
import { defaultMenuLayout } from "@/lib/menu-layout";
const chat = { to: "/chat", label: "Chat" },
  contacts = { to: "/cadastros/contatos", label: "Contatos" };
const defaults = [{ title: "Chat", items: [chat] }];
let cleanup = async () => {};
afterEach(async () => cleanup());
async function view(tile = false) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const save = vi.fn();
  await React.act(() =>
    root.render(
      <MenuSettings
        tile={tile}
        defaults={defaults}
        items={[chat, contacts]}
        layout={null}
        raw=""
        scope="tenant-user"
        save={save}
      />,
    ),
  );
  await React.act(() =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Configuração de Menu"]')!.click(),
  );
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  return { save, dialog: document.querySelector('[role="dialog"]')! };
}
function input(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}
it("oferece cadastros fora da sidebar, adiciona ao agrupador e salva", async () => {
  const { dialog, save } = await view();
  expect(dialog.querySelector('[aria-label="Cadastros disponíveis"]')).not.toBeNull();
  await React.act(() =>
    dialog
      .querySelector<HTMLButtonElement>('button[aria-label="Adicionar Contatos ao menu"]')!
      .click(),
  );
  expect(dialog.querySelector('[aria-label="Agrupador de Contatos"]')).not.toBeNull();
  expect(save).not.toHaveBeenCalled();
  await React.act(() =>
    [...dialog.querySelectorAll("button")]
      .find((b) => b.textContent === "Salvar alterações")!
      .click(),
  );
  expect(save.mock.calls[0][0].groups[0].items).toEqual([chat.to, contacts.to]);
});
it("cria agrupador, move pelo seletor e pode cancelar sem gravar", async () => {
  const { dialog, save } = await view();
  await React.act(() =>
    input(
      dialog.querySelector<HTMLInputElement>('[aria-label="Nome do novo agrupador"]')!,
      "Favoritos",
    ),
  );
  await React.act(() =>
    dialog.querySelector<HTMLButtonElement>('button[aria-label="Criar agrupador"]')!.click(),
  );
  const selector = dialog.querySelector<HTMLSelectElement>('[aria-label="Agrupador de Chat"]')!;
  const target = [...selector.options].find((option) => option.text === "Favoritos")!.value;
  await React.act(() => {
    selector.value = target;
    selector.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(selector.value).toBe(target);
  await React.act(() =>
    [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Cancelar")!.click(),
  );
  expect(save).not.toHaveBeenCalled();
});
it("restaura o menu padrão somente quando salva", async () => {
  const { dialog, save } = await view();
  await React.act(() =>
    [...dialog.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Restaurar padrão"))!
      .click(),
  );
  expect(save).not.toHaveBeenCalled();
  await React.act(() =>
    [...dialog.querySelectorAll("button")]
      .find((b) => b.textContent === "Salvar alterações")!
      .click(),
  );
  expect(save).toHaveBeenCalledWith(null, "", "tenant-user");
});

it("arrasta cadastro disponível para um agrupador", async () => {
  const { dialog, save } = await view();
  const source = dialog
    .querySelector('[aria-label="Adicionar Contatos ao menu"]')!
    .closest('[draggable="true"]')!;
  const target = dialog
    .querySelector('[aria-label="Nome do agrupador 1"]')!
    .closest("div.rounded-lg")!;
  const start = new Event("dragstart", { bubbles: true });
  Object.defineProperty(start, "dataTransfer", { value: { setData: vi.fn() } });
  await React.act(() => source.dispatchEvent(start));
  await React.act(() =>
    target.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true })),
  );
  expect(dialog.querySelector('[aria-label="Agrupador de Contatos"]')).not.toBeNull();
  await React.act(() =>
    [...dialog.querySelectorAll("button")]
      .find((b) => b.textContent === "Salvar alterações")!
      .click(),
  );
  expect(save.mock.calls[0][0].groups[0].items).toEqual([chat.to, contacts.to]);
});
it("mostra prévia em árvore antes de salvar e aguarda falha de gravação sem fechar", async () => {
  const { dialog, save } = await view();
  expect(dialog.querySelector('[aria-label="Prévia da sidebar"]')).not.toBeNull();
  await React.act(() =>
    dialog.querySelector<HTMLButtonElement>('[aria-label="Recolher agrupador Chat"]')!.click(),
  );
  expect(
    dialog.querySelector('[aria-label="Expandir agrupador Chat"]')?.getAttribute("aria-expanded"),
  ).toBe("false");
  save.mockImplementation(() => Promise.reject(new Error("Menu atualizado por outra pessoa.")));
  await React.act(async () => {
    [...dialog.querySelectorAll("button")]
      .find((b) => b.textContent === "Salvar alterações")!
      .click();
    await Promise.resolve();
  });
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("outra pessoa");
});

it("opens the same tenant menu editor from a settings context tile", async () => {
  const { dialog, save } = await view(true);
  expect(dialog.textContent).toContain("Configuração de Menu");
  expect(
    document.querySelector('button[aria-label="Configuração de Menu"]')?.textContent,
  ).toContain("Organize o menu compartilhado");
  expect(save).not.toHaveBeenCalled();
});
it("embeds the existing editor without a modal and saves only explicitly", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const save = vi.fn();
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  await React.act(() =>
    root.render(
      <MenuSettings
        inline
        defaults={defaults}
        items={[chat, contacts]}
        layout={null}
        raw="0"
        scope="tenant"
        save={save}
      />,
    ),
  );
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector('[aria-label="Cadastros disponíveis"]')).not.toBeNull();
  expect(save).not.toHaveBeenCalled();
  await React.act(() =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Restaurar padrão")!.click(),
  );
  expect(save).not.toHaveBeenCalled();
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Salvar alterações")!
      .click();
    await Promise.resolve();
  });
  expect(save).toHaveBeenCalledWith(null, "0", "tenant");
});
