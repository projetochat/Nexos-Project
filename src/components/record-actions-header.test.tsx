// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { RecordActionsHeader } from "./record-actions-header";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("follows the widest permitted action group and recalculates after actions disappear", async () => {
  const rect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      const x = Number(this.dataset.x ?? 0),
        width = this.tagName === "TH" ? 300 : this.tagName === "BUTTON" ? 36 : 0;
      return {
        x,
        left: x,
        right: x + width,
        y: 0,
        top: 0,
        bottom: 36,
        width,
        height: 36,
        toJSON() {},
      } as DOMRect;
    });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const table = (many: boolean) => (
    <table>
      <thead>
        <tr>
          <RecordActionsHeader>Ações</RecordActionsHeader>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <button data-x="250">Ver</button>
          </td>
        </tr>
        {many && (
          <tr>
            <td>
              {[100, 144, 188, 232].map((x) => (
                <button key={x} data-x={x}>
                  Ação
                </button>
              ))}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
  try {
    await React.act(async () => root.render(table(true)));
    expect((host.querySelector("th span") as HTMLElement).style.left).toBe("34px");
    expect(host.querySelector("button")?.getAttribute("style")).toBeNull();
    await React.act(async () => {
      root.render(table(false));
      await Promise.resolve();
    });
    expect((host.querySelector("th span") as HTMLElement).style.left).toBe("118px");
  } finally {
    await React.act(() => root.unmount());
    host.remove();
    rect.mockRestore();
  }
});
