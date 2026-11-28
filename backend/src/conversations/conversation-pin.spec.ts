import type { Prisma } from "../generated/prisma";
import { expect, it, vi } from "vitest";
import { ConversationsController } from "./conversations.controller";
type PinTestPort = {
  visibilityWhere: () => Promise<unknown>;
  findVisibleConversation: () => Promise<unknown>;
  populateCustomerAdditionalFields: () => Promise<void>;
  serialize: () => Record<string, unknown>;
};
function setup(count = 0) {
  const tx = {
    tenantMembership: { findFirst: vi.fn().mockResolvedValue({ id: "member" }) },
    conversation: { findFirst: vi.fn().mockResolvedValue({ id: "conversation" }) },
    $queryRaw: vi.fn(async (query: Prisma.Sql) => {
      if (query.sql.includes("pg_advisory_xact_lock")) {
        if (!query.sql.includes("::text")) throw new Error("Unsupported void result");
        return [{ locked: "" }];
      }
      return Array.from({ length: count }, (_, i) => ({ conversation_id: `other-${i}` }));
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const db = {
    $transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)),
  };
  const controller = new ConversationsController(
    db as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  vi.spyOn(controller as unknown as PinTestPort, "visibilityWhere").mockResolvedValue({
    tenantId: "tenant",
  });
  return { controller, tx };
}
const current = {
  tenantId: "tenant",
  membershipId: "member",
  userId: "user",
  roleKey: "admin",
  connectionIds: [],
  permissions: [],
} as unknown as Parameters<ConversationsController["pin"]>[2];
it("fixes a visible conversation using a Prisma-compatible lock result", async () => {
  const { controller, tx } = setup();
  await expect(controller.pin("conversation", { pinned: true }, current)).resolves.toEqual({
    pinned: true,
  });
  expect(tx.$executeRaw.mock.calls.some(([q]) => q.sql.includes("INSERT INTO"))).toBe(true);
});
it("keeps the five conversation limit", async () => {
  const { controller } = setup(5);
  await expect(controller.pin("conversation", { pinned: true }, current)).rejects.toThrow(
    "máximo 5",
  );
});
it("allows unpinning without a pin limit check", async () => {
  const { controller, tx } = setup(5);
  await expect(controller.pin("conversation", { pinned: false }, current)).resolves.toEqual({
    pinned: false,
  });
  expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
});
it.each([true, false])(
  "returns the current user pin state in the conversation header (%s)",
  async (pinned) => {
    const db = {
      $queryRaw: vi.fn().mockResolvedValue(pinned ? [{ conversation_id: "conversation" }] : []),
    };
    const pictures = { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() };
    const controller = new ConversationsController(
      db as never,
      {} as never,
      {} as never,
      pictures as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(controller as unknown as PinTestPort, "findVisibleConversation").mockResolvedValue({
      id: "conversation",
    });
    vi.spyOn(
      controller as unknown as PinTestPort,
      "populateCustomerAdditionalFields",
    ).mockResolvedValue(undefined);
    vi.spyOn(controller as unknown as PinTestPort, "serialize").mockReturnValue({
      id: "conversation",
    });
    await expect(controller.detail("conversation", current)).resolves.toEqual({
      id: "conversation",
      isPinned: pinned,
    });
    const sql = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(sql.values).toEqual(["tenant", "member", "conversation"]);
  },
);
