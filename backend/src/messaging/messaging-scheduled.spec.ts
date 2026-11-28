import { describe, expect, it, vi } from "vitest";
import { MessagingOutboundService } from "./messaging-outbound.service";

const occurrenceAt = new Date("2026-09-27T14:00:00.000Z");
const connection = {
  id: "connection-a",
  tenantId: "tenant-a",
  name: "Atendimento",
  archivedAt: null,
  serviceEnabled: true,
  timezone: "America/Sao_Paulo",
};
const conversation = {
  id: "conversation-a",
  tenantId: "tenant-a",
  connectionId: "connection-a",
  externalChatId: "5511999999999@s.whatsapp.net",
  archivedAt: null,
  status: "EM_ANDAMENTO",
  conversationType: "DIRECT",
  assignedMembershipId: "membership-a",
  contact: {
    id: "contact-a",
    name: "Maria",
    phone: "+5511999999999",
    email: "maria@example.com",
    departmentName: "Comercial",
    customer: {
      id: "customer-a",
      tenantId: "tenant-a",
      name: "Cliente XPTO",
      archivedAt: null,
    },
    contactDepartment: {
      tenantId: "tenant-a",
      name: "Financeiro",
      archivedAt: null,
    },
  },
  connection,
  department: { name: "Vendas" },
};

function message(data: Record<string, unknown>) {
  return {
    id: "message-a",
    tenantId: "tenant-a",
    conversationId: "conversation-a",
    connectionId: "connection-a",
    direction: "OUTBOUND",
    type: "TEXT",
    status: "QUEUED",
    authorMembershipId: "membership-a",
    content: "",
    createdAt: occurrenceAt,
    updatedAt: occurrenceAt,
    reactions: [],
    quotedMessage: null,
    authorMembership: null,
    ...data,
  };
}

function setup(
  options: {
    existing?: ReturnType<typeof message> | null;
    mediaStorage?: object;
    senderDisplayName?: object;
    timezone?: string;
    now?: Date;
  } = {},
) {
  const tx = {
    $queryRaw: vi.fn(async (query) => {
      const sql = query.strings.join("?");
      if (sql.includes("FROM conversations"))
        return [
          {
            assignedMembershipId: "membership-a",
            status: "EM_ANDAMENTO",
            conversationType: "DIRECT",
          },
        ];
      if (sql.includes("FROM conversation_routing_states")) return [];
      throw new Error("Unexpected scheduled-message routing query");
    }),
    // Positive fixtures include the frozen legacy contract already required by connection licensing.
    tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
    message: {
      findFirst: vi.fn().mockResolvedValue(options.existing ?? null),
      create: vi.fn().mockImplementation(async ({ data }) => message(data)),
    },
    messagingConnection: { findFirst: vi.fn().mockResolvedValue(connection) },
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({
        id: "membership-a",
        role: {
          key: "agent",
          metadata: { connectionIds: ["connection-a"] },
          permissions: [
            { permissionId: "chat.agent_name.show" },
            { permissionId: "messages.send" },
            { permissionId: "contacts.additional_fields.read" },
          ],
        },
      }),
    },
    outboxEvent: { create: vi.fn().mockResolvedValue({}) },
    schedule: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    conversation: { update: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    message: { findFirst: vi.fn().mockResolvedValue(options.existing ?? null) },
    conversation: {
      findFirst: vi.fn().mockResolvedValue({
        ...conversation,
        connection: { ...connection, timezone: options.timezone ?? connection.timezone },
      }),
    },
    schedule: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tenantMembership: tx.tenantMembership,
    customerCustomFieldValue: { findMany: vi.fn().mockResolvedValue([]) },
    contactCustomFieldValue: {
      findMany: vi.fn().mockResolvedValue([
        {
          tenantId: "tenant-a",
          value: "Premium",
          field: {
            label: "Plano",
            variableKey: "plano",
            type: "TEXT",
            mask: null,
            tenantId: "tenant-a",
          },
        },
      ]),
    },
    $transaction: vi.fn().mockImplementation(async (callback) => callback(tx)),
  };
  const dispatcher = { dispatchMessage: vi.fn().mockResolvedValue(true) };
  const realtime = {
    publishMessageCreated: vi.fn(),
    publishConversationUpdated: vi.fn(),
  };
  const service = new MessagingOutboundService(
    prisma as never,
    {} as never,
    dispatcher as never,
    options.mediaStorage as never,
    undefined,
    realtime as never,
    options.senderDisplayName as never,
    { now: () => options.now ?? occurrenceAt },
  );
  return { service, prisma, tx, dispatcher, realtime };
}

describe("MessagingOutboundService scheduled messages", () => {
  it("renders current conversation variables and atomically creates Message, Outbox and schedule link", async () => {
    const { service, prisma, tx, dispatcher } = setup();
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

    await expect(
      service.queueScheduledMessage({
        tenantId: "tenant-a",
        scheduleId: "schedule-a",
        claimedVersion: 3,
        occurrenceAt,
        conversationId: "conversation-a",
        createdByMembershipId: "membership-a",
        content:
          "Olá, {{nome}} da {{cliente}} / {{empresa}} — plano {{plano}} / {{departamento}} / {{cliente.plano}}",
      }),
    ).resolves.toMatchObject({ created: true });

    expect(tx.tenantSubscription.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: "tenant-a" }),
        select: { compositionSnapshot: true },
      }),
    );
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          clientMessageId: "schedule:schedule-a:2026-09-27T14:00:00.000Z",
          content:
            "Olá, Maria da Cliente XPTO / Cliente XPTO — plano Premium / Financeiro / Corporativo",
          authorMembershipId: "membership-a",
          status: "QUEUED",
        }),
      }),
    );
    expect(tx.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ aggregateId: "message-a" }) }),
    );
    expect(tx.schedule.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "schedule-a",
          executionStatus: "CLAIMED",
          version: 3,
        }),
        data: expect.objectContaining({ executionStatus: "QUEUED", messageId: "message-a" }),
      }),
    );
    expect(dispatcher.dispatchMessage).toHaveBeenCalledWith("message-a");
    expect(prisma.contactCustomFieldValue.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant-a",
          contactId: "contact-a",
          field: { tenantId: "tenant-a", table: "CONTACTS", archivedAt: null },
        },
      }),
    );
  });

  it("does not resolve additional-field templates after the creator loses read permission", async () => {
    const { service, prisma, tx } = setup();
    prisma.tenantMembership.findFirst.mockResolvedValue({
      id: "membership-a",
      role: {
        key: "agent",
        metadata: { connectionIds: ["connection-a"] },
        permissions: [{ permissionId: "messages.send" }],
      },
    });

    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-restricted",
      claimedVersion: 2,
      occurrenceAt,
      conversationId: "conversation-a",
      createdByMembershipId: "membership-a",
      content: "Plano: {{plano}}",
    });

    expect(prisma.contactCustomFieldValue.findMany).not.toHaveBeenCalled();
    expect(prisma.customerCustomFieldValue.findMany).not.toHaveBeenCalled();
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "Plano: {{plano}}" }),
      }),
    );
  });

  it("prefixes the active attendant name using the same display-name rule as normal chat", async () => {
    const senderDisplayName = {
      resolveForMembership: vi.fn().mockResolvedValue("Ana Atendimento"),
    };
    const { service, tx } = setup({ senderDisplayName });

    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-a",
      claimedVersion: 3,
      occurrenceAt,
      conversationId: "conversation-a",
      createdByMembershipId: "membership-a",
      content: "Olá, {{nome}}",
    });

    expect(senderDisplayName.resolveForMembership).toHaveBeenCalledWith(tx, {
      tenantId: "tenant-a",
      membershipId: "membership-a",
      roleKey: "agent",
    });
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "*Ana Atendimento:*\n\nOlá, Maria" }),
      }),
    );
  });

  it("renders the greeting using the connection timezone and injected effective-send clock", async () => {
    const { service, tx } = setup({
      timezone: "America/Manaus",
      now: new Date("2026-09-17T16:00:00.000Z"),
    });

    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-timezone",
      claimedVersion: 1,
      occurrenceAt: new Date("2026-09-17T15:00:00.000Z"),
      conversationId: "conversation-a",
      createdByMembershipId: "membership-a",
      content: "{{saudacao}}, {{nome}}",
    });

    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: "Boa tarde, Maria" }),
      }),
    );
  });

  it("reuses the deterministic existing Message after recovery instead of creating another", async () => {
    const existing = message({
      clientMessageId: "schedule:schedule-a:2026-09-27T14:00:00.000Z",
    });
    const { service, prisma } = setup({ existing });

    await expect(
      service.queueScheduledMessage({
        tenantId: "tenant-a",
        scheduleId: "schedule-a",
        claimedVersion: 8,
        occurrenceAt,
        conversationId: "conversation-a",
        createdByMembershipId: "membership-a",
        content: "Não deve duplicar",
      }),
    ).resolves.toMatchObject({ created: false });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.schedule.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ version: 8, executionStatus: "CLAIMED" }),
        data: expect.objectContaining({ messageId: "message-a", executionStatus: "QUEUED" }),
      }),
    );
  });

  it("stores one validated attachment and materializes it as outbound media", async () => {
    const mediaStorage = {
      storeDownloaded: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/file",
        checksum: "checksum-a",
        mimeType: "text/plain",
        fileName: "lembrete.txt",
        sizeBytes: 5,
      }),
      deleteObject: vi.fn().mockResolvedValue(undefined),
    };
    const { service, tx } = setup({ mediaStorage });

    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-a",
      claimedVersion: 3,
      occurrenceAt,
      conversationId: "conversation-a",
      createdByMembershipId: "membership-a",
      content: "Arquivo para {{nome}}",
      attachment: {
        fileName: "lembrete.txt",
        mimeType: "text/plain",
        size: 5,
        dataUrl: "data:text/plain;base64,VGVzdGU=",
      },
    });

    expect(mediaStorage.storeDownloaded).toHaveBeenCalledOnce();
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "DOCUMENT",
          content: "Arquivo para Maria",
          mediaStorageKey: "tenants/tenant-a/messages/file",
          mediaFileName: "lembrete.txt",
          mediaSize: 5,
        }),
      }),
    );
  });

  it("keeps a captionless scheduled image free of an automatic signature", async () => {
    const mediaStorage = {
      storeDownloaded: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/image",
        checksum: "checksum-image",
        mimeType: "image/jpeg",
        fileName: "foto.jpg",
        sizeBytes: 4,
      }),
      deleteObject: vi.fn().mockResolvedValue(undefined),
    };
    const senderDisplayName = {
      resolveForMembership: vi.fn().mockResolvedValue("Ana Atendimento"),
    };
    const { service, tx } = setup({ mediaStorage, senderDisplayName });

    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-image",
      claimedVersion: 2,
      occurrenceAt,
      conversationId: "conversation-a",
      createdByMembershipId: "membership-a",
      content: "",
      attachment: {
        fileName: "foto.jpg",
        mimeType: "image/jpeg",
        size: 4,
        dataUrl: "data:image/jpeg;base64,VGVzdA==",
      },
    });

    expect(senderDisplayName.resolveForMembership).not.toHaveBeenCalled();
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "IMAGE",
          content: null,
          mediaCaption: null,
        }),
      }),
    );
  });

  it("adds the attendant signature once to a captioned scheduled image", async () => {
    const mediaStorage = {
      storeDownloaded: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/image-captioned",
        checksum: "checksum-image-captioned",
        mimeType: "image/jpeg",
        fileName: "foto.jpg",
        sizeBytes: 4,
      }),
      deleteObject: vi.fn().mockResolvedValue(undefined),
    };
    const senderDisplayName = {
      resolveForMembership: vi.fn().mockResolvedValue("Ana Atendimento"),
    };
    const { service, tx } = setup({ mediaStorage, senderDisplayName });

    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-image-captioned",
      claimedVersion: 2,
      occurrenceAt,
      conversationId: "conversation-a",
      createdByMembershipId: "membership-a",
      content: "Legenda da imagem",
      attachment: {
        fileName: "foto.jpg",
        mimeType: "image/jpeg",
        size: 4,
        dataUrl: "data:image/jpeg;base64,VGVzdA==",
      },
    });

    expect(senderDisplayName.resolveForMembership).toHaveBeenCalledOnce();
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "IMAGE",
          content: "*Ana Atendimento:*\n\nLegenda da imagem",
          mediaCaption: "*Ana Atendimento:*\n\nLegenda da imagem",
        }),
      }),
    );
  });

  it("keeps scheduled audio enabled when the creator retains the send-message permission", async () => {
    const mediaStorage = {
      storeDownloaded: vi.fn().mockResolvedValue({
        objectKey: "tenants/tenant-a/messages/audio",
        checksum: "checksum-audio",
        mimeType: "audio/webm",
        fileName: "audio.webm",
        sizeBytes: 4,
      }),
      deleteObject: vi.fn().mockResolvedValue(undefined),
    };
    const { service, prisma, tx } = setup({ mediaStorage });
    prisma.tenantMembership.findFirst.mockResolvedValue({
      id: "membership-a",
      role: {
        key: "agent",
        metadata: { connectionIds: ["connection-a"] },
        permissions: [{ permissionId: "messages.send" }],
      },
    });

    await expect(
      service.queueScheduledMessage({
        tenantId: "tenant-a",
        scheduleId: "schedule-audio",
        claimedVersion: 2,
        occurrenceAt,
        conversationId: "conversation-a",
        createdByMembershipId: "membership-a",
        content: "",
        attachment: {
          fileName: "audio.webm",
          mimeType: "audio/webm",
          size: 4,
          dataUrl: "data:audio/webm;base64,VGVzdA==",
        },
      }),
    ).resolves.toMatchObject({ created: true });
    expect(mediaStorage.storeDownloaded).toHaveBeenCalledWith(
      expect.objectContaining({ messageType: "VOICE" }),
    );
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "VOICE" }) }),
    );
  });

  it("rejects delivery when the stored creator is no longer active", async () => {
    const { service, prisma, tx } = setup();
    prisma.tenantMembership.findFirst.mockResolvedValue(null);

    await expect(
      service.queueScheduledMessage({
        tenantId: "tenant-a",
        scheduleId: "schedule-a",
        claimedVersion: 3,
        occurrenceAt,
        conversationId: "conversation-a",
        createdByMembershipId: "inactive-membership",
        content: "Mensagem agendada",
      }),
    ).rejects.toThrow("não possui mais um vínculo ativo");

    expect(prisma.tenantMembership.findFirst).toHaveBeenCalledWith({
      where: {
        id: "inactive-membership",
        tenantId: "tenant-a",
        status: "ACTIVE",
        user: { status: "ACTIVE" },
      },
      select: {
        id: true,
        role: {
          select: {
            key: true,
            metadata: true,
            permissions: { select: { permissionId: true } },
          },
        },
      },
    });
    expect(tx.message.create).not.toHaveBeenCalled();
  });

  it("allows a legacy backfilled schedule without creator using the service identity", async () => {
    const senderDisplayName = { resolveForMembership: vi.fn() };
    const { service, prisma, tx } = setup({ senderDisplayName });
    await service.queueScheduledMessage({
      tenantId: "tenant-a",
      scheduleId: "schedule-legacy",
      claimedVersion: 3,
      occurrenceAt,
      conversationId: "conversation-a",
      createdByMembershipId: null,
      content: "Mensagem legada",
    });
    expect(prisma.tenantMembership.findFirst).not.toHaveBeenCalled();
    expect(senderDisplayName.resolveForMembership).not.toHaveBeenCalled();
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ authorMembershipId: null }) }),
    );
  });

  it("rejects delivery when the creator lost access to the conversation connection", async () => {
    const { service, prisma, tx } = setup();
    prisma.tenantMembership.findFirst.mockResolvedValue({
      id: "membership-a",
      role: {
        key: "agent",
        metadata: { connectionIds: ["connection-other"] },
        permissions: [{ permissionId: "messages.send" }],
      },
    });
    await expect(
      service.queueScheduledMessage({
        tenantId: "tenant-a",
        scheduleId: "schedule-a",
        claimedVersion: 3,
        occurrenceAt,
        conversationId: "conversation-a",
        createdByMembershipId: "membership-a",
        content: "Mensagem sem acesso",
      }),
    ).rejects.toThrow("não possui mais acesso");
    expect(tx.message.create).not.toHaveBeenCalled();
  });
});
