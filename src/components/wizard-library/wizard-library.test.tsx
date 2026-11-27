// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { WizardFrame, WizardButton } from "./index";
import { Button } from "../ui-kit";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("isolates wizard dimensions and colors while preserving screen button standards", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await React.act(() =>
      root.render(
        <>
          <WizardFrame>
            <Button className="h-14 text-lg">Avançar</Button>
            <WizardButton variant="outline">Cancelar</WizardButton>
            <Button>Salvar</Button>
          </WizardFrame>
          <Button>Salvar</Button>
        </>,
      ),
    );
    const buttons = host.querySelectorAll("button");
    expect(buttons[0].className).toContain("h-14");
    expect(buttons[0].className).not.toContain("registration-action-button");
    expect(buttons[1].getAttribute("data-cancel-action")).toBe(null);
    expect(buttons[1].className).toContain("bg-transparent");
    expect(buttons[2].className).not.toContain("registration-action-button");
    expect(buttons[3].className).toContain("registration-action-button");
    expect(host.querySelector("[data-wizard-library]")).not.toBe(null);
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
