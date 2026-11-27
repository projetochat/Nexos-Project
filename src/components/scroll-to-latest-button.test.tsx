// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ScrollToLatestButton } from "./scroll-to-latest-button";

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("NETWORK_BLOCKED");
    }),
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

async function mount(distance: number) {
  const host = document.createElement("div");
  const scroll = document.createElement("div");
  let top = 1000 - 300 - distance;
  Object.defineProperties(scroll, {
    scrollHeight: { configurable: true, get: () => 1000 },
    clientHeight: { configurable: true, get: () => 300 },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (value) => {
        top = value;
      },
    },
  });
  const scrollTo = vi.fn();
  scroll.scrollTo = scrollTo;
  const add = vi.spyOn(scroll, "addEventListener");
  const remove = vi.spyOn(scroll, "removeEventListener");
  document.body.append(host, scroll);
  const root = createRoot(host);
  await act(async () => root.render(<ScrollToLatestButton scrollRef={{ current: scroll }} />));
  return {
    host,
    scrollTo,
    add,
    remove,
    button: () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Ir para a última mensagem"]'),
    move: async (nextDistance: number) => {
      top = 700 - nextDistance;
      await act(async () => {
        scroll.dispatchEvent(new Event("scroll"));
      });
    },
    close: async () => {
      await act(async () => root.unmount());
      host.remove();
      scroll.remove();
    },
  };
}

it("aparece somente acima de 160px e acompanha a rolagem até o fim", async () => {
  const view = await mount(160);
  try {
    expect(view.button()).toBeNull();
    await view.move(161);
    expect(view.button()).not.toBeNull();
    await view.move(0);
    expect(view.button()).toBeNull();
  } finally {
    await view.close();
  }
});

it("leva ao fim com rolagem suave quando solicitado explicitamente", async () => {
  const view = await mount(400);
  try {
    expect(view.scrollTo).not.toHaveBeenCalled();
    await act(async () => {
      view.button()!.click();
    });
    expect(view.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1000, behavior: "smooth" });
  } finally {
    await view.close();
  }
});

it("respeita a preferência de movimento reduzido", async () => {
  vi.mocked(matchMedia).mockImplementation((query) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  const view = await mount(400);
  try {
    await act(async () => {
      view.button()!.click();
    });
    expect(view.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1000, behavior: "auto" });
  } finally {
    await view.close();
  }
});

it("remove o mesmo listener de scroll ao desmontar", async () => {
  const view = await mount(400);
  const subscriptions = view.add.mock.calls.filter(([event]) => event === "scroll");
  expect(subscriptions.length).toBeGreaterThan(0);
  await view.close();
  for (const [, listener] of subscriptions) {
    expect(
      view.remove.mock.calls.some(([event, removed]) => event === "scroll" && removed === listener),
    ).toBe(true);
  }
});
