import { UnsupportedMediaTypeException } from "@nestjs/common";
import { MessagingProviderError, MessagingErrorCode } from "./messaging.contracts";
import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { ConnectionMigrationMedia } from "./connection-migration-media";
const bytes = Buffer.from("%PDF-1.4\noriginal");
const checksum = createHash("sha256").update(bytes).digest("hex");
function fixture() {
  const message = {
    id: "message",
    tenantId: "tenant",
    conversationId: "conversation",
    connectionId: "destination",
    direction: "INBOUND",
    type: "DOCUMENT",
    externalMessageId: "provider-id",
    providerChatId: "559999@s.whatsapp.net",
    mediaStorageKey: null as string | null,
    mediaChecksum: null as string | null,
    interactiveData: null as never,
    mediaMimeType: "application/pdf",
    mediaFileName: "file.pdf",
    updatedAt: new Date(),
  };
  const db = {
    messagingConnection: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ providerType: "EVOLUTION", externalReference: "destination-account" }),
    },
    outboxEvent: { findMany: vi.fn().mockResolvedValue([]) },
    message: {
      findMany: vi.fn().mockResolvedValue([message]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const evolution = {
    findMessages: vi.fn().mockResolvedValue([
      {
        key: { id: "provider-id", remoteJid: "559999@s.whatsapp.net", fromMe: false },
        message: { documentMessage: {} },
      },
    ]),
    getBase64FromMediaMessage: vi
      .fn()
      .mockResolvedValue({ body: bytes, mimeType: "application/pdf", fileName: "file.pdf" }),
  };
  const storage = {
    readObject: vi.fn().mockResolvedValue(bytes),
    storeDownloaded: vi.fn().mockResolvedValue({
      objectKey: "stored-original",
      checksum,
      mimeType: "application/pdf",
      fileName: "file.pdf",
      sizeBytes: bytes.length,
    }),
  };
  const source = {
    id: "source",
    tenantId: "tenant",
    providerType: "EVOLUTION",
    externalReference: "original-account",
  };
  return {
    db,
    evolution,
    storage,
    message,
    source,
    run: () =>
      new ConnectionMigrationMedia(db as never, evolution as never, storage as never).preserve(
        source as never,
        ["message"],
      ),
  };
}
describe("migration media preservation", () => {
  it("retrieves a missing historical file from the origin, verifies bytes and keeps message identity", async () => {
    const f = fixture();
    await f.run();
    expect(f.evolution.findMessages).toHaveBeenCalledWith(
      expect.objectContaining({ instanceName: "original-account", messageId: "provider-id" }),
    );
    expect(f.db.message.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "message", tenantId: "tenant" }),
        data: expect.objectContaining({
          mediaStorageKey: "stored-original",
          mediaChecksum: checksum,
        }),
      }),
    );
  });
  it("keeps verified files without calling the provider", async () => {
    const f = fixture();
    f.message.mediaStorageKey = "existing";
    f.message.mediaChecksum = checksum;
    await f.run();
    expect(f.evolution.findMessages).not.toHaveBeenCalled();
    expect(f.storage.storeDownloaded).not.toHaveBeenCalled();
  });
  it("recovers a missing local object before origin disconnection", async () => {
    const f = fixture();
    f.message.mediaStorageKey = "missing";
    f.storage.readObject.mockRejectedValueOnce(
      Object.assign(new Error("missing"), { code: "ENOENT" }),
    );
    await f.run();
    expect(f.storage.storeDownloaded).toHaveBeenCalledOnce();
  });
  it("refuses a mismatched provider message instead of deleting the only source", async () => {
    const f = fixture();
    f.evolution.findMessages.mockResolvedValue([
      { key: { id: "wrong", remoteJid: "559999@s.whatsapp.net", fromMe: false }, message: {} },
    ]);
    await expect(f.run()).rejects.toThrow("origem foi preservada");
    expect(f.storage.storeDownloaded).not.toHaveBeenCalled();
  });
  it("includes voice messages in byte preservation", async () => {
    const f = fixture();
    await f.run();
    expect(f.db.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ type: { in: expect.arrayContaining(["VOICE"]) } }),
      }),
    );
  });
  it("does not restore deliberately deleted media", async () => {
    const f = fixture();
    f.message.interactiveData = { deletedForEveryone: true };
    await f.run();
    expect(f.evolution.findMessages).not.toHaveBeenCalled();
    expect(f.storage.storeDownloaded).not.toHaveBeenCalled();
  });
  it("refuses unverifiable storage bytes", async () => {
    const f = fixture();
    f.storage.readObject.mockResolvedValue(Buffer.from("changed"));
    await expect(f.run()).rejects.toThrow("integridade");
    expect(f.db.message.updateMany).not.toHaveBeenCalled();
  });
  it("preserves failed historical records without blocking removal of an already absent provider", async () => {
    const f = fixture();
    f.evolution.findMessages
      .mockRejectedValueOnce(
        new MessagingProviderError(
          MessagingErrorCode.PROVIDER_UNAVAILABLE,
          "The original instance does not exist",
          false,
          400,
        ),
      )
      .mockResolvedValue([]);
    await expect(f.run()).resolves.toEqual({ unavailableMediaIds: ["message"] });
    expect(f.evolution.findMessages).toHaveBeenLastCalledWith(
      expect.objectContaining({
        instanceName: "destination-account",
        messageId: "provider-id",
        remoteJid: "559999@s.whatsapp.net",
      }),
    );
    expect(f.db.message.updateMany).not.toHaveBeenCalled();
    expect(f.storage.storeDownloaded).not.toHaveBeenCalled();
  });
  it("recovers original media by exact identity from destination when original provider no longer exists", async () => {
    const f = fixture();
    f.evolution.findMessages.mockRejectedValueOnce(
      new MessagingProviderError(
        MessagingErrorCode.PROVIDER_UNAVAILABLE,
        "Instance not found",
        false,
        404,
      ),
    );
    await expect(f.run()).resolves.toEqual({ unavailableMediaIds: [] });
    expect(f.evolution.getBase64FromMediaMessage).toHaveBeenCalledWith(
      expect.objectContaining({ instanceName: "destination-account" }),
    );
    expect(f.db.message.updateMany).toHaveBeenCalledOnce();
  });
  it("does not mistake a provider permission failure for an absent source", async () => {
    const f = fixture();
    const error = new MessagingProviderError(
      MessagingErrorCode.PROVIDER_UNAVAILABLE,
      "Instance not found",
      false,
      403,
    );
    f.evolution.findMessages.mockRejectedValue(error);
    await expect(f.run()).rejects.toBe(error);
    expect(f.db.messagingConnection.findFirst).not.toHaveBeenCalled();
    expect(f.db.message.updateMany).not.toHaveBeenCalled();
  });

  it("recovers via destination when provider history exists but the original media session is gone", async () => {
    const f = fixture();
    f.evolution.getBase64FromMediaMessage.mockRejectedValueOnce(
      new MessagingProviderError(
        MessagingErrorCode.PROVIDER_UNAVAILABLE,
        "The original instance does not exist",
        false,
        400,
      ),
    );
    await expect(f.run()).resolves.toEqual({ unavailableMediaIds: [] });
    expect(f.evolution.getBase64FromMediaMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ instanceName: "destination-account" }),
    );
    expect(f.db.message.updateMany).toHaveBeenCalledOnce();
  });

  it("uses the verified PNG signature when provider incorrectly declares JPEG", async () => {
    const f = fixture();
    const body = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1]);
    const hash = createHash("sha256").update(body).digest("hex");
    f.message.type = "IMAGE";
    f.evolution.getBase64FromMediaMessage.mockResolvedValue({
      body,
      mimeType: "image/jpeg",
      fileName: "image.jpg",
    });
    f.storage.readObject.mockResolvedValue(body);
    f.storage.storeDownloaded.mockResolvedValue({
      objectKey: "recovered",
      checksum: hash,
      mimeType: "image/png",
      fileName: "image.jpg",
      sizeBytes: body.length,
    });
    await expect(f.run()).resolves.toEqual({ unavailableMediaIds: [] });
    expect(f.storage.storeDownloaded).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: "image/png", messageType: "IMAGE" }),
    );
  });
  it("does not block removal of a proven absent origin on invalid historical recovery bytes", async () => {
    const f = fixture();
    f.evolution.findMessages.mockRejectedValueOnce(
      new MessagingProviderError(
        MessagingErrorCode.PROVIDER_UNAVAILABLE,
        "The original instance does not exist",
        false,
        400,
      ),
    );
    f.storage.storeDownloaded.mockRejectedValue(
      new UnsupportedMediaTypeException("Tipo real do arquivo recebido não confere."),
    );
    await expect(f.run()).resolves.toEqual({ unavailableMediaIds: ["message"] });
    expect(f.db.message.updateMany).not.toHaveBeenCalled();
  });
  it("still preserves an existing origin when recovered bytes fail media policy", async () => {
    const f = fixture();
    f.storage.storeDownloaded.mockRejectedValue(
      new UnsupportedMediaTypeException("Tipo real do arquivo recebido não confere."),
    );
    await expect(f.run()).rejects.toThrow("Tipo real");
    expect(f.db.message.updateMany).not.toHaveBeenCalled();
  });
});
