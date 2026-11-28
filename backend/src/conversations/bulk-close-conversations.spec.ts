import { unexpectedDependency } from "../../test-support/unexpected-dependency";
import { describe, expect, it, vi } from "vitest";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { ConversationsController } from "./conversations.controller";
import { BulkCloseConversationsDto } from "./dto/bulk-close-conversations.dto";
import type { AuthenticatedUser } from "../auth/auth.types";

const user: AuthenticatedUser = {
  userId: "user-a",
  roleId: "role-a",
  platformRole: "USER",
  tenantId: "tenant-a",
  membershipId: "member-a",
  roleKey: "agent",
  connectionIds: ["allowed"],
  chatDepartmentIds: ["department-a"],
  permissions: [],
};
function setup(rows: Array<{ id: string; protocol: string | null }>) {
  const tx = {
    conversation: {
      findMany: vi.fn().mockResolvedValue(rows),
    },
    conversationProtocolCounter: {
      upsert: vi.fn().mockResolvedValue({
        lastNumber: rows.filter((row) => !row.protocol).length,
      }),
    },
    message: {
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn().mockResolvedValue({ count: rows.length * 2 }),
    },
    lead: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    $executeRaw: vi.fn().mockResolvedValue(rows.length),
  };
  const db = { $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(tx)) };
  const messages = { createSystemMessage: vi.fn().mockResolvedValue(undefined) };
  const realtime = { publishConversationUpdated: vi.fn() };
  const controller = new ConversationsController(
    db as never,
    messages as never,
    realtime as never,
    {} as never,
    unexpectedDependency<ConstructorParameters<typeof ConversationsController>[4]>(
      "ConversationsController.argument5",
    ),
  );
  return { controller, tx, db, messages, realtime };
}

describe("bulk closing conversations", () => {
  it("rejects empty, duplicate and invalid selections", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    for (const conversationIds of [[], [id, id], ["invalid"], id]) {
      expect(
        await validate(plainToInstance(BulkCloseConversationsDto, { conversationIds })),
      ).not.toHaveLength(0);
    }
    expect(
      await validate(
        plainToInstance(BulkCloseConversationsDto, {
          conversationIds: [id],
        }),
      ),
    ).toHaveLength(0);
    expect(
      await validate(
        plainToInstance(BulkCloseConversationsDto, {
          tabs: ["ativas", "standby", "fila", "leads"],
        }),
      ),
    ).toHaveLength(0);
    expect(
      await validate(
        plainToInstance(BulkCloseConversationsDto, {
          tabs: ["fila", "fila"],
        }),
      ),
    ).not.toHaveLength(0);
  });
  it("closes only selected ids while preserving tenant and visibility scope", async () => {
    const rows = Array.from({ length: 125 }, (_, i) => ({
      id: `conversation-${i}`,
      protocol: null,
    }));
    const { controller, tx, messages, realtime } = setup(rows);
    const conversationIds = rows.map((row) => row.id);
    expect(await controller.bulkClose({ conversationIds }, user)).toEqual({
      closed: 125,
      succeeded: conversationIds,
      failed: [],
    });
    expect(tx.conversation.findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { tenantId: "tenant-a", archivedAt: null, status: { not: "FECHADA" } },
          {
            AND: [
              { connectionId: { in: ["allowed"] } },
              { departmentId: { in: ["department-a"] } },
              {
                OR: [
                  { assignedMembershipId: "member-a" },
                  { assignedMembershipId: null },
                  {
                    status: { not: "FECHADA" },
                    routingState: {
                      is: { reason: "substitution", substituteMembershipId: "member-a" },
                    },
                  },
                  {
                    status: { not: "FECHADA" },
                    routingState: {
                      is: {
                        reason: "substitution",
                        preferredMembershipId: "member-a",
                        coverageEndsAt: { lt: expect.any(Date) },
                      },
                    },
                  },
                ],
              },
            ],
          },
          { id: { in: conversationIds } },
        ],
      },
      select: { id: true, protocol: true },
      orderBy: { id: "asc" },
    });
    expect(tx.conversationProtocolCounter.upsert).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a" },
      update: { lastNumber: { increment: 125 } },
      create: { tenantId: "tenant-a", lastNumber: 125 },
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.message.createMany).toHaveBeenCalledTimes(1);
    expect(tx.message.createMany.mock.calls[0][0].data).toHaveLength(250);
    expect(messages.createSystemMessage).not.toHaveBeenCalled();
    expect(realtime.publishConversationUpdated).toHaveBeenCalledTimes(125);
    expect(tx.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant-a",
          conversationId: { in: rows.map((row) => row.id) },
        }),
        data: { status: "DISCARDED", discardedAt: expect.any(Date) },
      }),
    );
  });
  it("keeps existing protocol and start note, and adds the end record", async () => {
    const { controller, tx, messages } = setup([{ id: "group", protocol: "000007" }]);
    tx.message.findMany.mockResolvedValue([
      {
        conversationId: "group",
        content: "Conversa iniciada - protocolo 000007.",
      },
    ] as never);
    await controller.bulkClose({ conversationIds: ["group"] }, user);
    expect(tx.conversationProtocolCounter.upsert).not.toHaveBeenCalled();
    expect(messages.createSystemMessage).not.toHaveBeenCalled();
    expect(tx.message.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        conversationId: "group",
        content: "Conversa encerrada - protocolo 000007.",
      }),
    ]);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it("does not publish changes if the transaction fails, and tolerates repeat requests", async () => {
    const { controller, db, realtime } = setup([]);
    expect(await controller.bulkClose({ conversationIds: ["empty"] }, user)).toEqual({
      closed: 0,
      succeeded: [],
      failed: [
        {
          conversationId: "empty",
          message: "Conversa não encontrada, sem acesso ou não elegível para encerramento.",
        },
      ],
    });
    db.$transaction.mockRejectedValueOnce(new Error("database failure"));
    await expect(controller.bulkClose({ conversationIds: ["empty"] }, user)).rejects.toThrow(
      "database failure",
    );
    expect(realtime.publishConversationUpdated).not.toHaveBeenCalled();
  });
  it("keeps all writes in one transaction while chunking large volumes", async () => {
    const rows = Array.from({ length: 1_205 }, (_, index) => ({
      id: `conversation-${index}`,
      protocol: null,
    }));
    const { controller, tx, db, realtime } = setup(rows);

    expect(
      await controller.bulkClose({ conversationIds: rows.map((row) => row.id) }, user),
    ).toEqual({
      closed: 1_205,
      succeeded: rows.map((row) => row.id),
      failed: [],
    });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.message.findMany).toHaveBeenCalledTimes(3);
    expect(tx.message.createMany).toHaveBeenCalledTimes(3);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(3);
    expect(tx.lead.updateMany).toHaveBeenCalledTimes(3);
    expect(realtime.publishConversationUpdated).toHaveBeenCalledTimes(1_205);
  });
  it("retries P2034 twice and publishes only the committed result", async () => {
    const { controller, tx, db, realtime } = setup([{ id: "retry", protocol: null }]);
    let attempts = 0;
    db.$transaction.mockImplementation(async (work: (tx: unknown) => unknown) => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error("serialization"), { code: "P2034" });
      return work(tx);
    });

    expect(await controller.bulkClose({ conversationIds: ["retry"] }, user)).toEqual({
      closed: 1,
      succeeded: ["retry"],
      failed: [],
    });
    expect(db.$transaction).toHaveBeenCalledTimes(3);
    expect(realtime.publishConversationUpdated).toHaveBeenCalledTimes(1);
  });
});
