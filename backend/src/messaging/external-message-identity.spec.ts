import { describe, expect, it, vi } from "vitest";
import {
  findExternalMessage,
  ExternalMessageIdentityPendingError,
  assertExternalMessageTransport,
} from "./external-message-identity";
const event = {
  tenantId: "tenant-a",
  connectionId: "destination",
  providerOriginConnectionId: "origin",
};
const args = {
  where: { connectionId: "destination", providerMessageId: "external-1" },
  select: { id: true },
};
describe("external message identity after migration", () => {
  it("selects the exact immutable origin when histories share an external ID", async () => {
    const db = {
      message: {
        findMany: vi.fn().mockResolvedValue([{ id: "a", externalIdentityOrigin: "origin" }]),
      },
    };
    expect((await findExternalMessage(db as never, event, args)).id).toBe("a");
    expect(db.message.findMany.mock.calls[0][0].where.AND[0]).toEqual({
      tenantId: "tenant-a",
      externalIdentityOrigin: { in: ["origin", "legacy:origin"] },
    });
    expect(db.message.findMany).toHaveBeenCalledTimes(1);
  });
  it("retains an ambiguous event rather than selecting an arbitrary history", async () => {
    const db = {
      message: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ id: "a" }, { id: "b" }]),
      },
    };
    await expect(findExternalMessage(db as never, event, args)).rejects.toBeInstanceOf(
      ExternalMessageIdentityPendingError,
    );
  });
  it("accepts the pre-upgrade baseline only for its own origin", async () => {
    const row = { id: "a", externalIdentityOrigin: "legacy:origin" };
    const db = {
      message: { findMany: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([row]) },
    };
    expect(await findExternalMessage(db as never, event, args)).toEqual(row);
  });
  it("does not identify a different provider account as the same message", async () => {
    const db = {
      message: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ id: "a", externalIdentityOrigin: "other" }]),
      },
      messageExternalOrigin: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            providerType: "EVOLUTION",
            ownerPhoneNormalized: "5511999999999",
          })
          .mockResolvedValueOnce({
            providerType: "EVOLUTION",
            ownerPhoneNormalized: "5521999999999",
          }),
      },
    };
    await expect(findExternalMessage(db as never, event, args)).rejects.toBeInstanceOf(
      ExternalMessageIdentityPendingError,
    );
  });
  it("recognizes a compatible same-account reconnect without rewriting the ID", async () => {
    const row = { id: "a", externalIdentityOrigin: "old" };
    const db = {
      message: { findMany: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([row]) },
      messageExternalOrigin: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ providerType: "EVOLUTION", ownerPhoneNormalized: "5511999999999" }),
      },
    };
    expect(await findExternalMessage(db as never, event, args)).toEqual(row);
  });
  it("returns no message when no matching ID exists", async () => {
    const db = { message: { findMany: vi.fn().mockResolvedValue([]) } };
    expect(await findExternalMessage(db as never, event, args)).toBeNull();
    for (const [query] of db.message.findMany.mock.calls)
      expect(query.where.AND[0].tenantId).toBe("tenant-a");
  });
});

describe("transport permissions of transferred histories", () => {
  it("does not send a mutation for an original message through a different account", async () => {
    const db = {
      messageExternalOrigin: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ providerType: "EVOLUTION", ownerPhoneNormalized: "5511999999999" }),
      },
    };
    await expect(
      assertExternalMessageTransport(
        db as never,
        { tenantId: "tenant-a", externalIdentityOrigin: "origin" },
        { id: "destination", providerType: "EVOLUTION", ownerPhoneNormalized: "5521999999999" },
      ),
    ).rejects.toMatchObject({ response: { code: "MIGRATED_MESSAGE_TRANSPORT_MISMATCH" } });
    expect(
      db.messageExternalOrigin.findUnique.mock.calls[0][0].where.tenantId_originId.tenantId,
    ).toBe("tenant-a");
  });
  it("allows the same provider account after reconnect", async () => {
    const db = {
      messageExternalOrigin: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ providerType: "EVOLUTION", ownerPhoneNormalized: "5511999999999" }),
      },
    };
    await expect(
      assertExternalMessageTransport(
        db as never,
        { tenantId: "tenant-a", externalIdentityOrigin: "origin" },
        { id: "destination", providerType: "EVOLUTION", ownerPhoneNormalized: "5511999999999" },
      ),
    ).resolves.toBeUndefined();
  });
});
