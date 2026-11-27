// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
const hostId = "a".repeat(64);
vi.mock("../ui-bundle-identity", () => ({ expectedUiBundleId: () => "a".repeat(64) }));
afterEach(() => {
  document.head.innerHTML = "";
  vi.resetModules();
});
function descriptor() {
  return {
    schemaVersion: 1,
    snapshotId: "b".repeat(64),
    hostBundleId: hostId,
    modules: {
      chat: {
        artifactId: "c".repeat(64),
        version: "1.0.0",
        exports: ["ui_chat_inbox_InboxIndex"],
        stylesheets: ["workspace.css"],
      },
    },
  };
}
describe("document-pinned independent UI", () => {
  it("retains the initial snapshot when hydration reconciles the inert head script", async () => {
    const { currentIndependentUiSnapshot } = await import("./runtime");
    const script = document.createElement("script");
    script.id = "trixus-ui-snapshot";
    script.type = "application/json";
    script.textContent = JSON.stringify(descriptor());
    document.head.append(script);
    const initial = currentIndependentUiSnapshot();
    script.textContent = "(function(){/* another head script */})()";
    expect(currentIndependentUiSnapshot()).toBe(initial);
    expect(currentIndependentUiSnapshot().modules.chat.artifactId).toBe("c".repeat(64));
  });
  it("rejects a descriptor for another host before loading any external code", async () => {
    const { validateIndependentUiSnapshot } = await import("./runtime");
    expect(() =>
      validateIndependentUiSnapshot({ ...descriptor(), hostBundleId: "d".repeat(64) }),
    ).toThrow("UI_HOST_RELEASE_MISMATCH");
  });
});
