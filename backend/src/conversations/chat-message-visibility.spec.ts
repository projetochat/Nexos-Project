import { describe, expect, it, vi } from "vitest";
import { chatMessageVisibilityWhere } from "./chat-message-visibility";
import { ConversationsController } from "./conversations.controller";
import { ChatKanbanService } from "./chat-kanban.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import type { ListConversationsQueryDto } from "./dto/list-conversations-query.dto";
import type { Prisma } from "../generated/prisma";

const current = {
  tenantId: "synthetic-tenant",
  membershipId: "synthetic-member",
  roleKey: "tenant_admin",
  permissions: [],
} as unknown as AuthenticatedUser;

describe("Chat groups require a real message", () => {
  it("keeps direct drafts, but applies the message requirement to both group identity flags", () => {
    expect(chatMessageVisibilityWhere()).toEqual({
      OR: [
        { AND: [{ isGroup: false }, { conversationType: { not: "GROUP" } }] },
        {
          messages: {
            some: { direction: { in: ["INBOUND", "OUTBOUND"] }, type: { not: "SYSTEM" } },
          },
        },
      ],
    });
    // No timestamp, preview, unread count or system log substitutes for a message relation.
    expect(JSON.stringify(chatMessageVisibilityWhere())).not.toMatch(
      /lastMessageAt|lastMessagePreview|unreadCount/,
    );
  });

  it.each([false, true])(
    "shares the requirement between list and tab counts (omitTab=%s)",
    async (omitTab) => {
      const controller = new ConversationsController(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const where = await (
        controller as unknown as {
          buildWhere: (
            c: AuthenticatedUser,
            q: ListConversationsQueryDto,
            options: { omitTab: boolean },
          ) => Promise<Prisma.ConversationWhereInput>;
        }
      ).buildWhere(current, { tab: "fila" } as ListConversationsQueryDto, { omitTab });
      expect(where.AND).toEqual(expect.arrayContaining([chatMessageVisibilityWhere()]));
      expect(where.AND).toEqual(
        expect.arrayContaining([{ tenantId: current.tenantId, archivedAt: null }]),
      );
    },
  );

  it("keeps the same exclusion in bulk selection", async () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const where = await (
      controller as unknown as {
        buildBulkSelectionWhere: (
          s: unknown,
          c: AuthenticatedUser,
          options: unknown,
        ) => Promise<Prisma.ConversationWhereInput>;
      }
    ).buildBulkSelectionWhere({ tab: "fila" }, current, {});
    expect(JSON.stringify(where)).toContain(JSON.stringify(chatMessageVisibilityWhere()));
  });
  it("applies the filter to pinned entries, regular entries and every tab counter", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const count = vi.fn().mockResolvedValue(0);
    const db = {
      conversation: { findMany, count },
      $queryRaw: vi.fn().mockResolvedValue([{ conversation_id: "empty-group" }]),
      $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const controller = new ConversationsController(
      db as never,
      {} as never,
      {} as never,
      { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() } as never,
      {} as never,
      {} as never,
    );
    await controller.list(
      { tab: "fila", page: 1, pageSize: 25 } as ListConversationsQueryDto,
      current,
    );
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(count).toHaveBeenCalledTimes(5);
    for (const [query] of [...findMany.mock.calls, ...count.mock.calls]) {
      expect(JSON.stringify(query.where)).toContain(JSON.stringify(chatMessageVisibilityWhere()));
    }
  });

  it("keeps the same message requirement in Kanban without changing tenant scope", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const tx = {
      conversation: { findMany },
      tag: { findMany: vi.fn().mockResolvedValue([]) },
      $queryRaw: vi.fn().mockResolvedValue([]),
    };
    const service = new ChatKanbanService(
      { $transaction: vi.fn((fn) => fn(tx)) } as never,
      { assertFeature: vi.fn() } as never,
    );
    await service.list({ ...current, permissions: ["kanban.access"] }, {});
    const query = findMany.mock.calls[0][0];
    expect(query.where.AND).toEqual(expect.arrayContaining([chatMessageVisibilityWhere()]));
    expect(JSON.stringify(query.where)).toContain(current.tenantId);
  });
  it("preserves explicit authorized access to a catalog group for its first manual message", async () => {
    const group = {
      id: "catalog-group",
      tenantId: current.tenantId,
      isGroup: true,
      conversationType: "GROUP",
      messages: [],
    };
    const findFirst = vi.fn().mockResolvedValue(group);
    const controller = new ConversationsController(
      { conversation: { findFirst } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const result = await (
      controller as unknown as {
        findVisibleConversation: (id: string, c: AuthenticatedUser) => Promise<unknown>;
      }
    ).findVisibleConversation(group.id, current);
    expect(result).toBe(group);
    const query = findFirst.mock.calls[0][0];
    expect(JSON.stringify(query.where)).not.toContain(JSON.stringify(chatMessageVisibilityWhere()));
    expect(JSON.stringify(query.where)).toContain(current.tenantId);
    expect(query.where.AND).toContainEqual({ id: group.id });
  });
});
