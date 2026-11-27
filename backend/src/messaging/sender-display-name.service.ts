import { Injectable, Logger } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { Prisma } from "../generated/prisma";

type DbClient = PrismaService | Prisma.TransactionClient;

/**
 * Resolves the human name that may be prefixed to WhatsApp messages.
 * The tenant membership is the canonical source; names from other companies
 * or global login credentials must never be used as a display-name fallback.
 */
@Injectable()
export class SenderDisplayNameService {
  private readonly logger = new Logger(SenderDisplayNameService.name);

  async resolve(db: DbClient, current: AuthenticatedUser) {
    return this.resolveForMembership(db, current);
  }

  async resolveForMembership(
    db: DbClient,
    current: Pick<AuthenticatedUser, "tenantId" | "membershipId" | "roleKey">,
  ) {
    const membership = await db.tenantMembership.findFirst({
      where: {
        id: current.membershipId,
        tenantId: current.tenantId,
        status: "ACTIVE",
      },
      select: {
        presentationName: true,
      },
    });

    const presentationName = membership?.presentationName?.trim();
    const isAdministrator = current.roleKey === "tenant_admin";
    // Legacy administrators without a configured name receive a neutral label.
    const name =
      presentationName || (isAdministrator ? "Administrador" : null);
    const source = presentationName
      ? "presentation_name"
      : isAdministrator
        ? "administrator_fallback"
        : "unavailable";

    this.logger.log({
      event: "messaging.outbound.sender_name_resolved",
      tenantId: current.tenantId,
      membershipId: current.membershipId,
      roleKey: current.roleKey,
      source,
      namePresent: Boolean(name),
    });

    return name || null;
  }
}
