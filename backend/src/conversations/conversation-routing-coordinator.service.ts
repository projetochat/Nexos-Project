import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { ConversationRoutingPresence } from "./conversation-routing-presence.service";
import { applyConversationRouting } from "./conversation-routing-runtime";
/** Applies a durable Directory contact event to eligible current conversations. */
@Injectable()
export class ConversationRoutingCoordinator {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConversationRoutingPresence) private readonly presence: ConversationRoutingPresence,
    @Inject(RealtimePublisher) private readonly realtime: RealtimePublisher,
  ) {}
  async contactChanged(tenantId: string, contactId: string) {
    let after: string | undefined;
    for (;;) {
      const conversations = await this.prisma.conversation.findMany({
        where: {
          tenantId,
          contactId,
          archivedAt: null,
          conversationType: "DIRECT",
          status: { not: "FECHADA" },
          OR: [{ protocol: null }, { assignedMembershipId: null }],
          ...(after ? { id: { gt: after } } : {}),
        },
        orderBy: { id: "asc" },
        take: 100,
        select: { id: true },
      });
      for (const conversation of conversations) {
        const routed = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${tenantId} FOR SHARE`);
          const contact = await tx.$queryRaw<Array<{ id: string }>>(
            Prisma.sql`SELECT id FROM contacts WHERE "tenantId"=${tenantId} AND id=${contactId} AND active=true AND "archivedAt" IS NULL FOR UPDATE`,
          );
          if (!contact.length) return null;
          return applyConversationRouting(tx, tenantId, conversation.id, (tenant, ids) =>
            this.presence.onlineMembers(tenant, ids),
          );
        });
        if (routed)
          this.realtime.publishConversationUpdated({
            tenantId,
            conversationId: routed.id,
            reason: "routing.updated",
          });
      }
      if (conversations.length < 100) return;
      after = conversations.at(-1)!.id;
    }
  }
}
