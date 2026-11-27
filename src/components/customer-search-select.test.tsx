// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect } from "vitest";
import { CustomerSearchSelect } from "./customer-search-select";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("requires a selected customer and preserves all option without exposing a second control", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <CustomerSearchSelect
        value=""
        onChange={() => {}}
        options={[{ id: "one", name: "São José" }]}
        required
      />,
    ),
  );
  const input = host.querySelector<HTMLInputElement>("input")!;
  expect(host.querySelectorAll("input")).toHaveLength(1);
  expect(input.validity.customError).toBe(true);
  await React.act(() =>
    root.render(
      <CustomerSearchSelect
        value="one"
        onChange={() => {}}
        options={[{ id: "one", name: "São José" }]}
        required
      />,
    ),
  );
  expect(input.value).toBe("São José");
  expect(input.validity.customError).toBe(false);
  await React.act(() => root.unmount());
  host.remove();
});
