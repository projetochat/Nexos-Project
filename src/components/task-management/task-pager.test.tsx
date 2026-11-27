// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { TaskPager } from "./task-ui";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("uses the shared footer while preserving audience pagination options and callbacks", async () => {
  const host = document.createElement("div"),
    root = createRoot(host),
    onPage = vi.fn(),
    onPageSize = vi.fn();
  await React.act(() =>
    root.render(
      <TaskPager
        page={2}
        totalPages={3}
        total={63}
        pageSize={25}
        onPage={onPage}
        onPageSize={onPageSize}
      />,
    ),
  );
  expect(host.querySelector("[data-listing-footer]")).not.toBeNull();
  expect(host.textContent).toContain("Mostrando 25 de 63");
  const quantity = host.querySelector("select")!;
  expect(Array.from(quantity.options).map((option) => option.value)).toEqual(["25", "50", "100"]);
  await React.act(() => {
    quantity.value = "50";
    quantity.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onPageSize).toHaveBeenCalledExactlyOnceWith(50);
  await React.act(() => {
    host.querySelector<HTMLButtonElement>('[aria-label="Página anterior"]')!.click();
    host.querySelector<HTMLButtonElement>('[aria-label="Próxima página"]')!.click();
  });
  expect(onPage.mock.calls.map((call) => call[0])).toEqual([1, 3]);
  await React.act(() => root.unmount());
});

it("keeps page bounds disabled and displays only the last page's visible quantity", async () => {
  const host = document.createElement("div"),
    root = createRoot(host),
    onPage = vi.fn();
  await React.act(() =>
    root.render(
      <TaskPager
        page={3}
        totalPages={3}
        total={63}
        pageSize={25}
        onPage={onPage}
        onPageSize={() => undefined}
      />,
    ),
  );
  expect(host.textContent).toContain("Mostrando 13 de 63");
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Próxima página"]')!.disabled).toBe(
    true,
  );
  await React.act(() =>
    root.render(
      <TaskPager
        page={1}
        totalPages={0}
        total={0}
        pageSize={25}
        onPage={onPage}
        onPageSize={() => undefined}
      />,
    ),
  );
  expect(host.textContent).toContain("Mostrando 0 de 0");
  expect(Array.from(host.querySelectorAll("button")).every((button) => button.disabled)).toBe(true);
  await React.act(() => root.unmount());
});
