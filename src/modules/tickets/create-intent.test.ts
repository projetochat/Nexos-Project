// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import {
  readTicketCreateIntent,
  ticketIntentFingerprint,
  ticketIntentStorageKey,
  writeTicketCreateIntent,
} from "./create-intent";
beforeEach(() => {
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
  sessionStorage.clear();
});
describe("Ticket per-tab durable creation intent", () => {
  it("recovers the same intention after remount without persisting draft or credentials", async () => {
    const key = await ticketIntentStorageKey(["tenant", "u1", "t1", "p1"], "new");
    const fingerprint = await ticketIntentFingerprint({
      title: "Private name",
      departmentId: "d1",
    });
    const intent = { version: 1 as const, key: crypto.randomUUID(), fingerprint };
    writeTicketCreateIntent(sessionStorage, key, intent);
    expect(readTicketCreateIntent(sessionStorage, key)).toEqual(intent);
    expect(sessionStorage.getItem(key)).not.toContain("Private name");
    expect(await ticketIntentFingerprint({ departmentId: "d1", title: "Private name" })).toBe(
      fingerprint,
    );
    expect(await ticketIntentFingerprint({ departmentId: "d2", title: "Private name" })).not.toBe(
      fingerprint,
    );
  });
  it("separates identity, tenant, portal binding and editor origin", async () => {
    const keys = await Promise.all(
      [
        ["tenant", "u1", "t1", "p1"],
        ["tenant", "u2", "t1", "p1"],
        ["tenant", "u1", "t2", "p1"],
        ["tenant", "u1", "t1", "p2"],
      ].map((scope) => ticketIntentStorageKey(scope, "new")),
    );
    expect(new Set(keys).size).toBe(4);
    expect(await ticketIntentStorageKey(["tenant", "u1", "t1", "p1"], "conversation-a")).not.toBe(
      keys[0],
    );
  });
  it("fails closed on corrupt ledger or storage refusal before sending", () => {
    sessionStorage.setItem("fixture", "{}");
    expect(() => readTicketCreateIntent(sessionStorage, "fixture")).toThrow();
    const storage = {
      setItem() {
        throw Error("denied");
      },
    } as unknown as Storage;
    expect(() =>
      writeTicketCreateIntent(storage, "fixture", {
        version: 1,
        key: crypto.randomUUID(),
        fingerprint: "a".repeat(64),
      }),
    ).toThrow("denied");
  });
});
