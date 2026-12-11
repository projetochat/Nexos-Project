import { unexpectedDependency } from "../../test-support/unexpected-dependency";
import { describe, expect, it, vi } from "vitest";
import {
  ConversationStatus,
  MessagingConnectionStatus,
  MessagingProviderType,
} from "../generated/prisma";
import { ConversationsController } from "./conversations.controller";

describe("ConversationsController unread total", () => {
  it("sums unread messages from every accessible in-progress conversation", async () => {
    const aggregate = vi.fn().mockResolvedValue({ _sum: { unreadCount: 7 } });
    const controller = new ConversationsController(
      { conversation: { aggregate } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(
      controller.unreadTotal({ tenantId: "tenant-a", roleKey: "tenant_admin" } as never),
    ).resolves.toEqual({ unreadCount: 7 });
    expect(aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        _sum: { unreadCount: true },
        where: expect.objectContaining({ AND: expect.any(Array) }),
      }),
    );
  });
});

describe("ConversationsController contact variable context", () => {
  const current = (permissions: string[] = []) =>
    ({ tenantId: "tenant-a", roleKey: "agent", permissions }) as never;
  function conversation(contactDepartmentTenantId: string) {
    const now = new Date("2026-10-05T12:00:00.000Z");
    return {
      id: "conversation-a",
      tenantId: "tenant-a",
      contactId: "contact-a",
      connectionId: null,
      externalChatId: null,
      departmentId: null,
      assignedMembershipId: null,
      status: ConversationStatus.ABERTA,
      isGroup: false,
      createdAt: now,
      updatedAt: now,
      lastMessageAt: null,
      protocol: null,
      unreadCount: 0,
      lastMessagePreview: null,
      inboxArchivedAt: null,
      messages: [],
      lead: null,
      assignedMembership: null,
      department: null,
      connection: null,
      contact: {
        id: "contact-a",
        name: "Ana",
        phone: "5511999990000",
        avatarUrl: null,
        customerId: "customer-a",
        email: "ana@exemplo.com",
        departmentName: "Legado",
        customerDepartmentId: "customer-department-a",
        customerDepartment: {
          id: "customer-department-a",
          tenantId: contactDepartmentTenantId,
          name: "Financeiro",
          active: false,
          archivedAt: null,
        },
        contactDepartmentId: "contact-department-a",
        contactDepartment: {
          id: "contact-department-a",
          tenantId: contactDepartmentTenantId,
          name: "Financeiro",
          color: "#123456",
          archivedAt: null,
        },
        companyRole: null,
        instance: null,
        customer: null,
        tags: [],
        customFieldValues: [],
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  it("serializes the customer department even when it became inactive", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    expect(
      controller["serialize"](conversation("tenant-a") as never, current()).contact,
    ).toMatchObject({
      contactDepartmentId: "customer-department-a",
      contactDepartment: { id: "customer-department-a", nome: "Financeiro", cor: "#3B82F6" },
    });
  });

  it("uses the conversation group image in the chat avatar", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const value = {
      ...conversation("tenant-a"),
      isGroup: true,
      groupImageUrl: "https://example.test/group.jpg",
    };

    expect(controller["serialize"](value as never, current()).contact?.avatar_url).toBe(
      "https://example.test/group.jpg",
    );
  });

  it("keeps the tenant-safe legacy department as a read-only transition fallback", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const value = conversation("tenant-a");
    value.contact.customerDepartmentId = null as never;
    value.contact.customerDepartment = null as never;

    expect(controller["serialize"](value as never, current()).contact).toMatchObject({
      departamento: "Financeiro",
      contactDepartmentId: "contact-department-a",
      contactDepartment: { id: "contact-department-a", nome: "Financeiro", cor: "#123456" },
    });
  });

  it("exposes the latest message type and duration for inbox previews", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const value = {
      ...conversation("tenant-a"),
      lastMessagePreview: "[audio]",
      messages: [{ type: "VOICE", mediaDurationMs: 2_000 }],
    };

    expect(controller["serialize"](value as never, current())).toMatchObject({
      lastMessagePreview: "[audio]",
      lastMessageType: "voice",
      lastMessageDurationMs: 2_000,
    });
  });

  it("does not expose a contact department relation from another tenant", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    expect(
      controller["serialize"](conversation("tenant-b") as never, current()).contact,
    ).toMatchObject({
      contactDepartmentId: null,
      contactDepartment: null,
    });
  });

  it("exposes only the selected instance timezone and typed field metadata", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const base = conversation("tenant-a");
    const value = {
      ...base,
      connectionId: "connection-a",
      connection: {
        id: "connection-a",
        name: "Comercial",
        providerType: MessagingProviderType.EVOLUTION,
        status: MessagingConnectionStatus.CONNECTED,
        externalReference: "commercial-a",
        timezone: "America/Manaus",
        color: null,
        logoUrl: null,
      },
      contact: {
        ...base.contact,
        customFieldValues: [
          {
            tenantId: "tenant-a",
            fieldId: "field-a",
            value: "true",
            field: {
              tenantId: "tenant-a",
              label: "Ativo",
              variableKey: "ativo",
              type: "CHECKBOX",
              mask: null,
            },
          },
        ],
      },
    };

    expect(
      controller["serialize"](value as never, current(["contacts.additional_fields.read"])),
    ).toMatchObject({
      connection: { id: "connection-a", timezone: "America/Manaus" },
      contact: {
        customFieldValues: [
          {
            fieldId: "field-a",
            variableKey: "ativo",
            type: "checkbox",
            mask: null,
            value: "true",
          },
        ],
      },
    });
  });

  it("does not return additional-field keys without the specific permission", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const base = conversation("tenant-a");
    const value = {
      ...base,
      contact: {
        ...base.contact,
        customFieldValues: [
          {
            tenantId: "tenant-a",
            fieldId: "field-a",
            value: "segredo",
            field: {
              tenantId: "tenant-a",
              label: "Código",
              variableKey: "codigo",
              type: "TEXT",
              mask: null,
            },
          },
        ],
      },
    };

    for (const permissions of [["conversations.read"], ["contacts.read", "conversations.read"]]) {
      const serialized = controller["serialize"](value as never, current(permissions));
      expect(serialized.contact).not.toHaveProperty("customFields");
      expect(serialized.contact).not.toHaveProperty("customFieldValues");
      expect(JSON.stringify(serialized)).not.toContain("variableKey");
      expect(JSON.stringify(serialized)).not.toContain("segredo");
    }
  });

  it("projects customer template fields only with permission and same-tenant active links", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const base = conversation("tenant-a");
    const customer = {
      id: "customer-a",
      tenantId: "tenant-a",
      name: "Cliente",
      archivedAt: null,
      customFieldValues: [
        {
          tenantId: "tenant-a",
          customerId: "customer-a",
          fieldId: "field-customer",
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
        {
          tenantId: "other",
          customerId: "customer-a",
          fieldId: "foreign",
          fieldTable: "CUSTOMERS",
          value: "foreign-secret",
          field: {
            tenantId: "other",
            table: "CUSTOMERS",
            archivedAt: null,
            label: "Código",
            variableKey: "codigo",
            type: "TEXT",
            mask: null,
          },
        },
      ],
    };
    const value = { ...base, contact: { ...base.contact, customer } };
    expect(
      controller["serialize"](value as never, current(["contacts.additional_fields.read"])),
    ).toMatchObject({
      contact: {
        customer: {
          customFieldValues: [
            { fieldId: "field-customer", variableKey: "plano", value: "Corporativo" },
          ],
        },
      },
    });
    const denied = controller["serialize"](value as never, current(["contacts.read"]));
    expect(denied.contact?.customer).not.toHaveProperty("customFields");
    expect(JSON.stringify(denied)).not.toContain("Corporativo");
    for (const invalid of [
      { ...customer, tenantId: "other" },
      { ...customer, archivedAt: new Date() },
    ]) {
      const result = controller["serialize"](
        { ...value, contact: { ...value.contact, customer: invalid } } as never,
        current(["contacts.additional_fields.read"]),
      );
      expect(result.contact?.customer).toBeNull();
    }
  });

  it("applies the same authorization to list and detail endpoints", async () => {
    const base = conversation("tenant-a");
    const value = {
      ...base,
      contact: {
        ...base.contact,
        customFieldValues: [
          {
            tenantId: "tenant-a",
            fieldId: "field-a",
            value: "segredo",
            field: {
              tenantId: "tenant-a",
              label: "Código",
              variableKey: "codigo",
              type: "TEXT",
              mask: null,
            },
          },
        ],
      },
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      conversation: {
        findMany: vi.fn().mockResolvedValue([value]),
        findFirst: vi.fn().mockResolvedValue(value),
        count: vi.fn().mockResolvedValue(1),
      },
      $queryRaw: vi.fn(async (query) => {
        const sql = query.strings.join(" ");
        if (sql.includes("trixus_chat_workspace.pins")) return [];
        if (sql.includes('"executionStatus"')) return [{ conversationId: "conversation-a" }];
        throw new Error("Unexpected conversation query");
      }),
      $transaction: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const profilePictures = { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      profilePictures as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    const listed = await controller.list({} as never, current(["conversations.read"]));
    expect(prisma.conversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { lastMessageAt: { sort: "desc", nulls: "last" } },
          { updatedAt: "desc" },
          { id: "desc" },
        ],
      }),
    );
    expect(profilePictures.enqueuePlaceholderNames).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      contacts: [{ ...value.contact, remoteJid: value.externalChatId }],
    });
    expect(profilePictures.enqueuePlaceholderNames.mock.calls[0]).toEqual(
      profilePictures.enqueueMissing.mock.calls[0],
    );
    expect(listed.items[0].hasPendingScheduledMessage).toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    const scheduledQuery = prisma.$queryRaw.mock.calls
      .map(([query]) => query)
      .find((query) => query.strings.join(" ").includes('"executionStatus"')) as {
      strings?: string[];
    };
    expect(scheduledQuery.strings?.join(" ")).toContain(
      `"executionStatus" IN ('PENDING', 'CLAIMED', 'QUEUED')`,
    );
    expect(scheduledQuery.strings?.join(" ")).toContain('"completedAt" IS NULL');
    expect(listed.items[0].contact).not.toHaveProperty("customFields");
    expect(listed.items[0].contact).not.toHaveProperty("customFieldValues");
    expect(JSON.stringify(listed)).not.toContain("variableKey");

    const detailed = await controller.detail(
      "conversation-a",
      current(["contacts.additional_fields.read"]),
    );
    expect(profilePictures.enqueuePlaceholderNames).toHaveBeenCalledTimes(2);
    expect(detailed.contact?.customFieldValues).toEqual([
      expect.objectContaining({ variableKey: "codigo", value: "segredo" }),
    ]);

    const adminDetail = await controller.detail("conversation-a", {
      tenantId: "tenant-a",
      roleKey: "tenant_admin",
      permissions: ["conversations.read"],
    } as never);
    expect(adminDetail.contact?.customFieldValues).toEqual([
      expect.objectContaining({ variableKey: "codigo", value: "segredo" }),
    ]);
  });

  it("derives the pending-schedule flag only from the current tenant and visible conversations", async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValue([{ conversationId: "conversation-a" }, { conversationId: null }]);
    const controller = new ConversationsController(
      { $queryRaw: queryRaw } as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    const result = await controller["pendingScheduledConversationIds"](
      ["conversation-a", "conversation-b"],
      "tenant-a",
    );

    expect([...result]).toEqual(["conversation-a"]);
    const query = queryRaw.mock.calls[0][0] as { strings: string[]; values: unknown[] };
    expect(query.strings.join(" ")).toContain(
      `"executionStatus" IN ('PENDING', 'CLAIMED', 'QUEUED')`,
    );
    expect(query.strings.join(" ")).toContain('"completedAt" IS NULL');
    expect(query.values).toEqual(["tenant-a", "conversation-a", "conversation-b"]);
  });

  it("does not query schedules when the visible page is empty", async () => {
    const queryRaw = vi.fn();
    const controller = new ConversationsController(
      { $queryRaw: queryRaw } as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(controller["pendingScheduledConversationIds"]([], "tenant-a")).resolves.toEqual(
      new Set(),
    );
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe("ConversationsController transfer options", () => {
  it("returns only active attendants and departments allowed for the conversation instance", async () => {
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      tenantMembership: {
        findMany: vi.fn().mockResolvedValue([
          { id: "admin", role: { key: "tenant_admin", metadata: {} } },
          {
            id: "allowed",
            role: { key: "agent", metadata: { connectionIds: ["connection-a"] } },
          },
          {
            id: "blocked",
            role: { key: "agent", metadata: { connectionIds: ["connection-b"] } },
          },
        ]),
      },
      department: {
        findMany: vi.fn().mockResolvedValue([{ id: "department-a" }]),
      },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    vi.spyOn(
      controller as unknown as {
        findVisibleConversation: ConversationsController["findVisibleConversation"];
      },
      "findVisibleConversation",
    ).mockResolvedValue({
      connectionId: "connection-a",
    } as never);

    await expect(
      controller.transferOptions("conversation-a", {
        tenantId: "tenant-a",
        roleKey: "tenant_admin",
        permissions: ["conversations.assign"],
      } as never),
    ).resolves.toEqual({
      membershipIds: ["admin", "allowed"],
      departmentIds: ["department-a"],
    });
    expect(prisma.department.findMany).toHaveBeenCalledWith({
      select: { id: true },
      where: { tenantId: "tenant-a", active: true, AND: [{}] },
    });
  });
});

describe("ConversationsController connection selection", () => {
  it("rejects an explicitly selected connection that is not linked to the contact", async () => {
    const selectedConnection = {
      id: "connection-selected",
      providerType: MessagingProviderType.EVOLUTION,
      externalReference: "instance-selected",
      status: MessagingConnectionStatus.CONNECTED,
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      messagingConnection: {
        findFirst: vi.fn().mockResolvedValue(selectedConnection),
      },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(
      controller["resolveConversationConnection"](
        "connection-selected",
        {
          userId: "user-a",
          tenantId: "tenant-a",
          membershipId: "membership-a",
          roleId: "role-a",
          roleKey: "agent",
          platformRole: "USER",
          connectionIds: ["connection-selected"],
        },
        { instance: "instance-older", instanceIds: ["connection-older"] },
      ),
    ).rejects.toThrow("não está vinculada ao contato");

    expect(prisma.messagingConnection.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [{ id: "connection-selected" }, { id: { in: ["connection-selected"] } }],
        tenantId: "tenant-a",
        archivedAt: null,
      },
    });
  });

  it("allows the tenant administrator to select another tenant connection for the contact", async () => {
    const selectedConnection = {
      id: "connection-selected",
      providerType: MessagingProviderType.EVOLUTION,
      externalReference: "instance-selected",
      status: MessagingConnectionStatus.CONNECTED,
      serviceEnabled: true,
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      messagingConnection: {
        findFirst: vi.fn().mockResolvedValue(selectedConnection),
      },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(
      controller["resolveConversationConnection"](
        "connection-selected",
        {
          userId: "user-a",
          tenantId: "tenant-a",
          membershipId: "membership-a",
          roleId: "role-a",
          roleKey: "tenant_admin",
          platformRole: "USER",
          connectionIds: null,
        },
        { instance: "instance-older", instanceIds: ["connection-older"] },
      ),
    ).resolves.toEqual(selectedConnection);
  });

  it("rejects assigning a conversation to an attendant outside its Chat scope", async () => {
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      tenantMembership: {
        findFirst: vi.fn().mockResolvedValue({
          role: {
            key: "agent",
            metadata: {
              connectionIds: ["connection-other"],
              departmentIds: ["department-other"],
            },
          },
          departments: [],
        }),
      },
    };
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(
      controller["assertAssignableMembership"](
        prisma as never,
        "membership-a",
        "tenant-a",
        "connection-selected",
        "department-selected",
      ),
    ).rejects.toThrow("O perfil do atendente não permite esta instância no Chat.");
  });

  it("validates the explicit personal favorite against the selected instance", async () => {
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-favorite" }) },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const current = {
      membershipId: "membership-a",
      tenantId: "tenant-a",
      roleKey: "agent",
      connectionIds: ["connection-a"],
      chatDepartmentIds: ["department-favorite"],
      chatScopes: [
        {
          connectionId: "connection-a",
          departmentIds: ["department-favorite"],
          favoriteDepartmentId: "department-favorite",
        },
      ],
    };

    await expect(
      controller["resolveDepartmentId"](undefined, current as never, "connection-a"),
    ).rejects.toThrow("Selecione um departamento para iniciar o atendimento.");
    await expect(
      controller["resolveDepartmentId"]("department-favorite", current as never, "connection-a"),
    ).resolves.toBe("department-favorite");
    await expect(
      controller["resolveDepartmentId"]("department-favorite", current as never, "connection-b"),
    ).rejects.toThrow("Departamento não liberado para esta instância.");
  });

  it("requires the administrator to select a department explicitly", async () => {
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-favorite" }) },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const current = {
      tenantId: "tenant-a",
      roleKey: "tenant_admin",
      connectionIds: null,
      chatDepartmentIds: null,
      chatScopes: [
        {
          connectionId: "connection-a",
          departmentIds: ["department-favorite"],
          favoriteDepartmentId: "department-favorite",
        },
      ],
    };

    await expect(
      controller["resolveDepartmentId"](undefined, current as never, "connection-a"),
    ).rejects.toThrow("Selecione um departamento para iniciar o atendimento.");
    expect(prisma.department.findFirst).not.toHaveBeenCalled();
    await expect(
      controller["resolveAssignedDepartmentId"](undefined, null, "connection-a", current as never),
    ).rejects.toThrow("Selecione um departamento para iniciar o atendimento.");
  });

  it("accepts the explicit authorized personal favorite when starting a passive conversation", async () => {
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-favorite" }) },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const current = {
      membershipId: "membership-a",
      tenantId: "tenant-a",
      roleKey: "agent",
      connectionIds: ["connection-a"],
      chatDepartmentIds: ["department-favorite"],
      chatScopes: [
        {
          connectionId: "connection-a",
          departmentIds: ["department-favorite"],
          favoriteDepartmentId: "department-favorite",
        },
      ],
    };

    await expect(
      controller["resolveAssignedDepartmentId"](
        "department-favorite",
        null,
        "connection-a",
        current as never,
      ),
    ).resolves.toBe("department-favorite");
  });

  it("prefers the explicitly selected personal favorite over the passive conversation's previous department", async () => {
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      department: {
        findFirst: vi.fn().mockResolvedValue({ id: "department-favorite" }),
      },
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const current = {
      membershipId: "membership-a",
      tenantId: "tenant-a",
      roleKey: "agent",
      connectionIds: ["connection-a"],
      chatDepartmentIds: ["department-favorite"],
      chatScopes: [
        {
          connectionId: "connection-a",
          departmentIds: ["department-favorite"],
          favoriteDepartmentId: "department-favorite",
        },
      ],
    };

    await expect(
      controller["resolveAssignedDepartmentId"](
        "department-favorite",
        "department-stale",
        "connection-a",
        current as never,
      ),
    ).resolves.toBe("department-favorite");
  });
});

describe("ConversationsController active conversation creation", () => {
  const current = {
    userId: "user-a",
    tenantId: "tenant-a",
    membershipId: "membership-a",
    roleId: "role-a",
    roleKey: "tenant_admin",
    platformRole: "USER",
    permissions: ["messages.send"],
    connectionIds: null,
    chatDepartmentIds: null,
    chatScopes: null,
  };

  const contact = {
    id: "contact-a",
    tenantId: "tenant-a",
    name: "Ana",
    phone: "5511999990000",
    normalizedPhone: "5511999990000",
    avatarUrl: null,
    customerId: null,
    email: null,
    departmentName: null,
    contactDepartmentId: null,
    companyRole: null,
    instance: null,
    instanceIds: [],
    archivedAt: null,
    customer: null,
    contactDepartment: null,
    tags: [],
    customFieldValues: [],
  };
  const connection = {
    id: "connection-a",
    tenantId: "tenant-a",
    name: "Principal",
    providerType: MessagingProviderType.EVOLUTION,
    externalReference: "principal",
    status: MessagingConnectionStatus.CONNECTED,
    serviceEnabled: true,
    timezone: "America/Sao_Paulo",
    color: null,
    logoUrl: null,
  };

  it("rejects a new conversation for an inactive contact without creating history", async () => {
    const tx = {
      aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
      aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: "contact-a" }]),
      contact: {
        findFirst: vi.fn().mockResolvedValue({ ...contact, active: false }),
        update: vi.fn(),
      },
      conversation: { findFirst: vi.fn(), create: vi.fn() },
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $transaction: vi.fn((callback) => callback(tx)),
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(
      controller.create({ contactId: "contact-a", assignToSelf: true }, current as never),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: "CONTACT_INACTIVE" }),
    });
    expect(tx.conversation.findFirst).not.toHaveBeenCalled();
    expect(tx.conversation.create).not.toHaveBeenCalled();
  });

  it("locks the tenant contact and revalidates a changed profile before inserting", async () => {
    const tx = {
      aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
      aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: "contact-a" }]),
      contact: { findFirst: vi.fn().mockResolvedValue(contact), update: vi.fn() },
      messagingConnection: { findFirst: vi.fn().mockResolvedValue(connection) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-a" }) },
      conversation: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
      },
      tenantMembership: {
        findFirst: vi.fn().mockResolvedValue({
          role: { key: "agent", metadata: { chatScopes: [] } },
          departments: [],
        }),
      },
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $transaction: vi.fn((callback) => callback(tx)),
    };
    const controller = new ConversationsController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );

    await expect(
      controller.create(
        {
          contactId: "contact-a",
          connectionId: "connection-a",
          departmentId: "department-a",
          assignToSelf: true,
        },
        {
          ...current,
          roleKey: "agent",
          connectionIds: ["connection-a"],
          chatDepartmentIds: ["department-a"],
          chatScopes: [
            {
              connectionId: "connection-a",
              departmentIds: ["department-a"],
              favoriteDepartmentId: null,
            },
          ],
        } as never,
      ),
    ).rejects.toThrow("O perfil do atendente não permite esta instância no Chat.");
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.$queryRaw.mock.calls[0][0].text).toContain("FROM tenants");
    expect(tx.conversation.create).not.toHaveBeenCalled();
  });

  it("serializes repeated concurrent requests and creates a single active conversation", async () => {
    const now = new Date("2026-10-05T12:00:00.000Z");
    let stored: unknown = null;
    const tx = {
      aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
      aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: "contact-a" }]),
      contact: { findFirst: vi.fn().mockResolvedValue(contact), update: vi.fn() },
      messagingConnection: { findFirst: vi.fn().mockResolvedValue(connection) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-a" }) },
      tenantMembership: {
        findFirst: vi.fn().mockResolvedValue({ role: { key: "tenant_admin" }, departments: [] }),
      },
      conversationProtocolCounter: {
        upsert: vi.fn().mockResolvedValue({ lastNumber: 1 }),
      },
      conversation: {
        findFirst: vi.fn(async () => stored),
        create: vi.fn(async () => {
          stored = {
            id: "conversation-a",
            tenantId: "tenant-a",
            contactId: "contact-a",
            connectionId: "connection-a",
            departmentId: "department-a",
            assignedMembershipId: "membership-a",
            status: ConversationStatus.EM_ANDAMENTO,
            protocol: "000001",
            isGroup: false,
            createdAt: now,
            updatedAt: now,
            lastMessageAt: null,
            unreadCount: 0,
            lastMessagePreview: null,
            inboxArchivedAt: null,
            lead: null,
            contact,
            connection,
            department: { id: "department-a", name: "Suporte", color: "#000", description: null },
            assignedMembership: {
              id: "membership-a",
              presentationName: null,
              user: { id: "user-a", name: "Ana", email: "ana@trixus.test", avatarUrl: null },
            },
          };
          return stored;
        }),
        findUniqueOrThrow: vi.fn(async () => stored),
      },
    };
    let queue = Promise.resolve();
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $transaction: vi.fn((callback) => {
        const result = queue.then(() => callback(tx));
        queue = result.then(
          () => undefined,
          () => undefined,
        );
        return result;
      }),
    };
    const messages = { createSystemMessage: vi.fn().mockResolvedValue(undefined) };
    const realtime = { publishConversationCreated: vi.fn(), publishConversationUpdated: vi.fn() };
    const controller = new ConversationsController(
      prisma as never,
      messages as never,
      realtime as never,
      { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() } as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    const dto = {
      contactId: "contact-a",
      connectionId: "connection-a",
      departmentId: "department-a",
      assignToSelf: true,
    };

    const results = await Promise.all([
      controller.create(dto, current as never),
      controller.create(dto, current as never),
    ]);

    expect(results.map((item) => item.id)).toEqual(["conversation-a", "conversation-a"]);
    expect(tx.conversation.create).toHaveBeenCalledOnce();
    expect(tx.conversation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastMessageAt: expect.any(Date) }),
      }),
    );
    expect(messages.createSystemMessage).toHaveBeenCalledOnce();
    expect(realtime.publishConversationCreated).toHaveBeenCalledOnce();
  });

  it("reuses an open conversation on the selected instance without moving or reassigning it", async () => {
    const existing = {
      id: "conversation-existing",
      tenantId: "tenant-a",
      contactId: "contact-a",
      connectionId: "connection-a",
      departmentId: "department-existing",
      assignedMembershipId: "membership-other",
      status: ConversationStatus.AGUARDANDO,
    };
    const personalContact = {
      ...contact,
      instance: "connection-personal",
      instanceIds: ["connection-personal", "connection-a"],
    };
    const tx = {
      aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
      aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: "contact-a" }]),
      contact: { findFirst: vi.fn().mockResolvedValue(personalContact), update: vi.fn() },
      messagingConnection: { findFirst: vi.fn().mockResolvedValue(connection) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-requested" }) },
      conversation: {
        findFirst: vi.fn().mockResolvedValue(existing),
        create: vi.fn(),
        update: vi.fn(),
      },
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $transaction: vi.fn((callback) => callback(tx)),
    };
    const messages = { createSystemMessage: vi.fn() };
    const realtime = { publishConversationCreated: vi.fn(), publishConversationUpdated: vi.fn() };
    const controller = new ConversationsController(
      prisma as never,
      messages as never,
      realtime as never,
      { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() } as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    vi.spyOn(
      controller as unknown as { serialize: (value: unknown) => unknown },
      "serialize",
    ).mockImplementation((value) => value);

    const result = await controller.create(
      {
        contactId: "contact-a",
        connectionId: "connection-a",
        departmentId: "department-requested",
        assignToSelf: true,
        reuseExistingOpen: true,
      },
      current as never,
    );

    expect(result).toBe(existing);
    expect(tx.contact.update).not.toHaveBeenCalled();
    expect(tx.conversation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant-a",
          contactId: "contact-a",
          connectionId: "connection-a",
        }),
      }),
    );
    expect(tx.conversation.findFirst.mock.calls[0]?.[0]?.where).not.toHaveProperty("departmentId");
    expect(tx.conversation.update).not.toHaveBeenCalled();
    expect(tx.conversation.create).not.toHaveBeenCalled();
    expect(messages.createSystemMessage).not.toHaveBeenCalled();
    expect(realtime.publishConversationCreated).not.toHaveBeenCalled();
    expect(realtime.publishConversationUpdated).not.toHaveBeenCalled();
  });

  it("creates a new conversation when a stale closed row is returned by the reuse lookup", async () => {
    const now = new Date("2026-10-08T12:00:00.000Z");
    const closed = {
      id: "conversation-closed",
      tenantId: "tenant-a",
      contactId: "contact-a",
      connectionId: "connection-a",
      departmentId: "department-a",
      assignedMembershipId: "membership-a",
      status: ConversationStatus.FECHADA,
      closedAt: now,
    };
    const created = {
      ...closed,
      id: "conversation-new",
      status: ConversationStatus.EM_ANDAMENTO,
      closedAt: null,
      protocol: "000002",
    };
    const tx = {
      aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
      aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: "contact-a" }]),
      contact: {
        findFirst: vi.fn().mockResolvedValue({
          ...contact,
          instance: "connection-a",
          instanceIds: ["connection-a"],
        }),
        update: vi.fn(),
      },
      messagingConnection: { findFirst: vi.fn().mockResolvedValue(connection) },
      department: { findFirst: vi.fn().mockResolvedValue({ id: "department-a" }) },
      tenantMembership: {
        findFirst: vi.fn().mockResolvedValue({ role: { key: "tenant_admin" }, departments: [] }),
      },
      conversationProtocolCounter: {
        upsert: vi.fn().mockResolvedValue({ lastNumber: 2 }),
      },
      conversation: {
        findFirst: vi.fn().mockResolvedValue(closed),
        create: vi.fn().mockResolvedValue(created),
        findUniqueOrThrow: vi.fn().mockResolvedValue(created),
        update: vi.fn(),
      },
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      $transaction: vi.fn((callback) => callback(tx)),
    };
    const messages = { createSystemMessage: vi.fn().mockResolvedValue(undefined) };
    const realtime = { publishConversationCreated: vi.fn(), publishConversationUpdated: vi.fn() };
    const controller = new ConversationsController(
      prisma as never,
      messages as never,
      realtime as never,
      { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() } as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    vi.spyOn(
      controller as unknown as { serialize: (value: unknown) => unknown },
      "serialize",
    ).mockImplementation((value) => value);

    const result = await controller.create(
      {
        contactId: "contact-a",
        connectionId: "connection-a",
        departmentId: "department-a",
        assignToSelf: true,
        reuseExistingOpen: true,
      },
      current as never,
    );

    expect(result).toBe(created);
    expect(tx.contact.update).not.toHaveBeenCalled();
    expect(tx.conversation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          closedAt: null,
          status: {
            in: [
              ConversationStatus.ABERTA,
              ConversationStatus.EM_ANDAMENTO,
              ConversationStatus.AGUARDANDO,
            ],
          },
        }),
      }),
    );
    expect(tx.conversation.create).toHaveBeenCalledOnce();
    expect(realtime.publishConversationCreated).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      conversationId: "conversation-new",
    });
  });
});

describe("ConversationsController department transfer scope", () => {
  const current = {
    userId: "user-a",
    tenantId: "tenant-a",
    membershipId: "membership-actor",
    roleId: "role-actor",
    roleKey: "agent",
    platformRole: "USER",
    connectionIds: ["connection-a"],
    chatDepartmentIds: ["department-target"],
    permissions: ["conversations.assign"],
  };
  const conversation: {
    id: string;
    tenantId: string;
    connectionId: string;
    departmentId: string;
    assignedMembershipId: string;
    status: ConversationStatus;
  } = {
    id: "conversation-a",
    tenantId: "tenant-a",
    connectionId: "connection-a",
    departmentId: "department-origin",
    assignedMembershipId: "membership-assignee",
    status: ConversationStatus.EM_ANDAMENTO,
  };

  function setup(input?: {
    department?: { id: string } | null;
    assigneeRole?: { key: string; metadata?: unknown };
  }) {
    const updated = {
      ...conversation,
      departmentId: "department-target",
      updatedAt: new Date("2026-10-02T12:00:00.000Z"),
    };
    const tx = {
      aiConversationControl: { findUnique: vi.fn().mockResolvedValue(null) },
      aiAgent: { findMany: vi.fn().mockResolvedValue([]) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: "conversation-a" }]),
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      tenantMembership: {
        findFirst: vi.fn().mockResolvedValue({
          role: input?.assigneeRole ?? {
            key: "agent",
            metadata: {
              connectionIds: ["connection-a"],
              departmentIds: ["department-target"],
            },
          },
          departments: [],
        }),
      },
      conversation: {
        update: vi.fn().mockResolvedValue(updated),
        findUniqueOrThrow: vi.fn().mockResolvedValue(updated),
      },
      department: {
        findUnique: vi.fn().mockResolvedValue({ name: "Suporte" }),
      },
    };
    const prisma = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ compositionSnapshot: null }) },
      department: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            input && "department" in input ? input.department : { id: "department-target" },
          ),
      },
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const messages = { createSystemMessage: vi.fn().mockResolvedValue(undefined) };
    const realtime = {
      publishAssignmentUpdated: vi.fn(),
      publishConversationUpdated: vi.fn(),
    };
    const controller = new ConversationsController(
      prisma as never,
      messages as never,
      realtime as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
        "ConversationsController.argument5",
      ),
      unexpectedDependency<ConstructorParameters<typeof ConversationsController>[5]>(
        "ConversationsController.entitlements",
      ),
    );
    vi.spyOn(
      controller as unknown as {
        findVisibleConversation: (id: string, actor: unknown) => Promise<unknown>;
      },
      "findVisibleConversation",
    ).mockResolvedValue(conversation);
    vi.spyOn(
      controller as unknown as { serialize: (value: unknown) => unknown },
      "serialize",
    ).mockImplementation((value) => value);
    return { controller, prisma, tx, messages, realtime, updated };
  }

  it("rejects a department outside the actor Chat scope without mutations or events", async () => {
    const context = setup({ department: null });
    const actorOutsideDepartment = {
      ...current,
      chatDepartmentIds: ["department-other"],
    };

    await expect(
      context.controller.transferDepartment(
        conversation.id,
        { departmentId: "department-target" },
        actorOutsideDepartment as never,
      ),
    ).rejects.toThrow("Departamento não liberado para esta instância.");

    expect(context.prisma.department.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        active: true,
        AND: [{ id: "department-target" }, { id: { in: ["department-other"] } }],
        id: { in: ["department-other"] },
      },
    });
    expect(context.prisma.$transaction).not.toHaveBeenCalled();
    expect(context.tx.conversation.update).not.toHaveBeenCalled();
    expect(context.messages.createSystemMessage).not.toHaveBeenCalled();
    expect(context.realtime.publishAssignmentUpdated).not.toHaveBeenCalled();
    expect(context.realtime.publishConversationUpdated).not.toHaveBeenCalled();
  });

  it("rejects a compatible actor when the assigned attendant cannot access the target department", async () => {
    const context = setup({
      assigneeRole: {
        key: "agent",
        metadata: {
          connectionIds: ["connection-a"],
          departmentIds: ["department-other"],
        },
      },
    });

    await expect(
      context.controller.transferDepartment(
        conversation.id,
        { departmentId: "department-target" },
        current as never,
      ),
    ).rejects.toThrow("O perfil do atendente não permite este departamento no Chat.");

    expect(context.tx.conversation.update).not.toHaveBeenCalled();
    expect(context.messages.createSystemMessage).not.toHaveBeenCalled();
    expect(context.realtime.publishAssignmentUpdated).not.toHaveBeenCalled();
    expect(context.realtime.publishConversationUpdated).not.toHaveBeenCalled();
  });

  it("rechecks assignment after acquiring the conversation lock and never rewrites stale assignment/status", async () => {
    const context = setup();
    const lookup = vi.mocked(
      (
        context.controller as unknown as {
          findVisibleConversation: (id: string, actor: unknown) => Promise<typeof conversation>;
        }
      ).findVisibleConversation,
    );
    lookup
      .mockReset()
      .mockResolvedValueOnce(conversation)
      .mockResolvedValueOnce({
        ...conversation,
        assignedMembershipId: "new-assignee",
        status: ConversationStatus.ABERTA,
      });
    await context.controller.transferDepartment(
      conversation.id,
      { departmentId: "department-target" },
      current as never,
    );
    expect(context.tx.$queryRaw).toHaveBeenCalledTimes(4);
    expect(context.tx.$queryRaw.mock.calls[0][0].text).toContain("FROM tenants");
    expect(context.tx.$queryRaw.mock.calls[1][0].text).toContain("FOR UPDATE");
    expect(context.tx.tenantMembership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "new-assignee" }) }),
    );
    expect(context.tx.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { departmentId: "department-target" } }),
    );
  });

  it("transfers when actor and assigned attendant can access the target department", async () => {
    const context = setup();

    await expect(
      context.controller.transferDepartment(
        conversation.id,
        { departmentId: "department-target" },
        current as never,
      ),
    ).resolves.toEqual(context.updated);

    expect(context.tx.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: conversation.id },
        data: expect.objectContaining({ departmentId: "department-target" }),
      }),
    );
    expect(context.messages.createSystemMessage).toHaveBeenCalledOnce();
    expect(context.realtime.publishAssignmentUpdated).toHaveBeenCalledOnce();
    expect(context.realtime.publishConversationUpdated).toHaveBeenCalledOnce();
  });
});
