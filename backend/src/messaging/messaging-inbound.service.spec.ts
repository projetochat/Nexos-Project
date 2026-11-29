import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConversationStatus,
  LeadStatus,
  MessageDirection,
  MessageStatus,
  MessageType,
} from "../generated/prisma";
import {
  MessagingInboundService,
  normalizeLiveTimelineTimestamp,
} from "./messaging-inbound.service";

beforeEach(() =>
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network disabled in inbound tests"))),
);
afterEach(() => vi.unstubAllGlobals());

describe("MessagingInboundService", () => {
  it("preserves an existing contact name when the provider sends a different display name", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue({ ...contact(), name: "Nome editado" });
    prisma.contact.update.mockResolvedValue({ ...contact(), name: "Nome editado" });
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-10-01T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-preserve-contact-name",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: {
        phone: "5511987654321",
        normalizedPhone: "+5511987654321",
        displayName: "Nome da API",
      },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-10-01T12:00:00.000Z"),
      metadata: { displayName: "Nome da API" },
    });

    expect(prisma.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: undefined }),
      }),
    );
  });

  it("replaces an existing phone placeholder with the provider contact name", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue({ ...contact(), name: "5511987654321" });
    prisma.contact.update.mockResolvedValue({ ...contact(), name: "Douglas Rezende" });
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-10-01T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
    const realtime = {
      publishMessageCreated: vi.fn(),
      publishConversationUpdated: vi.fn(),
      publishContactUpdated: vi.fn(),
      publishUnreadUpdated: vi.fn(),
    };

    await new MessagingInboundService(prisma as never, undefined, realtime as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-upgrade-contact-name",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: {
        phone: "5511987654321",
        normalizedPhone: "+5511987654321",
        displayName: "Douglas Rezende",
      },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-10-01T12:00:00.000Z"),
    });

    expect(prisma.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Douglas Rezende" }),
      }),
    );
    expect(realtime.publishContactUpdated).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      contactId: "contact-a",
    });
  });

  it("rejects required retained media failures before the transaction can commit a message", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    const committed = vi.fn();
    prisma.$transaction.mockImplementation(async (callback) => {
      const result = await callback(prisma);
      committed();
      return result;
    });
    const storeDownloaded = vi.fn().mockRejectedValue(new Error("isolated storage failure"));
    await expect(
      new MessagingInboundService(prisma as never, { storeDownloaded } as never).process(
        retainedContact(),
        { requireMediaReady: true, suppressAutomaticReply: true },
      ),
    ).rejects.toThrow("isolated storage failure");
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 120000 });
    expect(committed).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.conversation.update).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([null, "stored/failed.vcf"])(
    "repairs missing or failed stored media %s before acknowledging retained delivery",
    async (mediaStorageKey) => {
      const prisma = prismaMock();
      prisma.messagingConnection.findFirst.mockResolvedValue(connection());
      const existing = {
        id: "message-existing",
        conversationId: "conversation-a",
        mediaStorageKey,
        mediaState: "FAILED",
      };
      prisma.message.findFirst.mockResolvedValue(existing);
      const stored = {
        objectKey: "isolated/contact.vcf",
        mimeType: "text/vcard",
        fileName: "contato.vcf",
        sizeBytes: 32,
        checksum: "test-checksum",
      };
      prisma.message.update.mockResolvedValue({ ...existing, mediaStorageKey: stored.objectKey });
      const storeDownloaded = vi.fn().mockResolvedValue(stored);
      const realtime = { publishConversationUpdated: vi.fn() };
      const result = await new MessagingInboundService(
        prisma as never,
        { storeDownloaded } as never,
        realtime as never,
      ).process(retainedContact(), { requireMediaReady: true });
      expect(realtime.publishConversationUpdated).toHaveBeenCalledWith({
        tenantId: "tenant-a",
        conversationId: "conversation-a",
        reason: "message.media_ready",
      });
      expect(result.duplicate).toBe(true);
      expect(prisma.message.update).toHaveBeenCalledWith({
        where: { id: "message-existing" },
        data: {
          mediaStorageKey: stored.objectKey,
          mediaMimeType: stored.mimeType,
          mediaFileName: stored.fileName,
          mediaSize: stored.sizeBytes,
          mediaChecksum: stored.checksum,
          mediaState: "READY",
        },
      });
      expect(prisma.message.create).not.toHaveBeenCalled();
      expect(prisma.contact.update).not.toHaveBeenCalled();
      expect(storeDownloaded).toHaveBeenCalledWith(
        expect.objectContaining({ body: retainedContact().media.inlineBody }),
      );
    },
  );

  it.each(["FAILED", "PENDING"])(
    "repairs ordinary duplicate media in %s without creating or sending messages",
    async (mediaState) => {
      const prisma = prismaMock();
      prisma.messagingConnection.findFirst.mockResolvedValue(connection());
      const existing = {
        id: "message-existing",
        conversationId: "conversation-a",
        connectionId: "connection-a",
        externalMessageId: "retained-contact",
        direction: MessageDirection.INBOUND,
        type: MessageType.DOCUMENT,
        mediaStorageKey: null,
        mediaState,
      };
      prisma.message.findFirst.mockResolvedValue(existing);
      prisma.conversation.findFirst.mockResolvedValue(conversation());
      const stored = {
        objectKey: "isolated/contact.vcf",
        mimeType: "text/vcard",
        fileName: "contact.vcf",
        sizeBytes: 32,
        checksum: "checksum",
      };
      const storeDownloaded = vi.fn().mockResolvedValue(stored);
      prisma.message.update.mockResolvedValue({
        ...existing,
        mediaStorageKey: stored.objectKey,
        mediaState: "READY",
      });
      const realtime = {
        publishConversationUpdated: vi.fn(),
        publishMessageCreated: vi.fn(),
      };
      const outbound = { send: vi.fn() };
      const service = new MessagingInboundService(
        prisma as never,
        { storeDownloaded } as never,
        realtime as never,
        undefined,
        outbound as never,
      );
      const result = await service.process(retainedContact());
      expect(result.duplicate).toBe(true);
      expect(prisma.message.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            mediaState: "READY",
            mediaStorageKey: stored.objectKey,
          }),
        }),
      );
      expect(prisma.message.create).not.toHaveBeenCalled();
      expect(prisma.conversation.update).not.toHaveBeenCalled();
      expect(realtime.publishMessageCreated).not.toHaveBeenCalled();
      expect(outbound.send).not.toHaveBeenCalled();
      expect(realtime.publishConversationUpdated).toHaveBeenCalledWith(
        expect.objectContaining({ reason: "message.media_ready" }),
      );
      prisma.message.findFirst.mockResolvedValue({
        ...existing,
        mediaStorageKey: stored.objectKey,
        mediaState: "READY",
      });
      await service.process(retainedContact());
      expect(storeDownloaded).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { fromMe: true, providerId: "retained-contact", recovered: true },
    { fromMe: true, providerId: "foreign-provider", recovered: false },
    { fromMe: false, providerId: "retained-contact", recovered: false },
  ])(
    "revalidates legacy provider identity for media %j",
    async ({ fromMe, providerId, recovered }) => {
      const prisma = prismaMock();
      prisma.messagingConnection.findFirst.mockResolvedValue(connection());
      prisma.conversation.findFirst.mockResolvedValue(conversation());
      const existing = {
        id: "message-existing",
        tenantId: "tenant-a",
        conversationId: "conversation-a",
        connectionId: "connection-a",
        externalMessageId: null,
        providerMessageId: providerId,
        providerChatId: "5511987654321@s.whatsapp.net",
        type: MessageType.DOCUMENT,
        direction: fromMe ? MessageDirection.OUTBOUND : MessageDirection.INBOUND,
        mediaState: "PENDING",
        mediaStorageKey: null,
      };
      // Deliberately return this row from admission even for the mismatched cases,
      // proving that phase two independently rejects a stale/wrong identity.
      prisma.message.findFirst.mockResolvedValue(existing);
      prisma.message.update.mockImplementation(async ({ data }) => ({
        ...existing,
        ...data,
      }));
      const storage = {
        storeDownloaded: vi.fn().mockResolvedValue({
          objectKey: "isolated/legacy.pdf",
          mimeType: "application/pdf",
          fileName: "legacy.pdf",
          sizeBytes: 32,
          checksum: "checksum",
        }),
      };
      const realtime = {
        publishConversationUpdated: vi.fn(),
        publishMessageCreated: vi.fn(),
      };
      const result = await new MessagingInboundService(
        prisma as never,
        storage as never,
        realtime as never,
      ).process({ ...retainedContact(), fromMe }, { suppressAutomaticReply: true });
      expect(result.duplicate).toBe(true);
      expect(result.message.mediaState).toBe(recovered ? "READY" : "PENDING");
      expect(storage.storeDownloaded).toHaveBeenCalledTimes(recovered ? 1 : 0);
      expect(prisma.message.create).not.toHaveBeenCalled();
      expect(prisma.conversation.update).not.toHaveBeenCalled();
      expect(realtime.publishMessageCreated).not.toHaveBeenCalled();
    },
  );

  it("preserves an ordinary duplicate when recovery storage fails without retrying storage", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    const existing = {
      id: "message-existing",
      conversationId: "conversation-a",
      connectionId: "connection-a",
      externalMessageId: "retained-contact",
      direction: MessageDirection.INBOUND,
      type: MessageType.DOCUMENT,
      mediaStorageKey: null,
      mediaState: "FAILED",
    };
    prisma.message.findFirst.mockResolvedValue(existing);
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    const storeDownloaded = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("storage unavailable"), { code: "ECONNRESET" }));
    const result = await new MessagingInboundService(
      prisma as never,
      { storeDownloaded } as never,
    ).process(retainedContact());
    expect(result.message).toEqual(existing);
    expect(result.duplicate).toBe(true);
    expect(storeDownloaded).toHaveBeenCalledTimes(1);
    expect(prisma.message.update).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it.each(["FAILED", "PENDING"])(
    "does not restore deleted duplicate media in %s, including retained delivery",
    async (mediaState) => {
      const prisma = prismaMock();
      prisma.messagingConnection.findFirst.mockResolvedValue(connection());
      prisma.message.findFirst.mockResolvedValue({
        id: "message-existing",
        conversationId: "conversation-a",
        mediaStorageKey: null,
        mediaState,
        interactiveData: { deletedForEveryone: true },
      });
      const storeDownloaded = vi.fn();
      const service = new MessagingInboundService(prisma as never, { storeDownloaded } as never);
      await service.process(retainedContact());
      await service.process(retainedContact(), { requireMediaReady: true });
      expect(storeDownloaded).not.toHaveBeenCalled();
      expect(prisma.message.update).not.toHaveBeenCalled();
      expect(prisma.message.create).not.toHaveBeenCalled();
    },
  );

  it("leaves failed duplicate-media repair pending and does not overwrite the existing message", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue({
      id: "message-existing",
      conversationId: "conversation-a",
      mediaStorageKey: null,
    });
    await expect(
      new MessagingInboundService(prisma as never).process(retainedContact(), {
        requireMediaReady: true,
      }),
    ).rejects.toThrow("Mídia retida ainda não disponível");
    expect(prisma.message.update).not.toHaveBeenCalled();
  });

  it("does not download an already stored duplicate again", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue({
      id: "message-existing",
      conversationId: "conversation-a",
      mediaStorageKey: "stored/card.vcf",
      mediaState: "READY",
    });
    const storeDownloaded = vi.fn();
    expect(
      (
        await new MessagingInboundService(prisma as never, { storeDownloaded } as never).process(
          retainedContact(),
          { requireMediaReady: true },
        )
      ).duplicate,
    ).toBe(true);
    expect(storeDownloaded).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "preserves bytes after an ambiguous phase-two commit (lookupEmpty=%s)",
    async (lookupEmpty) => {
      const prisma = prismaMock();
      prisma.messagingConnection.findFirst.mockResolvedValue(connection());
      prisma.contact.findFirst.mockResolvedValue(contact());
      prisma.contact.update.mockResolvedValue(contact());
      prisma.conversation.findFirst.mockResolvedValue(conversation());
      prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
      configurePersistedMedia(prisma);
      prisma.$transaction.mockImplementation(async (callback, options) => {
        const value = await callback(prisma);
        if (options?.timeout === 120000) {
          if (lookupEmpty) prisma.message.findFirst.mockResolvedValue(null);
          throw new Error("synthetic commit acknowledgement lost");
        }
        return value;
      });
      const storage = {
        storeDownloaded: vi.fn().mockResolvedValue({
          objectKey: "isolated/committed.pdf",
          mimeType: "application/pdf",
          fileName: "committed.pdf",
          sizeBytes: 32,
          checksum: "checksum",
        }),
        deleteObject: vi.fn(),
      };
      const realtime = {
        publishMessageCreated: vi.fn(),
        publishConversationUpdated: vi.fn(),
        publishUnreadUpdated: vi.fn(),
      };
      const result = await new MessagingInboundService(
        prisma as never,
        storage as never,
        realtime as never,
      ).process(retainedContact(), { suppressAutomaticReply: true });
      if (!lookupEmpty) expect(result.message.mediaState).toBe("READY");
      expect(storage.deleteObject).not.toHaveBeenCalled();
      expect(realtime.publishMessageCreated).toHaveBeenCalledOnce();
      expect(prisma.message.updateMany).not.toHaveBeenCalled();
    },
  );

  it("queues the configured welcome message when a direct conversation starts", async () => {
    const prisma = prismaMock();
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
    prisma.messagingConnection.findFirst.mockResolvedValue({
      ...connection(),
      welcomeEnabled: true,
      welcomeNewMessage: "Olá {{nome}}, bem-vindo!",
      welcomeExistingMessage:
        "{{cumprimento}}, novamente {{nome}} da {{empresa}} / {{departamento}}!",
      timezone: "America/Manaus",
    });
    prisma.contactCustomFieldValue.findMany.mockResolvedValue([
      {
        value: "Premium",
        field: { label: "Plano", variableKey: "plano", type: "TEXT", mask: null },
      },
    ]);
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(conversation({ id: "conversation-new" }));
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-new",
      status: MessageStatus.CREATED,
      createdAt: new Date(),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-new", unreadCount: 1 }),
    );
    const outbound = { queueAutomatedText: vi.fn().mockResolvedValue({ created: true }) };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      undefined,
      outbound as never,
      { now: () => new Date("2026-09-17T15:00:00.000Z") },
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-welcome",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321", displayName: "Douglas" },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-09-17T15:00:00.000Z"),
    });

    expect(outbound.queueAutomatedText).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "welcome",
        conversationId: "conversation-new",
        content: "{{cumprimento}}, novamente {{nome}} da {{empresa}} / {{departamento}}!",
        templateContext: expect.objectContaining({
          contactName: "Cliente",
          customer: "Cliente XPTO",
          department: "Financeiro",
          timezone: "America/Manaus",
          customerCustomFieldValues: [
            {
              table: "CUSTOMERS",
              label: "Plano",
              variableKey: "plano",
              type: "TEXT",
              mask: null,
              value: "Corporativo",
            },
          ],
          customFieldValues: [
            { label: "Plano", variableKey: "plano", type: "TEXT", mask: null, value: "Premium" },
          ],
        }),
      }),
    );
  });

  it("persists inbound messages for an inactive contact without sending an automatic reply", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue({
      ...connection(),
      welcomeEnabled: true,
      welcomeNewMessage: "Olá {{nome}}, bem-vindo!",
      welcomeExistingMessage: "Olá novamente {{nome}}!",
    });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue({ ...contact(), active: false });
    prisma.contact.update.mockResolvedValue({ ...contact(), active: false });
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(conversation({ id: "conversation-inactive" }));
    prisma.message.create.mockResolvedValue({
      id: "message-inbound-inactive",
      conversationId: "conversation-inactive",
      status: MessageStatus.CREATED,
      createdAt: new Date(),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-inactive", unreadCount: 1 }),
    );
    const outbound = { queueAutomatedText: vi.fn() };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      undefined,
      outbound as never,
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-inactive",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Ainda estou aqui",
      occurredAt: new Date("2026-10-21T12:00:00.000Z"),
    });

    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ content: "Ainda estou aqui" }) }),
    );
    expect(outbound.queueAutomatedText).not.toHaveBeenCalled();
  });

  it("queues configured welcome media with the resolved text as its caption", async () => {
    const prisma = prismaMock();
    const attachment = {
      fileName: "boas-vindas.png",
      mimeType: "image/png",
      size: 4,
      dataUrl: "data:image/png;base64,iVBORw0KGgo=",
    };
    prisma.messagingConnection.findFirst.mockResolvedValue({
      ...connection(),
      welcomeEnabled: true,
      welcomeNewMessage: "Olá {{nome}}!",
      welcomeExistingMessage: "Olá novamente {{nome}}!",
      welcomeExistingAttachment: attachment,
    });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(conversation({ id: "conversation-media" }));
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-media",
      status: MessageStatus.CREATED,
      createdAt: new Date(),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-media", unreadCount: 1 }),
    );
    const outbound = {
      queueAutomatedText: vi.fn(),
      queueAutomatedMedia: vi.fn().mockResolvedValue({ created: true }),
    };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      undefined,
      outbound as never,
      { now: () => new Date("2026-09-18T19:44:00.000Z") },
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-welcome-media",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-09-18T19:44:00"),
    });

    expect(outbound.queueAutomatedMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "welcome",
        conversationId: "conversation-media",
        content: "Olá novamente {{nome}}!",
        templateContext: expect.objectContaining({ contactName: "Cliente" }),
        attachment,
      }),
    );
    expect(outbound.queueAutomatedText).not.toHaveBeenCalled();
  });

  it("queues configured absence media outside service hours", async () => {
    const prisma = prismaMock();
    const attachment = {
      fileName: "ausencia.ogg",
      mimeType: "audio/ogg",
      size: 8,
      dataUrl: "data:audio/ogg;base64,T2dnUw==",
    };
    prisma.messagingConnection.findFirst.mockResolvedValue({
      ...connection(),
      welcomeEnabled: true,
      welcomeExistingMessage: "Olá {{nome}}!",
      absenceEnabled: true,
      absenceMessage: "{{saudacao}}. Estamos ausentes, {{nome}} da {{cliente}} / {{departamento}}.",
      absenceAttachment: attachment,
      timezone: "America/Sao_Paulo",
      serviceHours: [{ day: "Quinta", active: true, start: "08:00", end: "18:00" }],
    });
    prisma.contactCustomFieldValue.findMany.mockResolvedValue([
      {
        value: "Premium",
        field: { label: "Plano", variableKey: "plano", type: "TEXT", mask: null },
      },
    ]);
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(conversation({ id: "conversation-absence" }));
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-absence",
      status: MessageStatus.CREATED,
      createdAt: new Date(),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-absence", unreadCount: 1 }),
    );
    const outbound = {
      queueAutomatedText: vi.fn(),
      queueAutomatedMedia: vi.fn().mockResolvedValue({ created: true }),
    };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      undefined,
      outbound as never,
      { now: () => new Date("2026-09-17T22:00:00.000Z") },
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-absence-media",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-09-17T22:00:00.000Z"),
    });

    expect(outbound.queueAutomatedMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "absence",
        conversationId: "conversation-absence",
        content: "{{saudacao}}. Estamos ausentes, {{nome}} da {{cliente}} / {{departamento}}.",
        templateContext: expect.objectContaining({
          contactName: "Cliente",
          customer: "Cliente XPTO",
          department: "Financeiro",
          timezone: "America/Sao_Paulo",
          customFieldValues: [
            { label: "Plano", variableKey: "plano", type: "TEXT", mask: null, value: "Premium" },
          ],
        }),
        attachment,
      }),
    );
    expect(outbound.queueAutomatedText).not.toHaveBeenCalled();
  });

  it("does not create leads, unread messages or automatic replies while importing history", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue({
      ...connection(),
      welcomeEnabled: true,
      welcomeNewMessage: "Olá {{nome}}",
      welcomeExistingMessage: "Olá {{nome}}",
    });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(
      conversation({
        id: "conversation-imported",
        status: ConversationStatus.FECHADA,
        closedAt: new Date("2026-09-01T12:00:00.000Z"),
      }),
    );
    prisma.message.create.mockResolvedValue({
      id: "message-imported",
      conversationId: "conversation-imported",
      status: MessageStatus.CREATED,
      createdAt: new Date(),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-imported", unreadCount: 0 }),
    );
    const outbound = { queueAutomatedText: vi.fn() };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      undefined,
      outbound as never,
    ).process(
      {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        externalMessageId: "imported-1",
        externalChatId: "5511987654321@s.whatsapp.net",
        conversationType: "DIRECT",
        fromMe: false,
        sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
        type: MessageType.TEXT,
        content: "Mensagem antiga",
        occurredAt: new Date("2026-09-01T12:00:00.000Z"),
      },
      { historical: true },
    );

    expect(prisma.lead.upsert).not.toHaveBeenCalled();
    expect(outbound.queueAutomatedText).not.toHaveBeenCalled();
    expect(prisma.conversation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: ConversationStatus.FECHADA,
        closedAt: new Date("2026-09-01T12:00:00.000Z"),
      }),
    });
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unreadCount: 0,
          status: ConversationStatus.FECHADA,
        }),
      }),
    );
  });

  it("keeps a closed conversation closed when importing more of its history", async () => {
    const prisma = prismaMock();
    const closedAt = new Date("2026-09-10T15:00:00.000Z");
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(
      conversation({
        status: ConversationStatus.FECHADA,
        protocol: "000138",
        closedAt,
        lastMessageAt: closedAt,
        lastMessagePreview: "Conversa encerrada - protocolo 000138.",
      }),
    );
    prisma.message.create.mockResolvedValue({
      id: "older-message",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-09-01T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ status: ConversationStatus.FECHADA, protocol: "000138", closedAt }),
    );

    await new MessagingInboundService(prisma as never).process(
      {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        externalMessageId: "older-message",
        externalChatId: "5511987654321@s.whatsapp.net",
        conversationType: "DIRECT",
        fromMe: false,
        sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
        type: MessageType.TEXT,
        content: "Mensagem antiga",
        occurredAt: new Date("2026-09-01T12:00:00.000Z"),
      },
      { historical: true },
    );

    expect(prisma.conversation.create).not.toHaveBeenCalled();
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ConversationStatus.FECHADA,
          protocol: "000138",
          closedAt,
          lastMessageAt: closedAt,
          lastMessagePreview: "Conversa encerrada - protocolo 000138.",
        }),
      }),
    );
    expect(prisma.lead.upsert).not.toHaveBeenCalled();
  });

  it("preserves newer preview and timestamp while counting a retained older message as unread", async () => {
    const prisma = prismaMock();
    const latestAt = new Date("2026-09-22T14:00:00.000Z");
    const latest = conversation({
      unreadCount: 2,
      lastMessageAt: latestAt,
      lastMessagePreview: "Mensagem mais recente",
    });
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(latest);
    prisma.message.create.mockResolvedValue({
      id: "retained-old",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
    });
    prisma.conversation.update.mockResolvedValue({ ...latest, unreadCount: 3 });
    const automaticReply = { queueText: vi.fn() };
    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      undefined,
      automaticReply as never,
    ).process(
      {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        externalMessageId: "retained-old",
        externalChatId: "5511987654321@s.whatsapp.net",
        conversationType: "DIRECT",
        fromMe: false,
        sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
        type: MessageType.TEXT,
        content: "Mensagem retida antiga",
        occurredAt: new Date("2026-09-22T12:00:00.000Z"),
      },
      { suppressAutomaticReply: true },
    );
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastMessageAt: latestAt,
          lastMessagePreview: "Mensagem mais recente",
          unreadCount: { increment: 1 },
        }),
      }),
    );
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "Mensagem retida antiga" }),
      }),
    );
    expect(automaticReply.queueText).not.toHaveBeenCalled();
  });

  it("does not replace the latest preview while replaying an edit to an older message", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst
      .mockResolvedValueOnce({ id: "older", conversationId: "conversation-a", content: "Antes" })
      .mockResolvedValueOnce({ id: "latest" });
    await new MessagingInboundService(prisma as never).processEdit(
      {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        providerMessageId: "provider-older",
        content: "Texto editado",
        occurredAt: new Date("2026-09-22T12:00:00.000Z"),
      },
      { preserveLatestPreview: true },
    );
    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: "Texto editado",
          interactiveData: expect.objectContaining({
            originalContent: "Antes",
            editedAt: "2026-09-22T12:00:00.000Z",
          }),
        }),
      }),
    );
    expect(prisma.conversation.update).not.toHaveBeenCalled();
  });

  it("preserves the first original content across subsequent contact edits", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst.mockResolvedValueOnce({
      id: "message-a",
      conversationId: "conversation-a",
      content: "Segunda versão",
      interactiveData: {
        originalContent: "Texto original",
        editedAt: "2026-09-22T12:00:00.000Z",
      },
    });
    await new MessagingInboundService(prisma as never).processEdit({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      providerMessageId: "provider-a",
      content: "Terceira versão",
      occurredAt: new Date("2026-09-22T12:05:00.000Z"),
    });

    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: "Terceira versão",
          interactiveData: expect.objectContaining({
            originalContent: "Texto original",
            editedAt: "2026-09-22T12:05:00.000Z",
          }),
        }),
      }),
    );
  });

  it("recovers contact edit content from Evolution when v2.3.7 omits it from the webhook", async () => {
    const prisma = prismaMock();
    const realtime = { publishConversationUpdated: vi.fn() };
    const evolution = {
      findMessages: vi.fn().mockResolvedValue([
        {
          key: { id: "provider-a", remoteJid: "5511987654321@s.whatsapp.net" },
          message: { conversation: "Texto recuperado" },
        },
      ]),
    };
    prisma.message.findFirst.mockResolvedValueOnce({
      id: "message-a",
      conversationId: "conversation-a",
      content: "Texto original",
      interactiveData: null,
      providerChatId: "5511987654321@s.whatsapp.net",
      connection: { externalReference: "tenant-support" },
    });

    const result = await new MessagingInboundService(
      prisma as never,
      undefined,
      realtime as never,
      evolution as never,
    ).processEdit({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      providerMessageId: "provider-a",
      content: null,
      occurredAt: new Date("2026-10-09T12:00:00.000Z"),
      providerInstanceName: "tenant-support",
      remoteJid: "5511987654321@s.whatsapp.net",
    });

    expect(evolution.findMessages).toHaveBeenCalledWith({
      instanceName: "tenant-support",
      remoteJid: "5511987654321@s.whatsapp.net",
      page: 1,
      pageSize: 100,
    });
    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: "Texto recuperado",
          interactiveData: expect.objectContaining({ originalContent: "Texto original" }),
        }),
      }),
    );
    expect(realtime.publishConversationUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "message.edited" }),
    );
    expect(result).toMatchObject({ updated: true, messageId: "message-a" });
  });

  it("refreshes the last message preview without moving its date for a retained edit", async () => {
    const prisma = prismaMock();
    prisma.message.findFirst
      .mockResolvedValueOnce({ id: "latest", conversationId: "conversation-a", content: "Antes" })
      .mockResolvedValueOnce({ id: "latest" });
    await new MessagingInboundService(prisma as never).processEdit(
      {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        providerMessageId: "provider-latest",
        content: "Texto editado",
        occurredAt: new Date("2026-09-22T12:00:00.000Z"),
      },
      { preserveLatestPreview: true },
    );
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lastMessagePreview: "Texto editado" } }),
    );
  });

  it("reuses an existing contact and open conversation for inbound replies", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));

    const result = await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-1",
      externalChatId: "551187654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: {
        phone: "551187654321@s.whatsapp.net",
        normalizedPhone: "+551187654321",
        displayName: "Cliente",
      },
      type: MessageType.TEXT,
      content: "Resposta real",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
      metadata: {
        remoteJid: "551187654321@s.whatsapp.net",
        normalizedPhoneCandidates: ["+5511987654321", "+551187654321"],
      },
    });

    expect(result.duplicate).toBe(false);
    expect(prisma.contact.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        normalizedPhone: { in: ["+5511987654321", "+551187654321"] },
        archivedAt: null,
      },
      orderBy: { updatedAt: "desc" },
    });
    expect(prisma.conversation.create).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: "conversation-a",
        direction: MessageDirection.INBOUND,
        status: MessageStatus.CREATED,
        externalMessageId: "inbound-1",
      }),
    });
  });

  it("ignores replayed external ids without incrementing unread or lastMessage", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue({
      id: "message-existing",
      conversationId: "conversation-a",
    });

    const result = await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-1",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Replay",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(result.duplicate).toBe(true);
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.conversation.update).not.toHaveBeenCalled();
  });

  it("treats a provider id already persisted by Trixus as an echo without clearing pending replies", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue({
      id: "campaign-message",
      conversationId: "conversation-a",
      providerMessageId: "campaign-provider-id",
      campaignId: "campaign-a",
      clientMessageId: "campaign:recipient-a",
    });

    const result = await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "campaign-provider-id",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: true,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Campanha",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(result.duplicate).toBe(true);
    expect(prisma.message.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        OR: [
          {
            connectionId: "connection-a",
            OR: [
              { externalMessageId: "campaign-provider-id" },
              { providerMessageId: "campaign-provider-id" },
            ],
          },
          {
            connection: {
              is: {
                tenantId: "tenant-a",
                OR: [{ ownerPhoneNormalized: "+5511888888888" }],
              },
            },
            OR: [
              { externalMessageId: "campaign-provider-id" },
              { providerMessageId: "campaign-provider-id" },
            ],
          },
        ],
      },
    });
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.message.updateMany).not.toHaveBeenCalled();
    expect(prisma.conversation.update).not.toHaveBeenCalled();
  });

  it("does not treat an automatic-message echo as a human reply", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue({
      id: "automatic-message",
      conversationId: "conversation-a",
      providerMessageId: "automatic-provider-id",
      clientMessageId: "automatic:welcome",
      providerStatus: "welcome_queued",
    });

    const result = await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "automatic-provider-id",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: true,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Boas-vindas",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(result.duplicate).toBe(true);
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.message.updateMany).not.toHaveBeenCalled();
    expect(prisma.conversation.update).not.toHaveBeenCalled();
  });

  it("rejects a webhook tenant/instance mismatch before resolving or updating a conversation", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(null);

    await expect(
      new MessagingInboundService(prisma as never).process({
        tenantId: "tenant-other",
        connectionId: "connection-a",
        externalMessageId: "cross-scope-outbound",
        externalChatId: "5511987654321@s.whatsapp.net",
        conversationType: "DIRECT",
        fromMe: true,
        sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
        type: MessageType.TEXT,
        content: "Escopo incorreto",
        occurredAt: new Date("2026-08-03T12:00:00.000Z"),
      }),
    ).rejects.toThrow("Messaging connection not found for tenant.");

    expect(prisma.messagingConnection.findFirst).toHaveBeenCalledWith({
      where: { id: "connection-a", tenantId: "tenant-other" },
    });
    expect(prisma.conversation.findFirst).not.toHaveBeenCalled();
    expect(prisma.conversation.update).not.toHaveBeenCalled();
  });

  it("creates a conversation on the exact inbound instance instead of reusing another owner match", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValueOnce(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValueOnce(null);
    prisma.conversation.create.mockResolvedValue(
      conversation({ id: "conversation-new", connectionId: "connection-a", departmentId: null }),
    );
    prisma.conversation.findUniqueOrThrow.mockResolvedValue(
      conversation({ id: "conversation-new", connectionId: "connection-a", departmentId: null }),
    );
    prisma.message.create.mockResolvedValue({
      id: "cross-instance-outbound",
      conversationId: "conversation-a",
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-new", connectionId: "connection-a", departmentId: null }),
    );

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "cross-instance-outbound",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: true,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Resposta em outra instância",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.conversation.findFirst).toHaveBeenCalledOnce();
    expect(prisma.conversation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          connectionId: "connection-a",
          departmentId: null,
        }),
      }),
    );
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ conversationId: "conversation-new" }),
      }),
    );
  });

  it("puts an existing contact in the queue when the previous conversation is closed", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(conversation({ id: "conversation-new" }));
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-new",
    });
    prisma.conversation.update.mockResolvedValue(conversation({ id: "conversation-new" }));

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-new",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Nova conversa apos fechamento",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.conversation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant-a",
        contactId: "contact-a",
        connectionId: "connection-a",
        departmentId: null,
        status: ConversationStatus.ABERTA,
      }),
    });
    expect(prisma.lead.upsert).not.toHaveBeenCalled();
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        direction: MessageDirection.SYSTEM,
        type: MessageType.SYSTEM,
        content: "Nova conversa (passiva)",
      }),
    });
  });

  it("keeps a new inbound conversation without department until an attendant starts it", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue({
      ...connection(),
    });
    prisma.department.findFirst.mockResolvedValue({ id: "department-sales" });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(
      conversation({ id: "conversation-default", departmentId: null }),
    );
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-default",
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({ id: "conversation-default", departmentId: null }),
    );

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-default-department",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Nova conversa na fila correta",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.conversation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ departmentId: null }),
    });
    expect(prisma.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({ departmentId: expect.anything() }),
      }),
    );
  });

  it("creates a lead when the inbound sender is a new contact", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(null);
    prisma.contact.upsert.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue(conversation({ id: "conversation-new" }));
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-new",
    });
    prisma.conversation.update.mockResolvedValue(conversation({ id: "conversation-new" }));

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-new-contact",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Primeiro contato",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.lead.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_conversationId: {
          tenantId: "tenant-a",
          conversationId: "conversation-new",
        },
      },
      update: expect.objectContaining({
        contactId: "contact-a",
        departmentId: "department-a",
      }),
      create: expect.objectContaining({
        tenantId: "tenant-a",
        contactId: "contact-a",
        conversationId: "conversation-new",
        departmentId: "department-a",
        status: LeadStatus.NEW,
      }),
    });
    expect(prisma.notification.createMany).toHaveBeenCalledOnce();
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        direction: MessageDirection.SYSTEM,
        type: MessageType.SYSTEM,
        content: "Nova lead (passiva)",
      }),
    });
  });

  it("reuses the unique contact when inbound creation races with another message", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(null);
    prisma.contact.upsert.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-race",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: {
        phone: "5511987654321@s.whatsapp.net",
        normalizedPhone: "+5511987654321",
        displayName: "Cliente",
      },
      type: MessageType.TEXT,
      content: "Mensagem concorrente",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.contact.create).not.toHaveBeenCalled();
    expect(prisma.contact.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_normalizedPhone: {
          tenantId: "tenant-a",
          normalizedPhone: "+5511987654321",
        },
      },
      update: expect.objectContaining({
        archivedAt: null,
        phone: "5511987654321@s.whatsapp.net",
      }),
      create: expect.objectContaining({
        tenantId: "tenant-a",
        normalizedPhone: "+5511987654321",
      }),
    });
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: "conversation-a",
        externalMessageId: "inbound-race",
      }),
    });
  });

  it("does not use the attendant name when an outbound echo creates or updates a contact", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(null);
    prisma.contact.upsert.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-outbound-echo",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation());

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "outbound-echo-race",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: true,
      sender: {
        phone: "5511987654321@s.whatsapp.net",
        normalizedPhone: "+5511987654321",
        displayName: "Nome do atendente",
      },
      type: MessageType.TEXT,
      content: "Mensagem iniciada pelo atendimento",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
      metadata: { displayName: "Nome do atendente" },
    });

    expect(prisma.contact.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ name: undefined }),
        create: expect.objectContaining({ name: "5511987654321@s.whatsapp.net" }),
      }),
    );
  });

  it("clears a pending reply for a new WhatsApp outbound message after the latest inbound", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ createdAt: new Date("2026-08-03T11:55:00.000Z") });
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation({ unreadCount: 2 }));
    prisma.conversation.findUniqueOrThrow.mockResolvedValue(conversation({ unreadCount: 2 }));
    prisma.message.create.mockResolvedValue({
      id: "external-outbound",
      conversationId: "conversation-a",
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 0 }));
    const realtime = {
      publishMessageCreated: vi.fn(),
      publishConversationUpdated: vi.fn(),
      publishUnreadUpdated: vi.fn(),
    };

    await new MessagingInboundService(prisma as never, undefined, realtime as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "phone-outbound-1",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: true,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Resposta pelo WhatsApp",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.message.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        conversationId: "conversation-a",
        direction: MessageDirection.INBOUND,
        readAt: null,
        createdAt: { lt: new Date("2026-08-03T12:00:00.000Z") },
      },
      data: { readAt: new Date("2026-08-03T12:00:00.000Z") },
    });
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ unreadCount: 0 }) }),
    );
    const createdMessage = prisma.message.create.mock.calls.find(
      ([input]) => input.data.direction === MessageDirection.OUTBOUND,
    )?.[0].data;
    expect(createdMessage).toMatchObject({ direction: MessageDirection.OUTBOUND });
    expect(createdMessage).not.toHaveProperty("authorMembershipId");
    expect(realtime.publishUnreadUpdated).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      conversationId: "conversation-a",
      unreadCount: 0,
    });
  });

  it("does not clear pending replies for an out-of-order WhatsApp outbound message", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ createdAt: new Date("2026-08-03T12:05:00.000Z") });
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(
      conversation({
        unreadCount: 2,
        lastMessagePreview: "Entrada mais recente",
        lastMessageAt: new Date("2026-08-03T12:05:00.000Z"),
      }),
    );
    prisma.conversation.findUniqueOrThrow.mockResolvedValue(
      conversation({
        unreadCount: 2,
        lastMessagePreview: "Entrada mais recente",
        lastMessageAt: new Date("2026-08-03T12:05:00.000Z"),
      }),
    );
    prisma.message.create.mockResolvedValue({
      id: "old-external-outbound",
      conversationId: "conversation-a",
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(
      conversation({
        unreadCount: 2,
        lastMessagePreview: "Entrada mais recente",
        lastMessageAt: new Date("2026-08-03T12:05:00.000Z"),
      }),
    );

    await new MessagingInboundService(prisma as never).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "phone-outbound-old",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: true,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.TEXT,
      content: "Resposta antiga",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.message.updateMany).not.toHaveBeenCalled();
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unreadCount: 2,
          lastMessagePreview: "Entrada mais recente",
          lastMessageAt: new Date("2026-08-03T12:05:00.000Z"),
        }),
      }),
    );
  });

  it("does not clear pending replies while importing outbound history", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation({ unreadCount: 2 }));
    prisma.message.create.mockResolvedValue({
      id: "historical-outbound",
      conversationId: "conversation-a",
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 2 }));

    await new MessagingInboundService(prisma as never).process(
      {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        externalMessageId: "historical-outbound-1",
        externalChatId: "5511987654321@s.whatsapp.net",
        conversationType: "DIRECT",
        fromMe: true,
        sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
        type: MessageType.TEXT,
        content: "Histórico antigo",
        occurredAt: new Date("2026-08-03T12:00:00.000Z"),
      },
      { historical: true },
    );

    expect(prisma.message.updateMany).not.toHaveBeenCalled();
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ unreadCount: 2 }) }),
    );
  });

  it("does not block inbound messages while looking up WhatsApp profile pictures", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
    const realtime = {
      publishMessageCreated: vi.fn(),
      publishConversationUpdated: vi.fn(),
      publishContactUpdated: vi.fn(),
      publishUnreadUpdated: vi.fn(),
    };
    const evolution = { fetchProfilePictureUrl: vi.fn() };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      realtime as never,
      evolution as never,
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-photo",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: {
        phone: "5511987654321@s.whatsapp.net",
        normalizedPhone: "+5511987654321",
        displayName: "Douglas Rezende",
      },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
      metadata: { remoteJid: "5511987654321@s.whatsapp.net" },
    });

    expect(evolution.fetchProfilePictureUrl).not.toHaveBeenCalled();
    expect(prisma.contact.updateMany).not.toHaveBeenCalled();
    expect(realtime.publishContactUpdated).not.toHaveBeenCalled();
  });

  it("uses the profile picture URL from the Evolution webhook when present", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.contact.updateMany.mockResolvedValue({ count: 1 });
    prisma.conversation.findFirst.mockResolvedValue(conversation());
    prisma.message.create.mockResolvedValue({
      id: "message-inbound",
      conversationId: "conversation-a",
      status: MessageStatus.CREATED,
      createdAt: new Date("2026-08-03T12:00:00.000Z"),
    });
    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
    const evolution = { fetchProfilePictureUrl: vi.fn() };

    await new MessagingInboundService(
      prisma as never,
      undefined,
      undefined,
      evolution as never,
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "inbound-photo-webhook",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: {
        phone: "5511987654321@s.whatsapp.net",
        normalizedPhone: "+5511987654321",
        displayName: "Douglas Rezende",
      },
      type: MessageType.TEXT,
      content: "Oi",
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
      metadata: {
        remoteJid: "5511987654321@s.whatsapp.net",
        profilePictureUrl: "https://pps.whatsapp.net/v/profile-picture-from-webhook.jpg",
      },
    });

    expect(evolution.fetchProfilePictureUrl).not.toHaveBeenCalled();
    expect(prisma.contact.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { avatarUrl: "https://pps.whatsapp.net/v/profile-picture-from-webhook.jpg" },
      }),
    );
  });

  it("downloads inbound media through Evolution before falling back to encrypted provider URLs", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    configurePersistedMedia(prisma);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());

    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
    const mediaStorage = {
      storeDownloaded: vi.fn().mockResolvedValue({
        objectKey: "tenants/t/messages/media.jpg",
        mimeType: "image/jpeg",
        fileName: "media.jpg",
        sizeBytes: 5,
        checksum: "checksum",
      }),
    };
    const evolution = {
      getBase64FromMediaMessage: vi.fn().mockResolvedValue({
        body: Buffer.from("plain"),
        mimeType: "image/jpeg",
        fileName: "media.jpg",
      }),
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await new MessagingInboundService(
      prisma as never,
      mediaStorage as never,
      undefined,
      evolution as never,
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "image-1",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.IMAGE,
      content: "Foto",
      media: {
        url: "https://mmg.whatsapp.net/v/media.enc",
        mimetype: "image/jpeg",
        rawMessage: { key: { id: "image-1" } },
      },
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(evolution.getBase64FromMediaMessage).toHaveBeenCalledWith({
      instanceName: "tenant-a-suporte",
      message: { key: { id: "image-1" } },
      maxBytes: 8 * 1024 * 1024,
    });
    expect(fetchSpy).not.toHaveBeenCalledWith("https://mmg.whatsapp.net/v/media.enc");
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        mediaStorageKey: null,
        mediaState: "PENDING",
      }),
    });
    expect(prisma.message.update).toHaveBeenCalledWith({
      where: { tenantId_id: { tenantId: "tenant-a", id: "message-media" } },
      data: expect.objectContaining({
        mediaStorageKey: "tenants/t/messages/media.jpg",
        mediaMimeType: "image/jpeg",
        mediaState: "READY",
      }),
    });
    expect(prisma.$transaction).toHaveBeenNthCalledWith(1, expect.any(Function), undefined);
    expect(prisma.$transaction).toHaveBeenNthCalledWith(2, expect.any(Function), {
      timeout: 120000,
    });
  });

  it("accepts downloaded WhatsApp voice audio with opus codec MIME parameters", async () => {
    const prisma = prismaMock();
    prisma.messagingConnection.findFirst.mockResolvedValue(connection());
    configurePersistedMedia(prisma);
    prisma.contact.findFirst.mockResolvedValue(contact());
    prisma.contact.update.mockResolvedValue(contact());
    prisma.conversation.findFirst.mockResolvedValue(conversation());

    prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
    const mediaStorage = {
      storeDownloaded: vi.fn().mockImplementation(async (input) => ({
        objectKey: "tenants/t/messages/audio.oga",
        mimeType: input.mimeType.split(";")[0],
        fileName: "audio.oga",
        sizeBytes: input.body.byteLength,
        checksum: "checksum",
      })),
    };
    const evolution = {
      getBase64FromMediaMessage: vi.fn().mockResolvedValue({
        body: Buffer.from("OggSvoice"),
        mimeType: "audio/ogg; codecs=opus",
        fileName: "audio.oga",
      }),
    };

    await new MessagingInboundService(
      prisma as never,
      mediaStorage as never,
      undefined,
      evolution as never,
    ).process({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      externalMessageId: "voice-1",
      externalChatId: "5511987654321@s.whatsapp.net",
      conversationType: "DIRECT",
      fromMe: false,
      sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
      type: MessageType.VOICE,
      media: {
        url: "https://mmg.whatsapp.net/v/audio.enc",
        mimetype: "audio/ogg; codecs=opus",
        rawMessage: { key: { id: "voice-1" } },
      },
      occurredAt: new Date("2026-08-03T12:00:00.000Z"),
    });

    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: MessageType.VOICE,
        mediaStorageKey: null,
        mediaMimeType: "audio/ogg; codecs=opus",
        mediaState: "PENDING",
      }),
    });
    expect(prisma.message.update).toHaveBeenCalledWith({
      where: { tenantId_id: { tenantId: "tenant-a", id: "message-media" } },
      data: expect.objectContaining({
        mediaStorageKey: "tenants/t/messages/audio.oga",
        mediaMimeType: "audio/ogg",
        mediaState: "READY",
      }),
    });
    expect(prisma.$transaction).toHaveBeenNthCalledWith(1, expect.any(Function), undefined);
    expect(prisma.$transaction).toHaveBeenNthCalledWith(2, expect.any(Function), {
      timeout: 120000,
    });
  });
});

describe("normalizeLiveTimelineTimestamp", () => {
  it("places a live message after a log already stored in the same second", () => {
    expect(
      normalizeLiveTimelineTimestamp(
        new Date("2026-10-09T00:05:00.000Z"),
        new Date("2026-10-09T00:05:00.500Z"),
        false,
      ).toISOString(),
    ).toBe("2026-10-09T00:05:00.501Z");
  });

  it("preserves different seconds and historical imports", () => {
    const nextSecond = new Date("2026-10-09T00:05:01.000Z");
    expect(
      normalizeLiveTimelineTimestamp(nextSecond, new Date("2026-10-09T00:05:00.500Z"), false),
    ).toBe(nextSecond);
    const historical = new Date("2026-10-09T00:05:00.000Z");
    expect(
      normalizeLiveTimelineTimestamp(historical, new Date("2026-10-09T00:05:00.500Z"), true),
    ).toBe(historical);
  });
});

function connection() {
  return {
    id: "connection-a",
    tenantId: "tenant-a",
    externalReference: "tenant-a-suporte",
    ownerPhoneNormalized: "+5511888888888",
    timezone: "America/Sao_Paulo",
  };
}

function contact() {
  return {
    id: "contact-a",
    tenantId: "tenant-a",
    phone: "5511987654321",
    normalizedPhone: "+5511987654321",
    name: "Cliente",
    instance: "tenant-a-suporte",
    departmentId: "department-a",
    customerDepartmentId: "customer-department-a",
    contactDepartmentId: "contact-department-a",
    departmentName: "Legado",
    customerId: "customer-a",
  };
}

function conversation(overrides: Record<string, unknown> = {}) {
  return {
    id: "conversation-a",
    tenantId: "tenant-a",
    contactId: "contact-a",
    connectionId: "connection-a",
    departmentId: "department-a",
    status: ConversationStatus.ABERTA,
    unreadCount: 0,
    lastMessageAt: new Date("2026-08-03T11:00:00.000Z"),
    closedAt: null,
    ...overrides,
  };
}

function prismaMock() {
  const prisma = {
    aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
    aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn().mockResolvedValue([{ serviceEnabled: true }]),
    $executeRaw: vi.fn().mockResolvedValue(0),
    messagingConnection: { findFirst: vi.fn() },
    message: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    contact: {
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn(),
      upsert: vi.fn(),
    },
    conversation: {
      findFirst: vi.fn(),
      findUniqueOrThrow: vi.fn().mockResolvedValue(conversation()),
      create: vi.fn(),
      update: vi.fn(),
    },
    department: { findFirst: vi.fn().mockResolvedValue({ id: "department-a" }) },
    contactDepartment: { findFirst: vi.fn().mockResolvedValue({ name: "Financeiro" }) },
    customerDepartment: { findFirst: vi.fn().mockResolvedValue({ name: "Financeiro" }) },
    customer: {
      findFirst: vi.fn().mockResolvedValue({
        id: "customer-a",
        tenantId: "tenant-a",
        name: "Cliente XPTO",
        archivedAt: null,
      }),
    },
    contactTag: { count: vi.fn().mockResolvedValue(0) },
    tenantMembership: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "membership-a",
          role: { key: "tenant_admin", metadata: {}, permissions: [] },
        },
      ]),
    },
    lead: { upsert: vi.fn().mockResolvedValue({ id: "lead-a" }) },
    notification: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([
        {
          id: "notification-a",
          membershipId: "membership-a",
          departmentId: "department-a",
          kind: "LEAD_CREATED",
        },
      ]),
    },
    customerCustomFieldValue: { findMany: vi.fn().mockResolvedValue([]) },
    contactCustomFieldValue: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(
      async (callback: (client: unknown) => unknown, _options?: { timeout?: number }) =>
        callback(prisma),
    ),
  };
  Object.assign(prisma.message, {
    findMany: vi.fn(async (query) => {
      if (query.where.AND[0].externalIdentityOrigin) return [];
      const row = await prisma.message.findFirst({
        where: query.where.AND[1],
        ...(query.select ? { select: query.select } : {}),
      });
      return row
        ? [{ ...row, externalIdentityOrigin: query.where.AND[0].externalIdentityOrigin }]
        : [];
    }),
  });
  return prisma;
}

function configurePersistedMedia(prisma: ReturnType<typeof prismaMock>) {
  let persisted: Record<string, unknown> | null = null;
  prisma.message.findFirst.mockImplementation(async () => persisted);
  prisma.message.create.mockImplementation(async ({ data }) => {
    persisted = { ...data, id: "message-media" };
    return persisted;
  });
  prisma.message.update.mockImplementation(async ({ data }) => {
    persisted = { ...persisted, ...data };
    return persisted;
  });
}

function retainedContact() {
  return {
    tenantId: "tenant-a",
    connectionId: "connection-a",
    externalMessageId: "retained-contact",
    externalChatId: "5511987654321@s.whatsapp.net",
    conversationType: "DIRECT" as const,
    fromMe: false,
    sender: { phone: "5511987654321", normalizedPhone: "+5511987654321" },
    type: MessageType.DOCUMENT,
    content: "[contato] Teste",
    occurredAt: new Date("2026-09-22T12:00:00Z"),
    media: {
      inlineBody: Buffer.from("BEGIN:VCARD\r\nFN:Teste\r\nEND:VCARD"),
      mimetype: "text/vcard",
      fileName: "contato.vcf",
    },
  };
}

it("keeps the last Bot response as inbox preview and suppresses welcome/absence", async () => {
  const prisma = prismaMock();
  prisma.messagingConnection.findFirst.mockResolvedValue({
    ...connection(),
    welcomeEnabled: true,
    welcomeExistingMessage: "Saudação antiga",
  });
  prisma.message.findFirst.mockResolvedValue(null);
  prisma.contact.findFirst.mockResolvedValue(contact());
  prisma.contact.update.mockResolvedValue(contact());
  prisma.conversation.findFirst.mockResolvedValue(conversation());
  prisma.message.create.mockResolvedValue({
    id: "inbound-bot",
    conversationId: "conversation-a",
    status: MessageStatus.CREATED,
    createdAt: new Date("2026-11-18T12:00:00Z"),
  });
  prisma.conversation.update.mockResolvedValue(conversation({ unreadCount: 1 }));
  const at = new Date("2026-11-18T12:00:01Z");
  const bot = {
    prepare: vi.fn(async () => ({ suppressAutomaticReply: true, advance: true })),
    advance: vi.fn(async () => ({
      transferred: false,
      messages: [{ id: "bot-message", content: "Como ajudar?", createdAt: at }],
    })),
    stop: vi.fn(),
  };
  const outbound = {
    publishQueuedBotMessages: vi.fn(async () => {}),
    queueAutomatedText: vi.fn(),
    queueAutomatedMedia: vi.fn(),
  };
  await new MessagingInboundService(
    prisma as never,
    undefined,
    undefined,
    undefined,
    outbound as never,
    undefined,
    undefined,
    bot as never,
  ).process({ ...retainedContact(), type: MessageType.TEXT, media: undefined, content: "Oi" });
  expect(prisma.conversation.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ lastMessagePreview: "Como ajudar?", lastMessageAt: at }),
    }),
  );
  expect(outbound.publishQueuedBotMessages).toHaveBeenCalledWith("tenant-a", ["bot-message"]);
  expect(outbound.queueAutomatedText).not.toHaveBeenCalled();
});

it("routes preserved open histories by real activity with stable tie breakers", async () => {
  const prisma = prismaMock();
  prisma.conversation.findFirst.mockResolvedValue(conversation());
  const service = new MessagingInboundService(prisma as never);
  await (service as never).findOrCreateConversation(
    prisma,
    {
      tenantId: "tenant-a",
      connectionId: "connection-a",
      conversationType: "DIRECT",
      externalChatId: "5511987654321@s.whatsapp.net",
    },
    contact(),
    null,
    false,
  );
  expect(prisma.conversation.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        tenantId: "tenant-a",
        connectionId: "connection-a",
        status: { not: ConversationStatus.FECHADA },
      }),
      orderBy: [
        { lastMessageAt: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "asc" },
      ],
    }),
  );
});
