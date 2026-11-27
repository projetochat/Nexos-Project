// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DepartmentIconSelect } from "@/components/department-icon";

it("uses the same full Lucide catalog and confirms a new icon explicitly", async () => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const changed = vi.fn();

  await act(async () =>
    root.render(<DepartmentIconSelect value="shopping-cart" onChange={changed} />),
  );

  const trigger = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Clique para alterar o ícone"]',
  )!;
  expect(trigger).not.toBeNull();
  await act(async () => trigger.click());
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Buscar ícones"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "MessageCircle",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const option = document.querySelector<HTMLButtonElement>('button[aria-label="Chat"]')!;
  expect(option).not.toBeNull();
  await act(async () => option.click());
  expect(changed).not.toHaveBeenCalled();
  const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent === "Selecionar",
  )!;
  await act(async () => confirm.click());
  expect(changed).toHaveBeenCalledWith("MessageCircle");

  await act(async () => root.unmount());
  host.remove();
});

it("does not offer the icon list when the selector is read only", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const changed = vi.fn();

  await act(async () =>
    root.render(<DepartmentIconSelect value="shopping-cart" onChange={changed} disabled />),
  );

  expect(host.querySelector("button")).toBeNull();
  expect(host.querySelector('[aria-label="Ícone do departamento"]')).not.toBeNull();
  expect(changed).not.toHaveBeenCalled();

  await act(async () => root.unmount());
  host.remove();
});
