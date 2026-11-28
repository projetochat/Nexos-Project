// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect } from "vitest";
import { SearchableSelect } from "./searchable-select";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("shows the all label closed and a search field only after opening", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <SearchableSelect
        label="Plataforma"
        value=""
        options={[{ id: "", name: "Todas" }]}
        emptyLabel="Todas"
        query=""
        onQuery={() => {}}
        onChange={() => {}}
        placeholder="Buscar plataforma..."
      />,
    ),
  );
  const field = host.querySelector("input")!;
  expect(field.value).toBe("Todas");
  expect(field.getAttribute("aria-expanded")).toBe("false");
  await React.act(() => field.focus());
  expect(field.value).toBe("");
  expect(field.placeholder).toBe("Buscar plataforma...");
  expect(field.getAttribute("aria-expanded")).toBe("true");
  await React.act(() => field.blur());
  expect(field.value).toBe("Todas");
  await React.act(() => root.unmount());
  host.remove();
});

it("toggles a portaled category list through the arrow without reopening on focus", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <SearchableSelect
        label="Categoria dos ícones"
        value=""
        options={[{ id: "", name: "Todas as categorias" }]}
        emptyLabel="Todas as categorias"
        query=""
        onQuery={() => {}}
        onChange={() => {}}
        portal
      />,
    ),
  );
  const field = host.querySelector("input")!,
    arrow = host.querySelector("button")!;
  await React.act(() => arrow.click());
  expect(field.getAttribute("aria-expanded")).toBe("true");
  expect(document.querySelector("[role=listbox]")).not.toBeNull();
  await React.act(() => arrow.click());
  expect(field.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector("[role=listbox]")).toBeNull();
  expect(field.value).toBe("Todas as categorias");
  await React.act(() => arrow.click());
  expect(field.getAttribute("aria-expanded")).toBe("true");
  await React.act(() => root.unmount());
  host.remove();
});

it.each([false, true])(
  "closes a dialog-launching footer only when opted in (%s)",
  async (closeOnFooterClick) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    let launches = 0;
    await React.act(() =>
      root.render(
        <SearchableSelect
          label="Cadastro"
          value=""
          options={[]}
          query=""
          onQuery={() => {}}
          onChange={() => {}}
          defaultOpen
          fixedFooter
          closeOnFooterClick={closeOnFooterClick}
          footer={
            <button
              type="button"
              onClick={() => {
                launches += 1;
              }}
            >
              Abrir cadastro
            </button>
          }
        />,
      ),
    );
    await React.act(() =>
      [...host.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === "Abrir cadastro")!
        .click(),
    );
    expect(launches).toBe(1);
    expect(host.querySelector("[role=listbox]") !== null).toBe(!closeOnFooterClick);
    await React.act(() => root.unmount());
    host.remove();
  },
);
