// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SwipeRow } from "./swipe-row";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("keeps actions hidden until a left swipe and preserves vertical scrolling", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const action = vi.fn();
  await React.act(async () =>
    root.render(
      <SwipeRow actions={[{ label: "Encerrar", icon: null, onClick: action }]}>
        <a href="#conversation">Conversa</a>
      </SwipeRow>,
    ),
  );
  const button = host.querySelector("button")!,
    layer = button.parentElement!,
    row = host.firstElementChild!;
  const pointer = (type: string, x: number, y: number) => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { pointerType: "touch", clientX: x, clientY: y });
    row.dispatchEvent(event);
  };
  expect(layer.style.visibility).toBe("hidden");
  expect(button.disabled).toBe(true);
  await React.act(async () => {
    pointer("pointerdown", 200, 0);
    pointer("pointermove", 195, 100);
    pointer("pointerup", 195, 100);
  });
  expect(layer.style.visibility).toBe("hidden");
  await React.act(async () => {
    pointer("pointerdown", 200, 0);
    pointer("pointermove", 100, 0);
    pointer("pointerup", 100, 0);
  });
  expect(layer.style.visibility).toBe("visible");
  expect(button.disabled).toBe(false);
  expect(action).not.toHaveBeenCalled();
  await React.act(async () => {
    pointer("pointerdown", 100, 0);
    pointer("pointermove", 200, 0);
    pointer("pointerup", 200, 0);
  });
  expect(layer.style.visibility).toBe("hidden");
  expect(button.disabled).toBe(true);
  await React.act(async () => root.unmount());
  host.remove();
});
it.each(["Encerrar", "Iniciar"])(
  "keeps %s on the right and groups other actions under More",
  async (primary) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const other = vi.fn(),
      main = vi.fn();
    await React.act(async () =>
      root.render(
        <SwipeRow
          primaryActionLabel={primary}
          actions={[
            { label: "Transferir", icon: null, onClick: other },
            { label: primary, icon: null, onClick: main },
            { label: "Fixar", icon: null, onClick: other },
          ]}
        >
          <span>Conversa</span>
        </SwipeRow>,
      ),
    );
    const row = host.firstElementChild!;
    const pointer = (type: string, x: number) => {
      const e = new Event(type, { bubbles: true });
      Object.assign(e, { pointerType: "touch", clientX: x, clientY: 0 });
      row.dispatchEvent(e);
    };
    await React.act(async () => {
      pointer("pointerdown", 200);
      pointer("pointermove", 100);
      pointer("pointerup", 100);
    });
    const layer = row.firstElementChild!;
    const buttons = Array.from(layer.querySelectorAll("button"));
    expect(buttons.map((b) => b.textContent)).toEqual(["Mais", primary]);
    expect(buttons[1].disabled).toBe(false);
    expect(other).not.toHaveBeenCalled();
    expect(main).not.toHaveBeenCalled();
    expect((row.lastElementChild as HTMLElement).style.transform).toBe("translateX(-144px)");
    await React.act(async () => {
      pointer("pointerdown", 100);
      buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    const menu = document.querySelector('[role="menu"]');
    expect(menu?.textContent).toContain("Transferir");
    expect(menu?.textContent).toContain("Fixar");
    await React.act(async () =>
      Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        .find((e) => e.textContent === "Transferir")!
        .click(),
    );
    expect(other).toHaveBeenCalledTimes(1);
    expect(main).not.toHaveBeenCalled();
    await React.act(async () => root.unmount());
    host.remove();
  },
);
it("does not show More when the primary is the only available action", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(async () =>
    root.render(
      <SwipeRow
        primaryActionLabel="Iniciar"
        actions={[{ label: "Iniciar", icon: null, onClick: vi.fn() }]}
      >
        <span>Conversa</span>
      </SwipeRow>,
    ),
  );
  expect(host.querySelector('[aria-label="Mais opções da conversa"]')).toBeNull();
  await React.act(async () => root.unmount());
  host.remove();
});
it("closes the previous conversation when another is swiped", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(async () =>
    root.render(
      <>
        {[1, 2].map((id) => (
          <SwipeRow key={id} actions={[{ label: "Encerrar", icon: null, onClick: vi.fn() }]}>
            <span>Conversa {id}</span>
          </SwipeRow>
        ))}
      </>,
    ),
  );
  const rows = Array.from(host.children);
  const swipe = (row: Element) => {
    for (const [type, x] of [
      ["pointerdown", 200],
      ["pointermove", 100],
      ["pointerup", 100],
    ] as const) {
      const e = new Event(type, { bubbles: true });
      Object.assign(e, { pointerType: "touch", clientX: x, clientY: 0 });
      row.dispatchEvent(e);
    }
  };
  await React.act(async () => swipe(rows[0]));
  expect((rows[0].firstElementChild as HTMLElement).style.visibility).toBe("visible");
  await React.act(async () => swipe(rows[1]));
  expect((rows[0].firstElementChild as HTMLElement).style.visibility).toBe("hidden");
  expect((rows[1].firstElementChild as HTMLElement).style.visibility).toBe("visible");
  await React.act(async () => root.unmount());
  host.remove();
});
it.each(["Iniciar", "Retomar", "Encerrar"])(
  "executes %s once only after completing a full left swipe",
  async (label) => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const action = vi.fn();
    await React.act(async () =>
      root.render(
        <SwipeRow
          executeOnFullSwipe
          primaryActionLabel={label}
          actions={[{ label, icon: null, onClick: action }]}
        >
          <span>Conversa</span>
        </SwipeRow>,
      ),
    );
    const row = host.firstElementChild!;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
    const pointer = (type: string, x: number, y = 0) => {
      const e = new Event(type, { bubbles: true });
      Object.assign(e, { pointerType: "touch", clientX: x, clientY: y });
      row.dispatchEvent(e);
    };
    await React.act(async () => {
      pointer("pointerdown", 350);
      pointer("pointermove", 250);
      pointer("pointerup", 250);
    });
    expect(action).not.toHaveBeenCalled();
    await React.act(async () => {
      pointer("pointerdown", 350);
      pointer("pointermove", 50);
    });
    expect(action).not.toHaveBeenCalled();
    await React.act(async () => {
      pointer("pointerup", 50);
      pointer("pointerup", 50);
    });
    expect(action).not.toHaveBeenCalled();
    expect((row as HTMLElement).style.transform).toBe("translateX(-100%)");
    await React.act(async () => vi.advanceTimersByTime(220));
    expect(action).toHaveBeenCalledTimes(1);
    expect((row.firstElementChild as HTMLElement).style.visibility).toBe("hidden");
    await React.act(async () => {
      pointer("pointerdown", 350);
      pointer("pointermove", 50, 400);
      pointer("pointerup", 50, 400);
    });
    expect(action).toHaveBeenCalledTimes(1);
    await React.act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  },
);
it("keeps other tabs clickable while More is open", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const selectTab = vi.fn();
  await React.act(async () =>
    root.render(
      <>
        <button onClick={selectTab}>Fila</button>
        <SwipeRow
          primaryActionLabel="Encerrar"
          actions={[
            { label: "Encerrar", icon: null, onClick: vi.fn() },
            { label: "Fixar", icon: null, onClick: vi.fn() },
          ]}
        >
          <span>Conversa</span>
        </SwipeRow>
      </>,
    ),
  );
  const row = host.lastElementChild!;
  const pointer = (type: string, x: number) => {
    const e = new Event(type, { bubbles: true });
    Object.assign(e, { pointerType: "touch", clientX: x, clientY: 0 });
    row.dispatchEvent(e);
  };
  await React.act(async () => {
    pointer("pointerdown", 200);
    pointer("pointermove", 100);
    pointer("pointerup", 100);
  });
  await React.act(async () => {
    pointer("pointerdown", 100);
    host
      .querySelector('[aria-label="Mais opções da conversa"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  expect(document.body.style.pointerEvents).not.toBe("none");
  await React.act(async () => {
    host.querySelector("button")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    host.querySelector("button")!.click();
  });
  expect(selectTab).toHaveBeenCalledTimes(1);
  await React.act(async () => root.unmount());
  host.remove();
});

it("follows the finger beyond the action slots and expands the primary action", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const action = vi.fn();
  await React.act(async () =>
    root.render(
      <SwipeRow
        executeOnFullSwipe
        primaryActionLabel="Encerrar"
        actions={[
          { label: "Encerrar", icon: null, onClick: action },
          { label: "Fixar", icon: null, onClick: vi.fn() },
        ]}
      >
        <span>Conversa</span>
      </SwipeRow>,
    ),
  );
  const row = host.firstElementChild as HTMLElement;
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
  const pointer = (type: string, x: number) => {
    const e = new Event(type, { bubbles: true });
    Object.assign(e, { pointerType: "touch", clientX: x, clientY: 0 });
    row.dispatchEvent(e);
  };
  await React.act(async () => pointer("pointerdown", 350));
  for (const distance of [80, 180, 300]) {
    await React.act(async () => pointer("pointermove", 350 - distance));
    expect((row.lastElementChild as HTMLElement).style.transform).toBe(
      `translateX(-${distance}px)`,
    );
    expect((row.firstElementChild as HTMLElement).style.width).toBe(`${Math.max(144, distance)}px`);
  }
  expect(action).not.toHaveBeenCalled();
  await React.act(async () => pointer("pointercancel", 50));
  expect((row.lastElementChild as HTMLElement).style.transform).toBe("");
  expect(action).not.toHaveBeenCalled();
  await React.act(async () => root.unmount());
  host.remove();
});
it("cancels the pending full swipe action when the row is unmounted", async () => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const action = vi.fn();
  await React.act(async () =>
    root.render(
      <SwipeRow
        executeOnFullSwipe
        primaryActionLabel="Encerrar"
        actions={[{ label: "Encerrar", icon: null, onClick: action }]}
      >
        <span>Conversa</span>
      </SwipeRow>,
    ),
  );
  const row = host.firstElementChild!;
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
  await React.act(async () => {
    for (const [type, x] of [
      ["pointerdown", 350],
      ["pointermove", 50],
      ["pointerup", 50],
    ] as const) {
      const e = new Event(type, { bubbles: true });
      Object.assign(e, { pointerType: "touch", clientX: x, clientY: 0 });
      row.dispatchEvent(e);
    }
  });
  await React.act(async () => root.unmount());
  await React.act(async () => vi.advanceTimersByTime(220));
  expect(action).not.toHaveBeenCalled();
  host.remove();
  vi.useRealTimers();
});
