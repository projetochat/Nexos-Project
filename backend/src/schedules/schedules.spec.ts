import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { afterEach, expect, it, vi } from "vitest";
import { ListSchedulesQueryDto, SaveScheduleDto } from "./schedules.dto";
import { SchedulesController } from "./schedules.module";
import { deletionSnapshot } from "../common/deletion-impact";
afterEach(() => vi.unstubAllEnvs());

const item = {
  id: "52a2dc2a-d80b-41bb-b97a-0d5365539bc3",
  identifier: "Teste",
  type: "task",
  title: "Teste",
  destination: "Sistema",
  scheduledAt: "2099-09-20T10:00:00.000Z",
  recurrence: "once",
  delivery: false,
  status: "pending",
  connectionId: "",
  departmentId: "",
  content: "Teste",
  recipientIds: [],
  recipients: [],
  recurrenceDays: [],
  recurrenceLimit: "",
  recurrenceUntil: "",
  assignedMembershipId: "",
  attachmentName: null,
};
const attachment = {
  fileName: "lembrete.txt",
  mimeType: "text/plain",
  size: 5,
  dataUrl: "data:text/plain;base64,VGVzdGU=",
};
it("rejects client-supplied tenant ownership", async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  await expect(
    pipe.transform(item, { type: "body", metatype: SaveScheduleDto }),
  ).resolves.toMatchObject(item);
  await expect(
    pipe.transform(
      { ...item, tenantId: "another-tenant" },
      { type: "body", metatype: SaveScheduleDto },
    ),
  ).rejects.toThrow();
  await expect(
    pipe.transform({ ...item, attachment }, { type: "body", metatype: SaveScheduleDto }),
  ).resolves.toMatchObject({ attachment });
  await expect(
    pipe.transform({ ...item, attachment: null }, { type: "body", metatype: SaveScheduleDto }),
  ).resolves.toMatchObject({ attachment: null });
  await expect(
    pipe.transform(
      {
        ...item,
        content: "",
        attachment: {
          ...attachment,
          fileName: "audio.ogg",
          mimeType: "audio/ogg;codecs=opus",
          dataUrl: "data:audio/ogg;codecs=opus;base64,T2dnUw==",
        },
      },
      { type: "body", metatype: SaveScheduleDto },
    ),
  ).resolves.toMatchObject({ content: "", attachment: { mimeType: "audio/ogg;codecs=opus" } });
  await expect(
    pipe.transform(
      { ...item, attachment: { ...attachment, dataUrl: "invalid" } },
      { type: "body", metatype: SaveScheduleDto },
    ),
  ).rejects.toThrow();
});
it("uses the authenticated tenant on reads, writes and deletions", async () => {
  const removable = {
    id: item.id,
    connectionId: null,
    executionStatus: null,
    version: 0,
    payload: item,
  };
  const prisma = {
    schedule: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(removable),
      create: vi.fn().mockImplementation(async ({ data }) => data),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const realtime = { publish: vi.fn() };
  const controller = new SchedulesController(prisma as never, realtime as never);
  const user = { tenantId: "tenant-a", roleKey: "tenant_admin" } as never;
  await controller.save(item as never, user);
  await controller.list(user);
  await controller.remove(
    item.id,
    {
      snapshotToken: deletionSnapshot({
        id: removable.id,
        version: removable.version,
        executionStatus: removable.executionStatus,
        updatedAt: undefined,
        dueAt: undefined,
        payload: removable.payload,
      }),
    },
    user,
  );
  expect(prisma.schedule.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ tenantId: "tenant-a" }),
    }),
  );
  expect(prisma.schedule.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { tenantId: "tenant-a" } }),
  );
  expect(prisma.schedule.deleteMany).toHaveBeenCalledWith({
    where: { tenantId: "tenant-a", id: item.id, version: 0, executionStatus: null },
  });
  expect(realtime.publish).toHaveBeenCalledWith({ tenantId: "tenant-a" }, "schedule.updated", {
    scheduleId: item.id,
  });
});
it("does not allow a restricted user to overwrite a schedule on another instance", async () => {
  const prisma = {
    schedule: {
      findUnique: vi.fn().mockResolvedValue({ connectionId: "hidden" }),
      create: vi.fn(),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);
  await expect(
    controller.save(
      item as never,
      {
        tenantId: "a",
        roleKey: "agent",
        connectionIds: [],
        chatDepartmentIds: [],
      } as never,
    ),
  ).rejects.toThrow("Agendamento não encontrado");
  expect(prisma.schedule.create).not.toHaveBeenCalled();
});

it("filters schedules by an authorized conversation on the server", async () => {
  const prisma = {
    conversation: {
      findFirst: vi.fn().mockResolvedValue({ id: "conversation-a", connectionId: "connection-a" }),
    },
    schedule: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const controller = new SchedulesController(prisma as never, {} as never);
  const user = {
    tenantId: "tenant-a",
    membershipId: "membership-a",
    roleKey: "agent",
    connectionIds: ["connection-a"],
    chatDepartmentIds: ["department-a"],
    permissions: [],
  } as never;

  await controller.list(user, { conversationId: "conversation-a" });

  expect(prisma.conversation.findFirst).toHaveBeenCalledWith({
    where: {
      AND: [
        { id: "conversation-a", tenantId: "tenant-a", archivedAt: null },
        {
          AND: [
            { connectionId: { in: ["connection-a"] } },
            { departmentId: { in: ["department-a"] } },
            {
              OR: [
                { assignedMembershipId: "membership-a" },
                { assignedMembershipId: null },
                {
                  status: { not: "FECHADA" },
                  routingState: {
                    is: { reason: "substitution", substituteMembershipId: "membership-a" },
                  },
                },
                {
                  status: { not: "FECHADA" },
                  routingState: {
                    is: {
                      reason: "substitution",
                      preferredMembershipId: "membership-a",
                      coverageEndsAt: { lt: expect.any(Date) },
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    select: { id: true, connectionId: true },
  });
  expect(prisma.schedule.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        AND: [
          {
            tenantId: "tenant-a",
            OR: [{ connectionId: null }, { connectionId: { in: ["connection-a"] } }],
          },
          { payload: { path: ["conversationId"], equals: "conversation-a" } },
        ],
      },
    }),
  );
});

it("lists schedules by scheduled time and then creation time in ascending order", async () => {
  const makeRow = (id: string, scheduledAt: string, createdAt: string) => ({
    id,
    payload: { ...item, id, scheduledAt },
    createdAt: new Date(createdAt),
  });
  const prisma = {
    schedule: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          makeRow("later", "2099-09-21T10:00:00.000Z", "2099-01-01T00:00:00.000Z"),
          makeRow("tie-newer", "2099-09-20T10:00:00.000Z", "2099-01-02T00:00:00.000Z"),
          makeRow("tie-older", "2099-09-20T10:00:00.000Z", "2099-01-01T00:00:00.000Z"),
        ]),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);

  const result = await controller.list({ tenantId: "tenant-a", roleKey: "tenant_admin" } as never);

  expect(result.map((schedule) => schedule.id)).toEqual(["tie-older", "tie-newer", "later"]);
  expect(prisma.schedule.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
  );
});

it("derives the schedule connection from the authorized conversation", async () => {
  const message = {
    ...item,
    type: "message",
    conversationId: "conversation-a",
    connectionId: "",
  };
  const prisma = {
    conversation: {
      findFirst: vi.fn().mockResolvedValue({ id: "conversation-a", connectionId: "connection-a" }),
    },
    schedule: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }) => data),
    },
    contact: { count: vi.fn().mockResolvedValue(0) },
  };
  const controller = new SchedulesController(prisma as never, { publish: vi.fn() } as never);

  const saved = await controller.save(
    message as never,
    {
      tenantId: "tenant-a",
      membershipId: "membership-a",
      roleKey: "agent",
      connectionIds: ["connection-a"],
      chatDepartmentIds: ["department-a"],
    } as never,
  );

  expect(prisma.schedule.create).toHaveBeenCalledWith(
    expect.objectContaining({ data: expect.objectContaining({ connectionId: "connection-a" }) }),
  );
  expect(saved).toMatchObject({ conversationId: "conversation-a", connectionId: "connection-a" });
  expect(prisma.schedule.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        executionStatus: "PENDING",
        dueAt: new Date("2099-09-20T10:00:00.000Z"),
        createdByMembershipId: "membership-a",
      }),
    }),
  );
});

it("derives executable state on the server and rejects unsafe edits or invalid delivery data", async () => {
  const conversation = {
    findFirst: vi.fn().mockResolvedValue({ id: "conversation-a", connectionId: "connection-a" }),
  };
  const baseMessage = {
    ...item,
    type: "message",
    conversationId: "conversation-a",
    connectionId: "",
  };
  const user = {
    tenantId: "tenant-a",
    membershipId: "membership-a",
    roleKey: "tenant_admin",
  } as never;

  const past = new SchedulesController(
    { conversation, schedule: { findUnique: vi.fn().mockResolvedValue(null) } } as never,
    {} as never,
  );
  await expect(
    past.save({ ...baseMessage, scheduledAt: "2020-01-01T00:00:00.000Z" } as never, user),
  ).rejects.toThrow("data e horário futuros");

  const oversized = new SchedulesController(
    { conversation, schedule: { findUnique: vi.fn().mockResolvedValue(null) } } as never,
    {} as never,
  );
  await expect(
    oversized.save({ ...baseMessage, content: "x".repeat(4001) } as never, user),
  ).rejects.toThrow("no máximo 4000");

  const queued = new SchedulesController(
    {
      schedule: {
        findUnique: vi.fn().mockResolvedValue({
          connectionId: "connection-a",
          executionStatus: "QUEUED",
        }),
      },
    } as never,
    {} as never,
  );
  await expect(queued.save(baseMessage as never, user)).rejects.toThrow("já iniciou a execução");
});

it("keeps recurring and recipient fan-out records outside the executable state", async () => {
  const prisma = {
    conversation: {
      findFirst: vi.fn().mockResolvedValue({ id: "conversation-a", connectionId: "connection-a" }),
    },
    schedule: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }) => data),
    },
    contact: { count: vi.fn().mockResolvedValue(1) },
  };
  const controller = new SchedulesController(prisma as never, { publish: vi.fn() } as never);
  const user = {
    tenantId: "tenant-a",
    membershipId: "membership-a",
    roleKey: "tenant_admin",
  } as never;

  await controller.save(
    {
      ...item,
      type: "message",
      conversationId: "conversation-a",
      recurrence: "weekly",
    } as never,
    user,
  );
  await controller.save(
    {
      ...item,
      id: "2f5e210f-bcb0-4df9-bb11-3ffcff514bf8",
      type: "message",
      recipientIds: ["30bd5cbc-b1fc-4fbf-8527-22fe6971ac03"],
      recipients: [{ id: "30bd5cbc-b1fc-4fbf-8527-22fe6971ac03", name: "Contato" }],
    } as never,
    user,
  );

  for (const call of prisma.schedule.create.mock.calls) {
    expect(call[0].data).toMatchObject({ executionStatus: null, dueAt: null, messageId: null });
  }
});

it("persists and returns an attachment while synchronizing the legacy name", async () => {
  const scheduled = { ...item, attachmentName: "nome-divergente.txt", attachment };
  let stored: { id: string; payload: object } | undefined;
  const prisma = {
    schedule: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }) => {
        stored = { id: data.id, payload: data.payload };
        return data;
      }),
      findMany: vi.fn().mockImplementation(async () => (stored ? [stored] : [])),
    },
  };
  const controller = new SchedulesController(prisma as never, { publish: vi.fn() } as never);

  const saved = await controller.save(
    scheduled as never,
    { tenantId: "tenant-a", roleKey: "tenant_admin" } as never,
  );

  expect(prisma.schedule.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        payload: expect.objectContaining({
          attachment,
          attachmentName: attachment.fileName,
        }),
      }),
    }),
  );
  expect(saved).toMatchObject({ attachment, attachmentName: attachment.fileName });
  await expect(
    controller.list({ tenantId: "tenant-a", roleKey: "tenant_admin" } as never),
  ).resolves.toEqual([
    expect.objectContaining({ attachment, attachmentName: attachment.fileName }),
  ]);
});

it("rejects inconsistent attachments and media excluded by an explicit document policy", async () => {
  // The approved default now permits all document types; this case exercises
  // an explicit restriction rather than assuming that executables are forbidden.
  vi.stubEnv("TRIXUS_MESSAGE_ALLOWED_DOCUMENT_MIME_TYPES", "application/pdf,text/plain");
  const prisma = {
    schedule: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);
  const user = { tenantId: "tenant-a", roleKey: "tenant_admin" } as never;

  await expect(
    controller.save(
      { ...item, attachment: { ...attachment, size: attachment.size + 1 } } as never,
      user,
    ),
  ).rejects.toThrow("Os dados do anexo agendado são inválidos.");
  await expect(
    controller.save(
      {
        ...item,
        attachment: {
          fileName: "conteudo.exe",
          mimeType: "application/x-msdownload",
          size: 1,
          dataUrl: "data:application/x-msdownload;base64,AA==",
        },
      } as never,
      user,
    ),
  ).rejects.toThrow("Tipo de mídia não permitido.");
  expect(prisma.schedule.create).not.toHaveBeenCalled();
});

it("rejects listing and saving schedules for a conversation outside the connection scope", async () => {
  const prisma = {
    conversation: { findFirst: vi.fn().mockResolvedValue(null) },
    schedule: {
      findMany: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);
  const user = {
    tenantId: "tenant-a",
    roleKey: "agent",
    connectionIds: [],
    chatDepartmentIds: [],
  } as never;
  const message = { ...item, type: "message", conversationId: "conversation-a" };

  await expect(controller.list(user, { conversationId: "conversation-a" })).rejects.toThrow(
    "Conversa não encontrada.",
  );
  await expect(controller.save(message as never, user)).rejects.toThrow("Conversa não encontrada.");
  expect(prisma.schedule.findMany).not.toHaveBeenCalled();
  expect(prisma.schedule.create).not.toHaveBeenCalled();
});

it("does not let an agent delete a legacy message schedule from an inaccessible conversation", async () => {
  const prisma = {
    conversation: { findFirst: vi.fn().mockResolvedValue(null) },
    schedule: {
      findUnique: vi.fn().mockResolvedValue({
        id: item.id,
        tenantId: "tenant-a",
        connectionId: null,
        payload: { ...item, type: "message", conversationId: "conversation-hidden" },
      }),
      deleteMany: vi.fn(),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);

  await expect(
    controller.remove(item.id, { snapshotToken: "0".repeat(64) }, {
      tenantId: "tenant-a",
      membershipId: "membership-a",
      roleKey: "agent",
      connectionIds: [],
      chatDepartmentIds: [],
      permissions: [],
    } as never),
  ).rejects.toThrow("Conversa não encontrada.");

  expect(prisma.conversation.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        AND: [
          { id: "conversation-hidden", tenantId: "tenant-a", archivedAt: null },
          {
            AND: [
              { connectionId: { in: [] } },
              { departmentId: { in: [] } },
              {
                OR: [
                  { assignedMembershipId: "membership-a" },
                  { assignedMembershipId: null },
                  {
                    status: { not: "FECHADA" },
                    routingState: {
                      is: { reason: "substitution", substituteMembershipId: "membership-a" },
                    },
                  },
                  {
                    status: { not: "FECHADA" },
                    routingState: {
                      is: {
                        reason: "substitution",
                        preferredMembershipId: "membership-a",
                        coverageEndsAt: { lt: expect.any(Date) },
                      },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    }),
  );
  expect(prisma.schedule.deleteMany).not.toHaveBeenCalled();
});

it("rejects an edit when execution wins the CAS race, including a legacy null state", async () => {
  const existing = {
    id: item.id,
    tenantId: "tenant-a",
    connectionId: null,
    executionStatus: null,
    version: 7,
    createdByMembershipId: null,
    payload: item,
  };
  const prisma = {
    schedule: {
      findUnique: vi.fn().mockResolvedValue(existing),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);

  await expect(
    controller.save(item as never, { tenantId: "tenant-a", roleKey: "tenant_admin" } as never),
  ).rejects.toThrow("iniciou a execução ou foi alterado");
  expect(prisma.schedule.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ version: 7, executionStatus: null }),
    }),
  );
});

it("rejects deletion when execution wins after the authorization read", async () => {
  const removable = {
    id: item.id,
    tenantId: "tenant-a",
    connectionId: null,
    executionStatus: "PENDING",
    version: 4,
    payload: item,
  };
  const prisma = {
    schedule: {
      findUnique: vi.fn().mockResolvedValue(removable),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);

  await expect(
    controller.remove(
      item.id,
      {
        snapshotToken: deletionSnapshot({
          id: removable.id,
          version: removable.version,
          executionStatus: removable.executionStatus,
          updatedAt: undefined,
          dueAt: undefined,
          payload: removable.payload,
        }),
      },
      { tenantId: "tenant-a", roleKey: "tenant_admin" } as never,
    ),
  ).rejects.toThrow("iniciou a execução ou foi alterado");
  expect(prisma.schedule.deleteMany).toHaveBeenCalledWith({
    where: {
      tenantId: "tenant-a",
      id: item.id,
      version: 4,
      executionStatus: "PENDING",
    },
  });
});

it("returns a refreshed deletion impact when the schedule changes after preview", async () => {
  let version = 1;
  const prisma = {
    schedule: {
      findUnique: vi.fn(async () => ({
        id: item.id,
        tenantId: "tenant-a",
        connectionId: null,
        executionStatus: "PENDING",
        version,
        payload: item,
        updatedAt: new Date(`2026-10-08T18:0${version}:00.000Z`),
        dueAt: new Date(item.scheduledAt),
      })),
      deleteMany: vi.fn(),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);
  const current = { tenantId: "tenant-a", roleKey: "tenant_admin" } as never;
  const impact = await controller.deletionImpact(item.id, current);
  expect(impact).toMatchObject({
    title: "Excluir mensagem agendada?",
    prompt: "Ao excluir, esta mensagem agendada não será enviada.",
  });
  version = 2;

  await expect(
    controller.remove(item.id, { snapshotToken: impact.snapshotToken }, current),
  ).resolves.toMatchObject({ status: "changed" });
  expect(prisma.schedule.deleteMany).not.toHaveBeenCalled();
});

it("validates creation and list origins without accepting arbitrary values", async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  for (const origin of ["CHAT", "SCHEDULES"]) {
    await expect(
      pipe.transform({ ...item, origin }, { type: "body", metatype: SaveScheduleDto }),
    ).resolves.toMatchObject({ origin });
    await expect(
      pipe.transform({ origin }, { type: "query", metatype: ListSchedulesQueryDto }),
    ).resolves.toMatchObject({ origin });
  }
  await expect(
    pipe.transform({ ...item, origin: "unknown" }, { type: "body", metatype: SaveScheduleDto }),
  ).rejects.toThrow();
  await expect(
    pipe.transform({ origin: "chat" }, { type: "query", metatype: ListSchedulesQueryDto }),
  ).rejects.toThrow();
});

it("filters resolved origin after tenant and connection scope without deleting execution records", async () => {
  const make = (id: string, payload: Record<string, unknown>, executionStatus = "PENDING") => ({
    id,
    payload: { ...item, ...payload },
    executionStatus,
    messageId: "message-a",
    version: 3,
    createdAt: new Date("2026-10-28T12:00:00Z"),
  });
  const prisma = {
    schedule: {
      findMany: vi
        .fn()
        .mockImplementation(async () => [
          make("explicit-chat", { origin: "CHAT" }),
          make("explicit-module", { origin: "SCHEDULES", conversationId: "conversation-a" }),
          make("legacy-chat", { conversationId: "conversation-a" }),
          make("legacy-module", {}),
          make("legacy-blank-conversation", { conversationId: "   " }),
          make("legacy-invalid-origin", { origin: "OLD", conversationId: "conversation-a" }),
          make("completed-chat", { origin: "CHAT" }, "SENT"),
        ]),
      deleteMany: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
  };
  const controller = new SchedulesController(prisma as never, {} as never);
  const current = {
    tenantId: "tenant-a",
    roleKey: "agent",
    connectionIds: ["connection-a"],
  } as never;
  const moduleItems = await controller.list(current, { origin: "SCHEDULES" });
  expect(moduleItems.map((row) => row.id).sort()).toEqual([
    "explicit-module",
    "legacy-blank-conversation",
    "legacy-module",
  ]);
  expect(moduleItems.every((row) => row.origin === "SCHEDULES")).toBe(true);
  const chatItems = await controller.list(current, { origin: "CHAT" });
  expect(chatItems.map((row) => row.id).sort()).toEqual([
    "completed-chat",
    "explicit-chat",
    "legacy-chat",
    "legacy-invalid-origin",
  ]);
  expect(chatItems.find((row) => row.id === "completed-chat")).toMatchObject({
    origin: "CHAT",
    status: "completed",
    messageId: "message-a",
  });
  expect(await controller.list(current)).toHaveLength(7);
  expect(prisma.schedule.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        tenantId: "tenant-a",
        OR: [{ connectionId: null }, { connectionId: { in: ["connection-a"] } }],
      },
    }),
  );
  expect(prisma.schedule.deleteMany).not.toHaveBeenCalled();
  expect(prisma.schedule.updateMany).not.toHaveBeenCalled();
  expect(prisma.schedule.create).not.toHaveBeenCalled();
});

function originFixture(existingPayload?: Record<string, unknown>) {
  let row = existingPayload
    ? {
        id: item.id,
        tenantId: "tenant-a",
        payload: { ...item, ...existingPayload },
        connectionId: null,
        executionStatus: "PENDING",
        version: 2,
        createdByMembershipId: "creator-a",
      }
    : null;
  const prisma = {
    conversation: {
      findFirst: vi.fn().mockResolvedValue({ id: "conversation-a", connectionId: "connection-a" }),
    },
    schedule: {
      findUnique: vi.fn().mockImplementation(async () => row),
      create: vi.fn().mockImplementation(async ({ data }) => ({ ...data, version: 0 })),
      updateMany: vi.fn().mockImplementation(async ({ data }) => {
        row = { ...row, ...data };
        return { count: 1 };
      }),
      deleteMany: vi.fn(),
    },
  };
  const realtime = { publish: vi.fn() };
  return { prisma, controller: new SchedulesController(prisma as never, realtime as never) };
}

it.each([
  { origin: "CHAT", conversationId: "conversation-a", expected: "CHAT" },
  { origin: "SCHEDULES", conversationId: "conversation-a", expected: "SCHEDULES" },
  { origin: undefined, conversationId: "conversation-a", expected: "CHAT" },
  { origin: "SCHEDULES", conversationId: undefined, expected: "SCHEDULES" },
  { origin: undefined, conversationId: undefined, expected: "SCHEDULES" },
])(
  "records new origin and keeps module-created conversation clones on the module: %j",
  async ({ origin, conversationId, expected }) => {
    const f = originFixture();
    const result = await f.controller.save(
      { ...item, type: conversationId ? "message" : "task", origin, conversationId } as never,
      { tenantId: "tenant-a", membershipId: "member-a", roleKey: "tenant_admin" } as never,
    );
    expect(result.origin).toBe(expected);
    expect(f.prisma.schedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-a",
          createdByMembershipId: "member-a",
          payload: expect.objectContaining({ origin: expected }),
        }),
      }),
    );
  },
);

it.each([
  {
    existing: { origin: "CHAT", conversationId: "conversation-a" },
    relabel: "SCHEDULES",
    expected: "CHAT",
  },
  {
    existing: { origin: "SCHEDULES", conversationId: "conversation-a" },
    relabel: "CHAT",
    expected: "SCHEDULES",
  },
  { existing: { conversationId: "conversation-a" }, relabel: "SCHEDULES", expected: "CHAT" },
  { existing: {}, relabel: "CHAT", expected: "SCHEDULES" },
])(
  "preserves creation origin and ignores attempted relabel on edit: %j",
  async ({ existing, relabel, expected }) => {
    const f = originFixture(existing);
    const result = await f.controller.save(
      { ...item, ...existing, origin: relabel } as never,
      { tenantId: "tenant-a", membershipId: "member-a", roleKey: "tenant_admin" } as never,
    );
    expect(result.origin).toBe(expected);
    expect(f.prisma.schedule.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "tenant-a", id: item.id, version: 2, executionStatus: "PENDING" },
        data: expect.objectContaining({
          payload: expect.objectContaining({ origin: expected }),
          createdByMembershipId: "creator-a",
        }),
      }),
    );
    expect(f.prisma.schedule.create).not.toHaveBeenCalled();
    expect(f.prisma.schedule.deleteMany).not.toHaveBeenCalled();
  },
);

it("combines conversation-origin filtering with conversation access validation", async () => {
  const f = originFixture();
  Object.assign(f.prisma.schedule, { findMany: vi.fn().mockResolvedValue([]) });
  f.prisma.conversation.findFirst.mockResolvedValue(null);
  await expect(
    f.controller.list({ tenantId: "tenant-a", roleKey: "agent", connectionIds: [] } as never, {
      origin: "CHAT",
      conversationId: "conversation-a",
    }),
  ).rejects.toThrow("Conversa não encontrada");
  expect(
    (f.prisma.schedule as unknown as { findMany: ReturnType<typeof vi.fn> }).findMany,
  ).not.toHaveBeenCalled();
});
