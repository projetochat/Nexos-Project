// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { CONVERSATION_REFRESHED_EVENT, refreshInboxData } from "./refresh-inbox";

describe("refreshInboxData", () => {
  it("refetches only the current list, open conversation and its messages", async () => {
    const listKey = ["trixus", "conversations", { tab: "standby", instance: "vocical" }] as const;
    const queryClient = {
      refetchQueries: vi.fn().mockResolvedValue(undefined),
    };

    await expect(
      refreshInboxData(queryClient as never, listKey, "conversation-a"),
    ).resolves.toBeUndefined();
    expect(queryClient.refetchQueries).toHaveBeenCalledWith(
      {
        queryKey: listKey,
        exact: true,
        type: "active",
      },
      { throwOnError: true },
    );
    expect(queryClient.refetchQueries).toHaveBeenCalledWith(
      {
        queryKey: ["trixus", "conversations", "conversation-a"],
        exact: false,
        type: "active",
      },
      { throwOnError: true },
    );
    expect(queryClient.refetchQueries).toHaveBeenCalledWith(
      {
        queryKey: ["trixus", "messages", "conversation-a"],
        exact: false,
        type: "active",
      },
      { throwOnError: true },
    );
    expect(queryClient.refetchQueries).toHaveBeenCalledTimes(3);
  });

  it("requests scrolling only after all refreshes succeed, even with unchanged messages", async () => {
    const listener = vi.fn();
    window.addEventListener(CONVERSATION_REFRESHED_EVENT, listener);
    try {
      const client = { refetchQueries: vi.fn().mockResolvedValue(undefined) };
      await refreshInboxData(client as never, ["list"], "open");
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].detail.conversationId).toBe("open");
      client.refetchQueries.mockRejectedValueOnce(new Error("offline"));
      await expect(refreshInboxData(client as never, ["list"], "open")).rejects.toThrow("offline");
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(CONVERSATION_REFRESHED_EVENT, listener);
    }
  });

  it("refetches only the current list when no conversation is open", async () => {
    const listKey = ["trixus", "conversations", { tab: "leads" }] as const;
    const queryClient = { refetchQueries: vi.fn().mockResolvedValue(undefined) };

    await refreshInboxData(queryClient as never, listKey);

    expect(queryClient.refetchQueries).toHaveBeenCalledTimes(1);
    expect(queryClient.refetchQueries).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: listKey, exact: true }),
      { throwOnError: true },
    );
  });
});
