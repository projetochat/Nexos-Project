// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogIconPicker, CatalogIcon } from "./catalog-icon-picker";
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});
function render(onChange: (value: string) => void) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<CatalogIconPicker value="Package" onChange={onChange} />));
}
function click(label: string) {
  const element = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.getAttribute("aria-label") === label || el.textContent?.trim() === label,
  );
  expect(element).toBeDefined();
  act(() => element!.click());
}
function type(label: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  expect(input).not.toBeNull();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("seletor de ícones do catálogo", () => {
  it("confirma seleção e filtra categoria sem salvar antecipadamente", () => {
    const onChange = vi.fn();
    render(onChange);
    click("Alterar ícone");
    act(() =>
      document.querySelector<HTMLInputElement>('[aria-label="Categoria dos ícones"]')!.click(),
    );
    const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
      (el) => el.textContent === "Social",
    );
    expect(option).toBeDefined();
    act(() => option!.click());
    type("Buscar ícones", "MessageCircle");
    expect(document.querySelector('[aria-label="Clínica"]')).toBeNull();
    click("Chat");
    expect(onChange).not.toHaveBeenCalled();
    click("Selecionar");
    expect(onChange).toHaveBeenCalledWith("MessageCircle");
  });
  it("cancelar preserva seleção anterior e reabrir descarta o rascunho", () => {
    const onChange = vi.fn();
    render(onChange);
    click("Alterar ícone");
    type("Buscar ícones", "clínica");
    click("Clínica");
    click("Cancelar");
    expect(onChange).not.toHaveBeenCalled();
    click("Alterar ícone");
    click("Selecionar");
    expect(onChange).toHaveBeenCalledWith("Package");
  });
  it("finds an icon outside the former subset and clears search with its X", () => {
    const onChange = vi.fn();
    render(onChange);
    click("Alterar ícone");
    type("Buscar ícones", "satellite dish");
    click("SatelliteDish");
    expect(onChange).not.toHaveBeenCalled();
    click("Selecionar");
    expect(onChange).toHaveBeenCalledWith("SatelliteDish");
    click("Alterar ícone");
    type("Buscar ícones", "coração");
    expect(document.querySelector<HTMLInputElement>('[aria-label="Buscar ícones"]')!.value).toBe(
      "coração",
    );
    const clear = document.querySelector<HTMLButtonElement>('[aria-label="Limpar busca"]');
    expect(clear).not.toBeNull();
    act(() => clear!.click());
    expect(document.querySelector<HTMLInputElement>('[aria-label="Buscar ícones"]')!.value).toBe(
      "",
    );
  });
  it("reaches the final icon through virtual scrolling instead of truncating the catalog", () => {
    render(vi.fn());
    click("Alterar ícone");
    const viewport = document.querySelector<HTMLDivElement>(
      '[aria-label="Catálogo de ícones Lucide"]',
    )!;
    expect(document.body.textContent).toContain("1688 de 1688");
    expect(viewport.querySelectorAll("button").length).toBeLessThan(100);
    act(() => {
      viewport.scrollTop = Math.ceil(1688 / 8) * 44 - 320;
      viewport.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    expect(document.querySelector('[aria-label="ZoomOut"]')).not.toBeNull();
  });
  it("renders saved aliases and new canonical icons without using Package as fallback", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <>
          <CatalogIcon name="Layers3" />
          <CatalogIcon name="SatelliteDish" />
        </>,
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(host.querySelector("svg.lucide-layers")).not.toBeNull();
    expect(host.querySelector("svg.lucide-satellite-dish")).not.toBeNull();
    expect(host.querySelector("svg.lucide-package")).toBeNull();
  });
  it("exposes a preview trigger and confirms only after explicit selection", () => {
    const onChange = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<CatalogIconPicker value="Layers3" preview onChange={onChange} />));
    click("Selecionar ícone do produto");
    click("Selecionar");
    expect(onChange).toHaveBeenCalledWith("Layers3");
  });
});
