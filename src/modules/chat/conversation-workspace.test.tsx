// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ConversationWorkspace } from "./conversation-workspace";
it("retains sidebar DOM and draft through loading and other protocols, but resets for a different contact", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let mounts = 0;
  function Sidebar() {
    const [filter, setFilter] = React.useState("");
    React.useEffect(() => {
      mounts++;
    }, []);
    return (
      <aside>
        <input
          aria-label="protocol filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </aside>
    );
  }
  const view = (key: string, content: string) => (
    <ConversationWorkspace sidebar={<Sidebar key={key} />}>{content}</ConversationWorkspace>
  );
  try {
    await React.act(() => root.render(view("contact-a", "protocol-1")));
    const panel = host.querySelector("aside");
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "000");
    await React.act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
    await React.act(() => root.render(view("contact-a", "loading")));
    expect(host.querySelector("aside")).toBe(panel);
    await React.act(() => root.render(view("contact-a", "protocol-2")));
    expect(host.querySelector("aside")).toBe(panel);
    expect(host.querySelector("input")?.value).toBe("000");
    expect(mounts).toBe(1);
    await React.act(() => root.render(view("contact-b", "protocol-3")));
    expect(host.querySelector("aside")).not.toBe(panel);
    expect(host.querySelector("input")?.value).toBe("");
    expect(mounts).toBe(2);
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
