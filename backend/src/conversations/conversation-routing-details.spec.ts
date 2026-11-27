import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { ConversationsController } from "./conversations.controller";
const actor = { tenantId: "tenant", membershipId: "operator" } as never;
function fixture(state: unknown) {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue(state ? [state] : []),
    tenantMembership: {
      findMany: vi.fn().mockResolvedValue([
        { id: "owner", presentationName: "Titular", user: { email: "owner@example.test" } },
        { id: "cover", presentationName: "Suplente", user: { email: "cover@example.test" } },
      ]),
    },
  };
  const controller = new ConversationsController(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  ) as ConversationsController & { findVisibleConversation: ReturnType<typeof vi.fn> };
  controller.findVisibleConversation = vi.fn().mockResolvedValue({ id: "conversation" });
  return { prisma, controller };
}
describe("routing details within existing conversation visibility", () => {
  it("does not query routing or membership names when conversation is inaccessible", async () => {
    const f = fixture(null);
    f.controller.findVisibleConversation.mockRejectedValue(new Error("NOT_VISIBLE"));
    await expect(f.controller.routingDetails("conversation", actor)).rejects.toThrow("NOT_VISIBLE");
    expect(f.prisma.$queryRaw).not.toHaveBeenCalled();
    expect(f.prisma.tenantMembership.findMany).not.toHaveBeenCalled();
  });
  it("returns no panel for a conversation without preferred routing", async () => {
    const f = fixture(null);
    expect(await f.controller.routingDetails("conversation", actor)).toBeNull();
    expect(f.prisma.tenantMembership.findMany).not.toHaveBeenCalled();
  });
  it("projects only routing names and identifiers scoped to the current tenant", async () => {
    const f = fixture({
      preferredMembershipId: "owner",
      substituteMembershipId: "cover",
      reason: "substitution",
      preservePreferredSignature: true,
      coverageEndsAt: new Date(100),
    });
    expect(await f.controller.routingDetails("conversation", actor)).toMatchObject({
      preferredName: "Titular",
      substituteName: "Suplente",
      reason: "substitution",
    });
    expect(f.prisma.tenantMembership.findMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant", id: { in: ["owner", "cover"] } },
      select: { id: true, presentationName: true, user: { select: { email: true } } },
    });
  });
});
