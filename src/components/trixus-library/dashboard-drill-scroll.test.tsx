// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardDrillScroll } from "./dashboard-drill-scroll";
import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
afterEach(() => {
  if (root) React.act(() => root.unmount());
  document.body.replaceChildren();
});
it("caps the scroll area at 70% and appends bounded pages without navigation buttons", async () => {
  const api = vi.fn(async ({ page }: { page: number }) => ({
    items: page === 1 ? [{ id: "one" }] : [{ id: "two" }],
    total: 2,
    pageSize: 1,
  }));
  function View() {
    const query = useDashboardDrillPages({ queryKey: ["scope-a"], enabled: true, queryFn: api });
    return (
      <DashboardDrillScroll {...query}>
        {query.data?.items.map((item) => (
          <p key={item.id}>{item.id}</p>
        ))}
      </DashboardDrillScroll>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => {
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <View />
      </QueryClientProvider>,
    );
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const region = host.querySelector<HTMLElement>('[role="region"]')!;
  expect(region.style.maxHeight).toBe("70dvh");
  expect(region.style.overflowY).toBe("auto");
  expect(api).toHaveBeenCalledTimes(1);
  await React.act(async () => {
    region.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(api).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("one");
  expect(host.textContent).toContain("two");
  await React.act(async () => {
    region.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  expect(api).toHaveBeenCalledTimes(2);
  expect(host.textContent).not.toMatch(/Anterior|Próximo/);
});
it("keeps loaded records on a subsequent-page failure and permits retry", async () => {
  let fail = true;
  const api = vi.fn(async ({ page }: { page: number }) => {
    if (page === 2 && fail) throw new Error("temporary");
    return { items: [{ id: page === 1 ? "first" : "second" }], total: 2, pageSize: 1 };
  });
  function View() {
    const query = useDashboardDrillPages({
      queryKey: ["scope-error"],
      enabled: true,
      queryFn: api,
    });
    return (
      <DashboardDrillScroll {...query}>
        {query.data?.items.map((item) => (
          <p key={item.id}>{item.id}</p>
        ))}
      </DashboardDrillScroll>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () =>
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <View />
      </QueryClientProvider>,
    ),
  );
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const region = host.querySelector<HTMLElement>('[role="region"]')!;
  await React.act(async () => {
    region.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(host.textContent).toContain("first");
  expect(host.textContent).toContain("Tentar carregar novamente");
  fail = false;
  await React.act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(host.textContent).toContain("first");
  expect(host.textContent).toContain("second");
});
