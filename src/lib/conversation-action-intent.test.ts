import { afterEach, expect, it, vi } from "vitest";
import { requestConversationAction, takeConversationAction } from "./conversation-action-intent";

afterEach(() => {
  takeConversationAction("tenant", "conversation");
  vi.restoreAllMocks();
});

it("retains a start while departments load and consumes it exactly once", () => {
  requestConversationAction("tenant", "conversation", "start");
  expect(takeConversationAction("tenant", "conversation", { startReady: false })).toBeNull();
  expect(takeConversationAction("other", "conversation")).toBeNull();
  expect(takeConversationAction("tenant", "other")).toBeNull();
  expect(takeConversationAction("tenant", "conversation", { startReady: true })).toBe("start");
  expect(takeConversationAction("tenant", "conversation")).toBeNull();
});

it("expires a held start without renewing its lifetime", () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  requestConversationAction("tenant", "conversation", "start");
  expect(takeConversationAction("tenant", "conversation", { startReady: false })).toBeNull();
  now.mockReturnValue(31000);
  expect(takeConversationAction("tenant", "conversation", { startReady: false })).toBeNull();
  expect(takeConversationAction("tenant", "conversation")).toBeNull();
});

it.each(["close", "transfer"] as const)("does not delay %s while departments load", (action) => {
  requestConversationAction("tenant", "conversation", action);
  expect(takeConversationAction("tenant", "conversation", { startReady: false })).toBe(action);
  expect(takeConversationAction("tenant", "conversation")).toBeNull();
});
