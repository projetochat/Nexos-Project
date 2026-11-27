// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chatViewPreferenceKey, useChatKanbanPreference } from "./chat-view-preference";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
function Probe({ user = "user-a", tenant = "tenant-a" }: { user?: string; tenant?: string }) {
  const [kanban, setKanban] = useChatKanbanPreference(user, tenant);
  return <button onClick={() => setKanban(!kanban)}>{kanban ? "kanban" : "chat"}</button>;
}
beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
async function render(user = "user-a", tenant = "tenant-a") {
  await React.act(async () => root.render(<Probe user={user} tenant={tenant} />));
}
async function toggle() {
  await React.act(async () => host.querySelector("button")!.click());
}
it("restores Kanban after remount and preserves explicit return to Chat", async () => {
  await render();
  await toggle();
  expect(host.textContent).toBe("kanban");
  await React.act(async () => root.unmount());
  root = createRoot(host);
  await render();
  expect(host.textContent).toBe("kanban");
  await toggle();
  await React.act(async () => root.unmount());
  root = createRoot(host);
  await render();
  expect(host.textContent).toBe("chat");
});
it("keeps the preference isolated by user and tenant", async () => {
  await render();
  await toggle();
  await render("user-a", "tenant-b");
  expect(host.textContent).toBe("chat");
  await render("user-b", "tenant-a");
  expect(host.textContent).toBe("chat");
  await render();
  expect(host.textContent).toBe("kanban");
  expect(chatViewPreferenceKey(undefined, "tenant-a")).toBeNull();
});
it("keeps navigation usable when browser storage is unavailable", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  await render();
  await toggle();
  expect(host.textContent).toBe("kanban");
  await toggle();
  expect(host.textContent).toBe("chat");
});
