import { describe, expect, it, vi } from "vitest";
import {
  ConversationStatus,
  MessageDirection,
  MessageStatus,
  MessageType,
  MessagingConnectionStatus,
  MessagingProviderType,
} from "../generated/prisma";
import { MessagingErrorCode, MessagingProviderError } from "./messaging.contracts";
import {
  contactCardPreview,
  MessagingOutboundService,
  OutboundDispatchError,
} from "./messaging-outbound.service";
import { OUTBOUND_PROVIDER_OUTCOME_UNKNOWN } from "../queue/messaging-outbound.queue";

vi.mock("../platform/chat-routing-membership-access.participant", () => ({
  licensedChatRoutingMembers: vi.fn(async () => new Set(["membership-a"])),
}));

const current = {
  userId: "user-a",
  tenantId: "tenant-a",
  membershipId: "membership-a",
  roleKey: "tenant_admin",
  permissions: [],
  departmentIds: [],
};

describe("MessagingOutboundService", () => {
  it("confirms a reaction before acknowledging unread messages and never acknowledges a provider failure", async () => {
    for (const fails of [false, true]) {
      const prisma = Object.assign(prismaMock(), {
        $executeRaw: vi.fn(),
        messageReaction: { upsert: vi.fn() },
      });
      const row = { ...message(), providerMessageId: "provider-a" };
      prisma.message.findFirst.mockResolvedValue(row);
      prisma.message.count = vi.fn().mockResolvedValue(0);
      prisma.$executeRaw = vi.fn();
      prisma.messageReaction = {
        upsert: vi.fn().mockResolvedValue({
          id: "reaction-a",
          emoji: "👍",
          actorType: "TRIXUS_USER",
          actorMembershipId: "membership-a",
          externalParticipantId: "",
          createdAt: new Date(),
          removedAt: null,
        }),
      };
      const evolution = {
        sendReaction: vi.fn(async () => {
          expect(prisma.messageReaction.upsert).not.toHaveBeenCalled();
          expect(prisma.message.updateMany).not.toHaveBeenCalled();
          if (fails) throw new Error("PROVIDER_FAILED");
        }),
      };
      const service = new MessagingOutboundService(
        prisma as ConstructorParameters<typeof MessagingOutboundService>[0],
        registryMock() as never,
        dispatcherMock() as never,
        undefined,
        evolution as never,
      );
      if (fails) {
        await expect(
          service.react("conversation-a", "message-a", "👍", current as never),
        ).rejects.toThrow("PROVIDER_FAILED");
        expect(prisma.messageReaction.upsert).not.toHaveBeenCalled();
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
      } else {
        await service.react("conversation-a", "message-a", "👍", current as never);
        expect(prisma.messageReaction.upsert).toHaveBeenCalledOnce();
        expect(prisma.message.count).toHaveBeenCalledOnce();
        expect(prisma.$executeRaw).toHaveBeenCalledOnce();
      }
    }
  });
  it("removing a confirmed reaction does not acknowledge a new waiting cycle", async () => {
    const prisma = Object.assign(prismaMock(), {
      $executeRaw: vi.fn(),
      messageReaction: { upsert: vi.fn() },
    });
    const row = { ...message(), providerMessageId: "provider-a" };
    prisma.message.findFirst.mockResolvedValue(row);
    prisma.$executeRaw = vi.fn();
    prisma.messageReaction = {
      upsert: vi.fn().mockResolvedValue({
        id: "reaction-a",
        emoji: "",
        actorType: "TRIXUS_USER",
        actorMembershipId: "membership-a",
        externalParticipantId: "",
        createdAt: new Date(),
        removedAt: new Date(),
      }),
    };
    const service = new MessagingOutboundService(
      prisma as ConstructorParameters<typeof MessagingOutboundService>[0],
      registryMock() as never,
      dispatcherMock() as never,
      undefined,
      { sendReaction: vi.fn() } as never,
    );
    await service.react("conversation-a", "message-a", null, current as never);
    expect(prisma.messageReaction.upsert).toHaveBeenCalledOnce();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.message.updateMany).not.toHaveBeenCalled();
  });

  it("rechecks revocation immediately before the provider boundary without marking an ambiguous outcome", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message()).mockResolvedValue(null);
    prisma.tenantMembership.findFirst
      .mockResolvedValueOnce({ userId: "user-a" })
      .mockResolvedValueOnce({
        id: "membership-a",
        userId: "user-a",
        role: { key: "tenant_admin", active: true, permissions: [] },
      })
      .mockResolvedValue(null);
    const provider = { send: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );
    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false });
    expect(provider.send).not.toHaveBeenCalled();
    expect(
      prisma.message.updateMany.mock.calls.some(
        (call) => call[0].data.providerErrorCode === OUTBOUND_PROVIDER_OUTCOME_UNKNOWN,
      ),
    ).toBe(false);
    expect(prisma.message.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: MessageStatus.SENDING }),
        data: expect.objectContaining({ status: MessageStatus.FAILED }),
      }),
    );
  });

  it("rejects a revoked queued author before claim or provider and only fails still-dispatchable messages", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message()).mockResolvedValue(null);
    prisma.tenantMembership.findFirst.mockResolvedValue(null);
    const registry = registryMock();
    const service = new MessagingOutboundService(
      prisma as never,
      registry as never,
      dispatcherMock() as never,
    );
    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false });
    expect(registry.resolve).not.toHaveBeenCalled();
    expect(prisma.message.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "message-a",
          tenantId: "tenant-a",
          status: { in: [MessageStatus.CREATED, MessageStatus.QUEUED] },
        },
        data: expect.objectContaining({ status: MessageStatus.FAILED }),
      }),
    );
    expect(
      prisma.message.updateMany.mock.calls.some(
        (call) => call[0].data.status === MessageStatus.SENDING,
      ),
    ).toBe(false);
  });

  it("does not call the provider for a queued human message after its product allocation is removed", async () => {
    const prisma = prismaMock();
    prisma.tenantSubscription.findFirst.mockResolvedValue({ compositionSnapshot: [] });
    prisma.message.findFirst.mockResolvedValue(message());
    const provider = { send: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );
    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: true,
      }),
    ).resolves.toMatchObject({ skipped: true, reason: "PRODUCT_CONNECTION_ACCESS_REQUIRED" });
    expect(provider.send).not.toHaveBeenCalled();
    expect(prisma.message.updateMany).not.toHaveBeenCalled();
  });

  it("uses the last shared contact name in a vCard conversation preview", () => {
    const body = Buffer.from(
      "BEGIN:VCARD\r\nFN:Primeiro contato\r\nEND:VCARD\r\nBEGIN:VCARD\r\nFN:Ialle - Prima\r\nEND:VCARD",
    );

    expect(contactCardPreview("text/vcard", "contato.vcf", body)).toBe("[contato] Ialle - Prima");
  });

  it("blocks text and media before materialization when the contact is inactive", async () => {
    const prisma = prismaMock();
    const inactiveConversation = {
      ...conversation(),
      contact: { ...conversation().contact, active: false },
    };
    prisma.conversation.findFirst.mockResolvedValue(inactiveConversation);
    const mediaStorage = { storeUpload: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      mediaStorage as never,
    );

    await expect(
      service.sendText("conversation-a", { content: "Olá" }, current as never),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: "CONTACT_INACTIVE" }) });
    await expect(
      service.sendMedia(
        "conversation-a",
        { headers: { "content-type": "image/png" } } as never,
        current as never,
      ),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: "CONTACT_INACTIVE" }) });
    expect(mediaStorage.storeUpload).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("fails a queued outbound message if the contact became inactive", async () => {
    const prisma = prismaMock();
    const queued = message();
    queued.conversation.contact.active = false;
    prisma.message.findFirst.mockResolvedValue(queued);
    const provider = { send: vi.fn() };
    const registry = registryMock(provider);
    const service = new MessagingOutboundService(
      prisma as never,
      registry as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toThrow("O contato está inativo");
    expect(registry.resolve).not.toHaveBeenCalled();
    expect(provider.send).not.toHaveBeenCalled();
  });

  it("blocks reactions for an inactive contact before calling the provider", async () => {
    const prisma = prismaMock();
    const inactiveMessage = message();
    inactiveMessage.conversation.contact.active = false;
    prisma.message.findFirst.mockResolvedValue(inactiveMessage);
    const evolution = { sendReaction: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      undefined,
      evolution as never,
    );

    await expect(
      service.react("conversation-a", "message-a", "👍", current as never),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: "CONTACT_INACTIVE" }) });
    expect(evolution.sendReaction).not.toHaveBeenCalled();
  });

  it("rejects voice uploads when the current profile cannot send audio", async () => {
    const prisma = prismaMock();
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    const mediaStorage = { storeUpload: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      mediaStorage as never,
    );

    await expect(
      service.sendMedia(
        "conversation-a",
        {
          headers: {
            "content-type": "audio/webm",
            "x-media-type": "audio",
          },
        } as never,
        current as never,
      ),
    ).rejects.toThrow("Sem permissão para enviar mensagens de áudio.");
    expect(mediaStorage.storeUpload).not.toHaveBeenCalled();
  });

  it("does not send if pause commits between the fresh snapshot and the admission lock", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message()).mockResolvedValueOnce(null);
    prisma.$queryRaw.mockResolvedValue([{ serviceEnabled: false }]);
    const provider = { send: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );
    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).resolves.toMatchObject({
      skipped: true,
      status: MessageStatus.QUEUED,
      reason: "SERVICE_PAUSED",
    });
    expect(provider.send).not.toHaveBeenCalled();
    expect(prisma.message.updateMany).toHaveBeenLastCalledWith({
      where: { id: "message-a", tenantId: "tenant-a", status: MessageStatus.SENDING },
      data: {
        status: MessageStatus.QUEUED,
        sendAttempts: { decrement: 1 },
        providerErrorCode: null,
        providerErrorMessage: null,
      },
    });
  });

  it("keeps a paused queued message untouched without resolving or calling its provider", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValue(
      message({ connection: connection({ serviceEnabled: false }) }),
    );
    const provider = { send: vi.fn() };
    const registry = registryMock(provider);
    const service = new MessagingOutboundService(
      prisma as never,
      registry as never,
      dispatcherMock() as never,
    );
    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 5,
        finalAttempt: true,
      }),
    ).resolves.toMatchObject({
      skipped: true,
      status: MessageStatus.QUEUED,
      reason: "SERVICE_PAUSED",
    });
    expect(prisma.message.updateMany).not.toHaveBeenCalled();
    expect(registry.resolve).not.toHaveBeenCalled();
    expect(provider.send).not.toHaveBeenCalled();
  });

  it("restores QUEUED and its attempt count if service pauses after the initial snapshot", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst
      .mockResolvedValueOnce(message({ connection: connection({ serviceEnabled: true }) }))
      .mockResolvedValueOnce(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection({ serviceEnabled: false }));
    const provider = { send: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );
    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).resolves.toMatchObject({
      skipped: true,
      status: MessageStatus.QUEUED,
      reason: "SERVICE_PAUSED",
    });
    expect(prisma.message.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          status: MessageStatus.SENDING,
          sendAttempts: { increment: 1 },
        }),
      }),
    );
    expect(prisma.message.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: "message-a", tenantId: "tenant-a", status: MessageStatus.SENDING },
      data: {
        status: MessageStatus.QUEUED,
        sendAttempts: { decrement: 1 },
        providerErrorCode: null,
        providerErrorMessage: null,
      },
    });
    expect(prisma.messagingConnection.findFirst).toHaveBeenCalledWith({
      where: { id: "connection-a", tenantId: "tenant-a" },
      select: { serviceEnabled: true },
    });
    expect(provider.send).not.toHaveBeenCalled();
  });

  it("creates outbound messages as QUEUED and writes a minimal outbox event", async () => {
    const prisma = prismaMock();
    const dispatcher = { dispatchMessage: vi.fn().mockResolvedValue(true) };
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.create.mockResolvedValue(message({ status: MessageStatus.QUEUED }));

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcher as never,
    );

    const result = await service.sendText(
      "conversation-a",
      { content: " Ola ", clientMessageId: "c1" },
      current as never,
    );

    expect(result.status).toBe("queued");
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: MessageStatus.QUEUED,
          content: "Ola",
          clientMessageId: "c1",
        }),
      }),
    );
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          aggregateId: "message-a",
          payload: { tenantId: "tenant-a", messageId: "message-a" },
        }),
      }),
    );
    expect(dispatcher.dispatchMessage).toHaveBeenCalledWith("message-a");
  });

  it("resolves an additional field through the central resolver in a welcome text", async () => {
    const prisma = prismaMock();
    const dispatcher = dispatcherMock();
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue({
      ...message(),
      clientMessageId: "automatic:welcome",
      providerStatus: "welcome_queued",
    });
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcher as never,
    );

    await expect(
      service.queueAutomatedText({
        tenantId: "tenant-a",
        conversationId: "conversation-a",
        connectionId: "connection-a",
        externalChatId: "5511999999999@s.whatsapp.net",
        content: "Bem-vinda, {{nome}}. Plano: {{plano}}.",
        templateContext: {
          contactName: "Ana",
          customFieldValues: [
            { label: "Plano", variableKey: "plano", type: "TEXT", value: "Premium" },
          ],
        },
        kind: "welcome",
      }),
    ).resolves.toMatchObject({ created: true });

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          clientMessageId: "automatic:welcome",
          content: "Bem-vinda, Ana. Plano: Premium.",
        }),
      }),
    );
  });

  it("queues absence media with its own idempotency key and resolves an additional field", async () => {
    const prisma = prismaMock();
    const dispatcher = dispatcherMock();
    const mediaStorage = {
      storeDownloaded: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/absence.ogg",
        mimeType: "audio/ogg",
        fileName: "absence.ogg",
        sizeBytes: 4,
        checksum: "checksum-a",
      }),
    };
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue({
      ...message(),
      type: MessageType.VOICE,
      clientMessageId: "automatic:absence",
      providerStatus: "absence_queued",
      mediaStorageKey: "tenants/tenant-a/messages/absence.ogg",
    });
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcher as never,
      mediaStorage as never,
    );

    await expect(
      service.queueAutomatedMedia({
        tenantId: "tenant-a",
        conversationId: "conversation-a",
        connectionId: "connection-a",
        externalChatId: "5511999999999@s.whatsapp.net",
        content: "Voltamos em breve, {{nome}} do plano {{plano}}.",
        templateContext: {
          contactName: "Ana",
          customFieldValues: [
            { label: "Plano", variableKey: "plano", type: "TEXT", value: "Premium" },
          ],
        },
        kind: "absence",
        attachment: {
          fileName: "absence.ogg",
          mimeType: "audio/ogg",
          size: 4,
          dataUrl: "data:audio/ogg;base64,T2dnUw==",
        },
      }),
    ).resolves.toMatchObject({ created: true });

    expect(prisma.message.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ clientMessageId: "automatic:absence" }),
      }),
    );
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          clientMessageId: "automatic:absence",
          providerStatus: "absence_queued",
          content: "Voltamos em breve, Ana do plano Premium.",
        }),
      }),
    );
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          aggregateId: "message-a",
          payload: { tenantId: "tenant-a", messageId: "message-a" },
        }),
      }),
    );
    expect(dispatcher.dispatchMessage).toHaveBeenCalledWith("message-a");
  });

  it("keeps the visible signature while storing the exact list response separately", async () => {
    const prisma = prismaMock();
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.findFirst.mockResolvedValue({
      id: "source-menu",
      conversationId: "conversation-a",
      providerMessageId: "provider-menu",
      direction: MessageDirection.INBOUND,
      type: MessageType.TEXT,
      interactiveData: {
        kind: "list",
        sections: [{ options: [{ title: "Falar com Atendente" }] }],
      },
    });
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.create.mockResolvedValue(message({ status: MessageStatus.QUEUED }));
    const senderName = { resolve: vi.fn().mockResolvedValue("Atendente") };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      { dispatchMessage: vi.fn().mockResolvedValue(true) } as never,
      undefined,
      undefined,
      undefined,
      senderName as never,
    );
    await service.sendText(
      "conversation-a",
      { content: "Falar com Atendente", quotedMessageId: "source-menu" },
      {
        ...current,
        permissions: ["chat.agent_name.show"],
      } as never,
    );
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: "*Atendente:*\n\nFalar com Atendente",
          interactiveData: { kind: "list-response", title: "Falar com Atendente", rowId: null },
          quotedMessageId: "source-menu",
        }),
      }),
    );
    expect(senderName.resolve).toHaveBeenCalled();
  });

  it("prefixes a new administrator message with the current presentation name", async () => {
    const prisma = prismaMock();
    const dispatcher = { dispatchMessage: vi.fn().mockResolvedValue(true) };
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.create.mockResolvedValue(message({ status: MessageStatus.QUEUED }));
    const senderName = { resolve: vi.fn().mockResolvedValue("Natã Rabelo") };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcher as never,
      undefined,
      undefined,
      undefined,
      senderName as never,
    );

    await service.sendText("conversation-a", { content: "Teste" }, {
      ...current,
      permissions: ["chat.agent_name.show"],
    } as never);

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "*Natã Rabelo:*\n\nTeste" }),
      }),
    );
    expect(senderName.resolve).toHaveBeenCalled();
  });

  it.each([
    ["image/png", "image", MessageType.IMAGE],
    ["video/mp4", "video", MessageType.VIDEO],
    ["audio/mpeg", "audio", MessageType.AUDIO],
    ["audio/webm", "voice", MessageType.VOICE],
    ["application/pdf", "document", MessageType.DOCUMENT],
  ])(
    "keeps captionless %s media free of an automatic signature",
    async (mimeType, mediaType, messageType) => {
      const prisma = prismaMock();
      prisma.conversation.findFirst.mockResolvedValue(conversation());
      prisma.message.findFirst.mockResolvedValue(null);
      prisma.message.create.mockResolvedValue(message());
      const mediaStorage = {
        storeUpload: vi.fn().mockResolvedValue({
          objectKey: `tenants/tenant-a/messages/${mediaType}`,
          body: Buffer.from("media"),
          checksum: "checksum",
          mimeType,
          fileName: mediaType === "voice" ? "audio.webm" : "image.png",
          sizeBytes: 5,
          messageType,
          caption: null,
          durationMs: mediaType === "voice" ? 1_000 : null,
        }),
        deleteObject: vi.fn(),
      };
      const senderName = { resolve: vi.fn().mockResolvedValue("Natã Rabelo") };
      const service = new MessagingOutboundService(
        prisma as never,
        registryMock() as never,
        dispatcherMock() as never,
        mediaStorage as never,
        undefined,
        undefined,
        senderName as never,
      );

      await service.sendMedia(
        "conversation-a",
        {
          headers: {
            "content-type": mimeType,
            "x-media-type": mediaType,
          },
        } as never,
        {
          ...current,
          permissions: ["messages.send", "chat.agent_name.show"],
        } as never,
      );

      expect(prisma.message.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            content: null,
            mediaCaption: null,
          }),
        }),
      );
      expect(senderName.resolve).not.toHaveBeenCalled();
    },
  );

  it("adds the attendant signature once when media has a caption", async () => {
    const prisma = prismaMock();
    prisma.conversation.findFirst.mockResolvedValue({
      ...conversation(),
      contact: {
        ...conversation().contact,
        customer: { id: "customer-a", tenantId: "tenant-a", name: "XPTO", archivedAt: null },
      },
    });
    prisma.customerCustomFieldValue.findMany.mockResolvedValue([
      {
        tenantId: "tenant-a",
        customerId: "customer-a",
        fieldId: "field-a",
        fieldTable: "CUSTOMERS",
        value: "Corporativo",
        field: {
          tenantId: "tenant-a",
          table: "CUSTOMERS",
          archivedAt: null,
          label: "Plano",
          variableKey: "plano",
          type: "TEXT",
          mask: null,
        },
      },
    ]);
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue(message());
    const mediaStorage = {
      storeUpload: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/image",
        body: Buffer.from("media"),
        checksum: "checksum",
        mimeType: "image/png",
        fileName: "image.png",
        sizeBytes: 5,
        messageType: MessageType.IMAGE,
        caption: "Legenda {{cliente.plano}}",
        durationMs: null,
      }),
      deleteObject: vi.fn(),
    };
    const senderName = { resolve: vi.fn().mockResolvedValue("Natã Rabelo") };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      mediaStorage as never,
      undefined,
      undefined,
      senderName as never,
    );

    await service.sendMedia(
      "conversation-a",
      { headers: { "content-type": "image/png", "x-media-type": "image" } } as never,
      {
        ...current,
        permissions: ["messages.send", "chat.agent_name.show"],
      } as never,
    );

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: "*Natã Rabelo:*\n\nLegenda Corporativo",
          mediaCaption: "*Natã Rabelo:*\n\nLegenda Corporativo",
        }),
      }),
    );
    expect(senderName.resolve).toHaveBeenCalledOnce();
  });

  it("keeps captionless media empty when the signature permission is disabled", async () => {
    const prisma = prismaMock();
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue(message());
    const mediaStorage = {
      storeUpload: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/image",
        body: Buffer.from("media"),
        checksum: "checksum",
        mimeType: "image/png",
        fileName: "image.png",
        sizeBytes: 5,
        messageType: MessageType.IMAGE,
        caption: null,
        durationMs: null,
      }),
      deleteObject: vi.fn(),
    };
    const senderName = { resolve: vi.fn() };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      mediaStorage as never,
      undefined,
      undefined,
      senderName as never,
    );

    await service.sendMedia(
      "conversation-a",
      { headers: { "content-type": "image/png", "x-media-type": "image" } } as never,
      { ...current, permissions: ["messages.send"] } as never,
    );

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: null, mediaCaption: null }),
      }),
    );
    expect(senderName.resolve).not.toHaveBeenCalled();
  });

  it("does not create a signature-only caption for a captionless document", async () => {
    const prisma = prismaMock();
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue(message());
    const mediaStorage = {
      storeUpload: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/document",
        body: Buffer.from("document"),
        checksum: "checksum",
        mimeType: "application/pdf",
        fileName: "document.pdf",
        sizeBytes: 8,
        messageType: MessageType.DOCUMENT,
        caption: null,
        durationMs: null,
      }),
      deleteObject: vi.fn(),
    };
    const senderName = { resolve: vi.fn().mockResolvedValue("Natã Rabelo") };
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      mediaStorage as never,
      undefined,
      undefined,
      senderName as never,
    );

    await service.sendMedia(
      "conversation-a",
      {
        headers: { "content-type": "application/pdf", "x-media-type": "document" },
      } as never,
      {
        ...current,
        permissions: ["messages.send", "chat.agent_name.show"],
      } as never,
    );

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: null, mediaCaption: null }),
      }),
    );
    expect(senderName.resolve).not.toHaveBeenCalled();
  });

  it("resolves a quick-message template with the instance timezone at enqueue time", async () => {
    const prisma = prismaMock();
    const activeConversation = conversation();
    activeConversation.contact.customer = {
      id: "customer-a",
      tenantId: "tenant-a",
      name: "XPTO",
      archivedAt: null,
    } as never;
    prisma.customerCustomFieldValue.findMany.mockResolvedValue([
      {
        tenantId: "tenant-a",
        customerId: "customer-a",
        fieldId: "field-a",
        fieldTable: "CUSTOMERS",
        value: "Corporativo",
        field: {
          tenantId: "tenant-a",
          table: "CUSTOMERS",
          archivedAt: null,
          label: "Plano",
          variableKey: "plano",
          type: "TEXT",
          mask: null,
        },
      },
    ]);
    prisma.contactCustomFieldValue.findMany.mockResolvedValue([
      {
        value: "Premium",
        field: { label: "Plano", variableKey: "plano", type: "TEXT", mask: null },
      },
    ]);
    prisma.conversation.findFirst.mockResolvedValue(activeConversation);
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.create.mockImplementation(async ({ data }) => message({ ...data } as never));
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      undefined,
      undefined,
      undefined,
      undefined,
      { now: () => new Date("2026-09-17T15:00:00.000Z") },
    );

    await service.sendText(
      "conversation-a",
      {
        content: "{{saudacao}}, {{nome}} — {{plano}} / {{cliente.plano}}",
        clientMessageId: "quick-a",
      },
      current as never,
    );

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "Boa tarde, Cliente — Premium / Corporativo" }),
      }),
    );
    expect(prisma.conversation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "conversation-a", tenantId: "tenant-a" }),
      }),
    );
  });

  it("rejects content that becomes empty or oversized after template expansion", async () => {
    const prisma = prismaMock();
    const activeConversation = conversation();
    prisma.contactCustomFieldValue.findMany.mockResolvedValue([
      {
        value: "x".repeat(4001),
        field: {
          label: "Grande",
          variableKey: "grande",
          type: "TEXT",
          mask: null,
        },
      },
    ]);
    prisma.conversation.findFirst.mockResolvedValue(activeConversation);
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      undefined,
      undefined,
      undefined,
      undefined,
      { now: () => new Date("2026-09-17T15:00:00.000Z") },
    );

    await expect(
      service.sendText("conversation-a", { content: "{{email}}" }, current as never),
    ).rejects.toThrow("Mensagem vazia");
    await expect(
      service.sendText("conversation-a", { content: "{{grande}}" }, current as never),
    ).rejects.toThrow("excede 4000");
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it("does not resolve or persist additional-field values without the read permission", async () => {
    const prisma = prismaMock();
    prisma.conversation.findFirst.mockResolvedValue({
      ...conversation(),
      contact: {
        ...conversation().contact,
        customer: { id: "customer-a", tenantId: "tenant-a", name: "XPTO", archivedAt: null },
      },
    });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.contactCustomFieldValue.findMany.mockResolvedValue([
      {
        value: "Premium",
        field: { label: "Plano", variableKey: "plano", type: "TEXT", mask: null },
      },
    ]);
    prisma.message.create.mockImplementation(async ({ data }) => message({ ...data } as never));
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
    );

    await service.sendText(
      "conversation-a",
      { content: "Plano: {{plano}}", clientMessageId: "restricted-template" },
      { ...current, roleKey: "agent", permissions: ["messages.send"] } as never,
    );

    expect(prisma.contactCustomFieldValue.findMany).not.toHaveBeenCalled();
    expect(prisma.customerCustomFieldValue.findMany).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "Plano: {{plano}}" }),
      }),
    );
  });

  it("does not mix variable values or timezone from another tenant instance", async () => {
    const prisma = prismaMock();
    const tenantA = conversation();
    tenantA.contact.name = "Ana";
    tenantA.connection = connection({ timezone: "America/Sao_Paulo" });
    const tenantB = conversation();
    tenantB.id = "conversation-b";
    tenantB.tenantId = "tenant-b";
    tenantB.contact.name = "Bruna";
    tenantB.connection = connection({
      id: "connection-b",
      tenantId: "tenant-b",
      timezone: "Asia/Tokyo",
    });
    prisma.conversation.findFirst.mockImplementation(async ({ where }) => {
      const serialized = JSON.stringify(where);
      if (serialized.includes("tenant-a") && serialized.includes("conversation-a")) return tenantA;
      if (serialized.includes("tenant-b") && serialized.includes("conversation-b")) return tenantB;
      return null;
    });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.create.mockImplementation(async ({ data }) => message({ ...data } as never));
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock() as never,
      dispatcherMock() as never,
      undefined,
      undefined,
      undefined,
      undefined,
      { now: () => new Date("2026-09-17T15:30:00.000Z") },
    );

    await service.sendText(
      "conversation-a",
      { content: "{{saudacao}}, {{nome}}" },
      current as never,
    );

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-a",
          connectionId: "connection-a",
          content: "Boa tarde, Ana",
        }),
      }),
    );
    expect(prisma.conversation.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-b" }) }),
    );
  });

  it("marks QUEUED messages as SENT after provider acceptance", async () => {
    const provider = {
      send: vi.fn().mockResolvedValue({ accepted: true, providerMessageId: "wa-1" }),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);
    prisma.message.update.mockResolvedValue(message({ status: MessageStatus.SENT }));

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).resolves.toMatchObject({ status: MessageStatus.SENT });

    expect(prisma.message.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: MessageStatus.SENDING,
          sendAttempts: { increment: 1 },
        }),
      }),
    );
    expect(provider.send).toHaveBeenCalledWith(expect.objectContaining({ messageId: "message-a" }));
  });

  it("does not send duplicate jobs for terminal successful messages", async () => {
    const provider = { send: vi.fn() };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValue(message({ status: MessageStatus.SENT }));

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 2,
        finalAttempt: false,
      }),
    ).resolves.toMatchObject({ skipped: true, status: MessageStatus.SENT });
    expect(provider.send).not.toHaveBeenCalled();
  });

  it("keeps retryable provider errors retryable before the final attempt", async () => {
    const provider = {
      send: vi
        .fn()
        .mockRejectedValue(
          new MessagingProviderError(
            MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
            "Temporary provider failure.",
            true,
          ),
        ),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: true });
    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({ status: MessageStatus.FAILED }),
      }),
    );
  });

  it("blocks automatic retry when the provider outcome is ambiguous", async () => {
    const provider = {
      send: vi
        .fn()
        .mockRejectedValue(
          new MessagingProviderError(
            MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
            "Connection closed after request write.",
            true,
            undefined,
            undefined,
            undefined,
            undefined,
            true,
          ),
        ),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false, unknownOutcome: true });
    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: MessageStatus.FAILED,
          providerErrorCode: OUTBOUND_PROVIDER_OUTCOME_UNKNOWN,
        }),
      }),
    );
    expect(provider.send).toHaveBeenCalledOnce();
  });

  it("persists an accepted provider response locally without sending it again", async () => {
    const provider = {
      send: vi.fn().mockResolvedValue({
        accepted: true,
        providerMessageId: "wa-accepted",
        providerChatId: "5511999990000@s.whatsapp.net",
      }),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);
    prisma.message.update
      .mockRejectedValueOnce(
        Object.assign(new Error("database connection lost"), { code: "P1017" }),
      )
      .mockResolvedValueOnce(message({ status: MessageStatus.SENT }));
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).resolves.toMatchObject({ status: MessageStatus.SENT, recovered: true });

    expect(provider.send).toHaveBeenCalledOnce();
    expect(prisma.message.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: MessageStatus.SENT,
          providerMessageId: "wa-accepted",
          providerChatId: "5511999990000@s.whatsapp.net",
        }),
      }),
    );
  });

  it("blocks retry when the provider reports acceptance without a provider message id", async () => {
    const provider = { send: vi.fn().mockResolvedValue({ accepted: true }) };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);
    prisma.message.update.mockResolvedValue(message({ status: MessageStatus.FAILED }));
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false, unknownOutcome: true });
    expect(provider.send).toHaveBeenCalledOnce();
  });

  it("keeps provider acceptance non-retryable when acknowledgement persistence stays down", async () => {
    const provider = {
      send: vi.fn().mockResolvedValue({ accepted: true, providerMessageId: "wa-accepted" }),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);
    prisma.message.update
      .mockRejectedValueOnce(new Error("database unavailable"))
      .mockRejectedValueOnce(new Error("database still unavailable"))
      .mockResolvedValueOnce(message({ status: MessageStatus.FAILED }));
    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false, unknownOutcome: true });
    expect(provider.send).toHaveBeenCalledOnce();
    expect(prisma.message.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: MessageStatus.FAILED,
          providerErrorCode: OUTBOUND_PROVIDER_OUTCOME_UNKNOWN,
        }),
      }),
    );
  });

  it("persists FAILED when retryable errors exhaust attempts", async () => {
    const provider = {
      send: vi
        .fn()
        .mockRejectedValue(
          new MessagingProviderError(
            MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
            "Temporary provider failure.",
            true,
          ),
        ),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(message({ status: MessageStatus.QUEUED }));
    prisma.message.findFirst.mockResolvedValueOnce(null);

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 5,
        finalAttempt: true,
      }),
    ).rejects.toBeInstanceOf(OutboundDispatchError);
    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: MessageStatus.FAILED }),
      }),
    );
  });

  it("fails disconnected connections without provider fallback", async () => {
    const provider = { send: vi.fn() };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValue(
      message({
        status: MessageStatus.QUEUED,
        connection: { ...connection(), status: MessagingConnectionStatus.DISCONNECTED },
      }),
    );

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false });
    expect(provider.send).not.toHaveBeenCalled();
  });

  it("does not reconcile or send through a connection quarantined by an owner mismatch", async () => {
    const provider = { send: vi.fn() };
    const evolution = {
      connectionState: vi.fn().mockResolvedValue({ instance: { state: "open" } }),
    };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValue(
      message({
        status: MessageStatus.QUEUED,
        connection: {
          ...connection(),
          status: MessagingConnectionStatus.ERROR,
          connectionErrorCode: "OWNER_PHONE_MISMATCH",
        },
      }),
    );

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
      undefined,
      evolution as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false });
    expect(evolution.connectionState).not.toHaveBeenCalled();
    expect(prisma.messagingConnection.update).not.toHaveBeenCalled();
    expect(provider.send).not.toHaveBeenCalled();
  });

  it("fails removed connections without provider fallback", async () => {
    const provider = { send: vi.fn() };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValue(
      message({
        status: MessageStatus.QUEUED,
        connection: { ...connection(), status: MessagingConnectionStatus.REMOVED },
      }),
    );

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-a",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: false });
    expect(provider.send).not.toHaveBeenCalled();
    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: MessageStatus.FAILED }),
      }),
    );
  });

  it("guards same-conversation ordering when a predecessor is pending", async () => {
    const provider = { send: vi.fn() };
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce(
      message({ id: "message-b", status: MessageStatus.QUEUED }),
    );
    prisma.message.findFirst.mockResolvedValueOnce({ id: "message-a" });

    const service = new MessagingOutboundService(
      prisma as never,
      registryMock(provider) as never,
      dispatcherMock() as never,
    );

    await expect(
      service.dispatchQueuedMessage({
        tenantId: "tenant-a",
        messageId: "message-b",
        attempt: 1,
        finalAttempt: false,
      }),
    ).rejects.toMatchObject({ retryable: true });
    expect(provider.send).not.toHaveBeenCalled();
  });
});

function prismaMock() {
  const prisma = {
    aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
    tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({
        id: "membership-a",
        userId: "user-a",
        role: { key: "tenant_admin", active: true, permissions: [] },
      }),
    },
    conversation: { findFirst: vi.fn().mockResolvedValue(conversation()), update: vi.fn() },
    customerCustomFieldValue: { findMany: vi.fn().mockResolvedValue([]) },
    contactCustomFieldValue: { findMany: vi.fn().mockResolvedValue([]) },
    departmentMembership: { findMany: vi.fn() },
    messagingConnection: {
      findFirst: vi.fn().mockResolvedValue(connection()),
      update: vi.fn(),
    },
    message: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    outboxEvent: { create: vi.fn() },
    $transaction: vi.fn(async (callback) => callback(prisma)),
    $queryRaw: vi.fn().mockResolvedValue([{ serviceEnabled: true, roleId: "role-a" }]),
  };
  return prisma;
}

function registryMock(provider = { send: vi.fn().mockResolvedValue({ accepted: true }) }) {
  return {
    resolve: vi.fn().mockReturnValue(provider),
    assertSupports: vi.fn(),
  };
}

function dispatcherMock() {
  return { dispatchMessage: vi.fn().mockResolvedValue(true) };
}

function connection(overrides = {}) {
  return {
    id: "connection-a",
    tenantId: "tenant-a",
    providerType: MessagingProviderType.DEVELOPMENT,
    status: MessagingConnectionStatus.CONNECTED,
    externalReference: "dev-a",
    name: "Atendimento",
    timezone: "America/Sao_Paulo",
    archivedAt: null,
    serviceEnabled: true,
    connectionErrorCode: null,
    ...overrides,
  };
}

function conversation() {
  return {
    id: "conversation-a",
    tenantId: "tenant-a",
    assignedMembershipId: "membership-a",
    status: ConversationStatus.EM_ANDAMENTO,
    connectionId: "connection-a",
    contact: {
      id: "contact-a",
      active: true,
      phone: "+5511999999999",
      normalizedPhone: "+5511999999999",
      name: "Cliente",
      email: null,
      departmentName: null,
      customer: null,
      contactDepartment: null,
    },
    department: null,
    connection: connection(),
  };
}

function message(overrides: { id?: string; status?: MessageStatus; connection?: unknown } = {}) {
  return {
    id: overrides.id ?? "message-a",
    tenantId: "tenant-a",
    conversationId: "conversation-a",
    connectionId: "connection-a",
    direction: MessageDirection.OUTBOUND,
    type: MessageType.TEXT,
    status: overrides.status ?? MessageStatus.QUEUED,
    authorMembershipId: "membership-a",
    content: "Ola",
    clientMessageId: "client-a",
    providerMessageId: null,
    providerStatus: null,
    providerErrorCode: null,
    providerErrorMessage: null,
    providerAcceptedAt: null,
    sendAttempts: 0,
    lastAttemptAt: null,
    externalMessageId: null,
    readAt: null,
    createdAt: new Date("2026-07-30T13:00:00.000Z"),
    updatedAt: new Date("2026-07-30T13:00:00.000Z"),
    authorMembership: { user: { id: "user-a", email: "agent@trixus.test", name: "Agent" } },
    conversation: {
      ...conversation(),
      connection: overrides.connection ?? connection(),
    },
  };
}
