import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("./conversation-routing-runtime", () => ({ applyConversationRouting: vi.fn() }));
import { applyConversationRouting } from "./conversation-routing-runtime";
import { ConversationRoutingCoordinator } from "./conversation-routing-coordinator.service";
function fixture(active = true) {
  const tx = { $queryRaw: vi.fn().mockResolvedValue(active ? [{ id: "contact" }] : []) };
  const prisma = {
    conversation: { findMany: vi.fn().mockResolvedValue([{ id: "conversation" }]) },
    $transaction: vi.fn(async <T>(callback: (transaction: typeof tx) => Promise<T>) =>
      callback(tx),
    ),
  };
  const realtime = { publishConversationUpdated: vi.fn() };
  const presence = { onlineMembers: vi.fn().mockResolvedValue(new Set()) };
  return {
    prisma,
    tx,
    realtime,
    service: new ConversationRoutingCoordinator(
      prisma as never,
      presence as never,
      realtime as never,
    ),
  };
}
describe("durable contact routing coordinator", () => {
  beforeEach(() => vi.clearAllMocks());
  it("limits reevaluation to the tenant and unstarted or unassigned direct conversations", async () => {
    const f = fixture();
    vi.mocked(applyConversationRouting).mockResolvedValue(null);
    await f.service.contactChanged("tenant", "contact");
    expect(f.prisma.conversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant",
          contactId: "contact",
          conversationType: "DIRECT",
          OR: [{ protocol: null }, { assignedMembershipId: null }],
        }),
        take: 100,
      }),
    );
    expect(f.realtime.publishConversationUpdated).not.toHaveBeenCalled();
    expect(f.tx.$queryRaw.mock.calls[0][0].strings.join("?")).toContain("FROM tenants");
  });
  it("does not route an archived or inactive contact", async () => {
    const f = fixture(false);
    await f.service.contactChanged("tenant", "contact");
    expect(applyConversationRouting).not.toHaveBeenCalled();
  });
  it("publishes only after the transaction returns a changed conversation", async () => {
    const f = fixture();
    vi.mocked(applyConversationRouting).mockResolvedValue({ id: "conversation" } as never);
    await f.service.contactChanged("tenant", "contact");
    expect(f.realtime.publishConversationUpdated).toHaveBeenCalledWith({
      tenantId: "tenant",
      conversationId: "conversation",
      reason: "routing.updated",
    });
  });
  it("propagates failure so the durable event can retry without publishing success", async () => {
    const f = fixture();
    vi.mocked(applyConversationRouting).mockRejectedValue(new Error("AUDIT_FAILED"));
    await expect(f.service.contactChanged("tenant", "contact")).rejects.toThrow("AUDIT_FAILED");
    expect(f.realtime.publishConversationUpdated).not.toHaveBeenCalled();
  });
});
