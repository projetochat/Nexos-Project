// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import {
  ChatDepartmentPreferences,
  type ChatDepartmentPreferencesHandle,
} from "./chat-department-preferences";
const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({
  organizationApi: {
    myChatDepartmentPreferences: api.read,
    saveMyChatDepartmentPreferences: api.save,
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  moduleSessionQueryKey: () => ["chat", "tenant-a", "user-a"],
  captureUnifiedSessionRequestGuard: () => () => {},
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});
async function setup() {
  const options = [
    {
      id: "instance-a",
      name: "Instância A",
      departments: [{ id: "department-a", name: "Suporte" }],
      favoriteDepartmentId: null,
    },
  ];
  api.read.mockResolvedValue(options);
  api.save.mockResolvedValue([{ ...options[0], favoriteDepartmentId: "department-a" }]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const handle = React.createRef<ChatDepartmentPreferencesHandle>();
  const changed = vi.fn();
  await React.act(async () => {
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ChatDepartmentPreferences ref={handle} onStateChange={changed} />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 15));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
  return { handle, changed };
}
async function select() {
  await React.act(async () => {
    const s = host.querySelector("select")!;
    s.value = "department-a";
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
it("keeps selections as draft and lets the tab-level Cancel discard them without a write", async () => {
  const { handle, changed } = await setup();
  await select();
  expect(api.save).not.toHaveBeenCalled();
  expect(changed).toHaveBeenLastCalledWith({ dirty: true, ready: true });
  await React.act(async () => handle.current!.cancel());
  expect(host.querySelector("select")!.value).toBe("");
  expect(api.save).not.toHaveBeenCalled();
  expect(
    [...host.querySelectorAll("button")].some((b) => b.textContent === "Salvar alterações"),
  ).toBe(false);
});
it("persists the draft only through the tab-level save handle", async () => {
  const { handle, changed } = await setup();
  await select();
  await React.act(async () => handle.current!.save());
  expect(api.save).toHaveBeenCalledExactlyOnceWith([
    { connectionId: "instance-a", departmentId: "department-a" },
  ]);
  expect(changed).toHaveBeenLastCalledWith({ dirty: false, ready: true });
});
it("propagates a failed save and preserves the pending choice for retry", async () => {
  const { handle } = await setup();
  await select();
  api.save.mockRejectedValueOnce(new Error("Falha temporária"));
  await React.act(async () => {
    await expect(handle.current!.save()).rejects.toThrow("Falha temporária");
  });
  expect(host.querySelector("select")!.value).toBe("department-a");
});
