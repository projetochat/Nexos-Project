// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect } from "vitest";
import { BotFlowEditor } from "./bot-flow-editor";
import type { BotFlowGraph } from "../../../backend/src/bot-flows/bot-flow-policy";
it("creates and connects nodes in a controlled draft without publishing or sending", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let current: BotFlowGraph = { nodes: [{ id: "start", type: "start", x: 40, y: 70 }], edges: [] };
  function Harness() {
    const [graph, setGraph] = React.useState(current);
    return (
      <BotFlowEditor
        value={graph}
        onChange={(next) => {
          current = next;
          setGraph(next);
        }}
      />
    );
  }
  try {
    await React.act(async () => root.render(<Harness />));
    await React.act(async () =>
      host
        .querySelector<HTMLButtonElement>('.bot-flow-palette button[data-node-kind="message"]')!
        .click(),
    );
    expect(current.nodes).toHaveLength(2);
    const text = host.querySelector("textarea")!;
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        text,
        "Olá",
      );
      text.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(current.nodes[1].text).toBe("Olá");
    await React.act(async () =>
      host.querySelector<HTMLButtonElement>('.bot-flow-node[data-node-kind="start"]')!.click(),
    );
    await React.act(async () =>
      Array.from(host.querySelectorAll("button"))
        .find((button) => button.textContent === "Conectar etapa")!
        .click(),
    );
    expect(current.edges).toHaveLength(1);
    expect(current.edges[0]).toMatchObject({ source: "start", target: current.nodes[1].id });
    expect(host.querySelectorAll(".bot-flow-wire")).toHaveLength(1);
    await React.act(async () =>
      root.render(
        <BotFlowEditor
          value={current}
          onChange={() => {
            throw new Error("readonly mutation");
          }}
          readOnly
        />,
      ),
    );
    expect(host.querySelector(".bot-flow-palette")).toBeNull();
    expect(host.textContent).not.toContain("Excluir etapa");
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
});
