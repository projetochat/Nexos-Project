// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), change: vi.fn() }));
vi.mock("./api", () => ({ telemetryLookup: mocks.lookup }));
vi.mock("./access", () => ({ useTelemetryAccess: () => ({ allowed: true, key: "tenant:user" }) }));
import { TelemetryLookup } from "./lookup";
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mocks.lookup.mockResolvedValue({
    items: [
      { id: "one", name: "Mesmo nome" },
      { id: "two", name: "Mesmo nome" },
    ],
    total: 2,
    page: 1,
    pageSize: 25,
    selected: null,
  });
});
afterEach(() => {
  React.act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});
function Form() {
  const [value, setValue] = React.useState("");
  return (
    <TelemetryLookup
      kind="customers"
      label="Cliente"
      value={value}
      onChange={(id) => {
        mocks.change(id);
        setValue(id);
      }}
    />
  );
}
it("uses one search field, selects the exact result and keeps its display name", async () => {
  await React.act(async () => {
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Form />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 5));
  });
  const input = host.querySelector<HTMLInputElement>("[role=combobox]")!;
  expect(host.querySelectorAll("input")).toHaveLength(1);
  expect(host.querySelector("select")).toBeNull();
  await React.act(async () => {
    input.focus();
    await new Promise((r) => setTimeout(r, 5));
  });
  const options = host.querySelectorAll<HTMLButtonElement>("[role=option]");
  expect(options.length).toBe(2);
  await React.act(async () => options[1].click());
  expect(mocks.change).toHaveBeenCalledWith("two");
  expect(input.value).toBe("Mesmo nome");
  expect(host.querySelector("[role=listbox]")).toBeNull();
});
it("supports keyboard selection without submitting the enclosing form", async () => {
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Form />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 5));
  });
  const input = host.querySelector<HTMLInputElement>("[role=combobox]")!;
  await React.act(async () => {
    input.focus();
    await new Promise((r) => setTimeout(r, 5));
  });
  await React.act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );
  expect(mocks.change).toHaveBeenCalledWith("one");
});

it("uses the same single-field presentation in every lookup kind", async () => {
  for (const kind of ["customers", "integrations", "vehicles", "operators"]) {
    await React.act(async () => {
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <TelemetryLookup kind={kind} label={kind} value="" onChange={mocks.change} />
        </QueryClientProvider>,
      );
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(host.querySelectorAll("input")).toHaveLength(1);
    expect(host.querySelector("select")).toBeNull();
  }
});
