// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { ColorInput } from "./color-input";
it("keeps color preview and hexadecimal in one control and accepts incomplete typed values", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const change = vi.fn();
  try {
    await React.act(() => root.render(<ColorInput label="Cor" value="#12" onChange={change} />));
    const inputs = host.querySelectorAll("input");
    expect(inputs).toHaveLength(2);
    expect(inputs[0].parentElement).toBe(inputs[1].parentElement);
    expect(inputs[0].value).toBe("#ffffff");
    expect(inputs[1].value).toBe("#12");
    await React.act(() =>
      root.render(<ColorInput label="Cor" value="#AABBCC" onChange={change} />),
    );
    expect(inputs[0].value).toBe("#aabbcc");
    expect(inputs[1].value).toBe("#AABBCC");
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
