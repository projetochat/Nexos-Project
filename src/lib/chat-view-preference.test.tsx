// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const route = vi.hoisted(() => ({ pathname: "/chat", navigate: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => route.navigate,
  useRouterState: ({
    select,
  }: {
    select: (value: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: route.pathname } }),
}));
import { chatViewPreferenceKey, useChatKanbanPreference } from "./chat-view-preference";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
function Probe() {
  const [kanban, setKanban] = useChatKanbanPreference("user", "tenant");
  return <button onClick={() => setKanban(!kanban)}>{kanban ? "kanban" : "chat"}</button>;
}
beforeEach(() => {
  route.pathname = "/chat";
  route.navigate.mockReset();
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  host.remove();
});
it("uses the Kanban URL after a refresh and returns to the Chat URL explicitly", async () => {
  route.pathname = "/chat/kanban";
  await React.act(async () => root.render(<Probe />));
  expect(host.textContent).toBe("kanban");
  await React.act(async () => host.querySelector("button")!.click());
  expect(route.navigate).toHaveBeenCalledWith({ to: "/chat" });
});
it("does not let an obsolete local preference override the current URL", async () => {
  localStorage.setItem(chatViewPreferenceKey("user", "tenant")!, "kanban");
  await React.act(async () => root.render(<Probe />));
  expect(host.textContent).toBe("chat");
  await React.act(async () => host.querySelector("button")!.click());
  expect(route.navigate).toHaveBeenCalledWith({ to: "/chat/kanban" });
});
