// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
import { RefreshButton, RefreshContent } from "./refresh-button";
import { useManualRefresh } from "@/hooks/use-manual-refresh";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
afterEach(() => {
  React.act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});
it("shows progress, preserves a mounted draft, and does not execute twice", async () => {
  vi.useFakeTimers();
  const operation = vi.fn(async () => {});
  function Probe() {
    const refresh = useManualRefresh();
    return (
      <>
        <RefreshButton refresh={refresh} onRefresh={operation} />
        <RefreshContent refreshing={refresh.refreshing}>
          <input aria-label="Rascunho" defaultValue="Texto preservado" />
        </RefreshContent>
      </>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root.render(<Probe />));
  const input = host.querySelector("input")!,
    button = host.querySelector("button")!;
  await React.act(async () => {
    button.click();
    button.click();
  });
  expect(operation).toHaveBeenCalledOnce();
  expect(button.disabled).toBe(true);
  expect(button.textContent).toContain("Atualizando...");
  expect(host.querySelector("[role=status]")).not.toBeNull();
  expect(input.closest("[hidden]")).toBeNull();
  expect(input.closest("[inert]")).not.toBeNull();
  expect(host.querySelectorAll("[data-refresh-content] input")).toHaveLength(1);
  expect(host.querySelectorAll(".h-24")).toHaveLength(0);
  await React.act(() => vi.advanceTimersByTimeAsync(500));
  expect(button.disabled).toBe(false);
  expect(host.querySelector("input")).toBe(input);
  expect(input.value).toBe("Texto preservado");
  expect(input.closest("[hidden]")).toBeNull();
  expect(input.closest("[inert]")).toBeNull();
  expect(host.querySelector("[role=status]")).toBeNull();
});
it("keeps the Chat variant icon-only and accessible", async () => {
  function Probe() {
    const refresh = useManualRefresh();
    return <RefreshButton refresh={refresh} iconOnly onRefresh={() => {}} />;
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root.render(<Probe />));
  const button = host.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("Atualizar");
  expect(button.textContent).toBe("");
  expect(button.querySelector("svg")).not.toBeNull();
});

it("uses the record-action background and icon-only presentation in cards", async () => {
  function Probe() {
    const refresh = useManualRefresh();
    return <RefreshButton context="card" refresh={refresh} onRefresh={() => {}} />;
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root.render(<Probe />));
  const button = host.querySelector("button")!;
  expect(button.textContent).toBe("");
  expect(button.classList.contains("record-action-button")).toBe(true);
  expect(button.getAttribute("aria-label")).toBe("Atualizar");
  expect(button.title).toBe("Atualizar");
  expect(button.querySelector("svg")).not.toBeNull();
});

it("refreshes only its card without a minimum delay or blocking another card", async () => {
  vi.useFakeTimers();
  let resolve!: () => void;
  const pending = new Promise<void>((done) => {
    resolve = done;
  });
  const operation = vi.fn(() => pending),
    other = vi.fn(async () => {});
  function Probe() {
    const page = useManualRefresh();
    return (
      <>
        <RefreshButton context="card" refresh={page} title="Card A" onRefresh={operation} />
        <RefreshButton context="card" refresh={page} title="Card B" onRefresh={other} />
        <RefreshContent refreshing={page.refreshing}>
          <input defaultValue="Conteúdo preservado" />
        </RefreshContent>
      </>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root.render(<Probe />));
  const [first, second] = host.querySelectorAll("button"),
    content = host.querySelector("input")!;
  const started = Date.now();
  await React.act(async () => {
    first.click();
    first.click();
  });
  expect(operation).toHaveBeenCalledOnce();
  expect(first.disabled).toBe(true);
  expect(second.disabled).toBe(false);
  expect(host.querySelector("[role=status]")).toBeNull();
  expect(content.closest("[hidden]")).toBeNull();
  await React.act(async () => {
    second.click();
  });
  expect(other).toHaveBeenCalledOnce();
  expect(second.disabled).toBe(false);
  await React.act(async () => resolve());
  expect(first.disabled).toBe(false);
  expect(Date.now()).toBe(started);
  expect(vi.getTimerCount()).toBe(0);
  expect(host.querySelector("input")).toBe(content);
});

it("preserves the screen-specific indicators and table instead of inserting generic cards", async () => {
  vi.useFakeTimers();
  function Probe() {
    const refresh = useManualRefresh();
    return (
      <>
        <RefreshButton refresh={refresh} onRefresh={async () => {}} />
        <RefreshContent refreshing={refresh.refreshing}>
          <div data-card-grid="widgets">
            {Array.from({ length: 6 }, (_, id) => (
              <article key={id}>Indicador {id}</article>
            ))}
          </div>
          <table>
            <tbody>
              <tr>
                <td>Registro</td>
              </tr>
            </tbody>
          </table>
        </RefreshContent>
      </>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root.render(<Probe />));
  const cards = [...host.querySelectorAll("article")],
    table = host.querySelector("table");
  await React.act(async () => host.querySelector("button")!.click());
  expect([...host.querySelectorAll("article")]).toEqual(cards);
  expect(host.querySelector("table")).toBe(table);
  expect(host.querySelectorAll("td")).toHaveLength(1);
  expect(host.querySelector("[data-refresh-content]")?.hasAttribute("inert")).toBe(true);
  expect(host.querySelector("[hidden]")).toBeNull();
  await React.act(() => vi.advanceTimersByTimeAsync(500));
  expect(host.querySelector("[data-refresh-content]")?.hasAttribute("inert")).toBe(false);
  expect([...host.querySelectorAll("article")]).toEqual(cards);
});
