import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import type { Prisma } from "../generated/prisma";
import {
  TransactionalEmailService,
  type CustomerPortalInvitation,
  type PreparedCustomerPortalEmail,
} from "../email/transactional-email.service";
import {
  sealTicketDelivery,
  openTicketDelivery,
  type TicketDeliveryBox,
} from "./ticket-delivery-crypto";
export class TicketEmailDeliveryUncertain extends ServiceUnavailableException {
  constructor() {
    super({
      code: "TICKET_EMAIL_DELIVERY_UNCERTAIN",
      message: "O envio está pendente de confirmação e será recuperado sem gerar outro convite.",
    });
  }
}
export const TICKET_PORTAL_EMAIL_REQUESTED = "ticket.portal.email.requested";
const MAX_ATTEMPTS = 25;
const LEASE_MS = 300000;
// Conservative window within the provider's documented 24-hour idempotency retention.
const SAFE_RETRY_WINDOW_MS = 23 * 3600000;
type Intent = {
  version: 1;
  invitationId: string;
  encrypted: TicketDeliveryBox;
  messageId?: string | null;
};
export type TicketEmailLease = { id: string; processingAt: Date; attempts: number };
type Delivery = { email: PreparedCustomerPortalEmail; acceptUrl: string; login: string };
/** Passive durable port: no timer, outbound call or consumer starts when imported. */
@Injectable()
export class TicketPortalEmailOutbox {
  private readonly logger = new Logger(TicketPortalEmailOutbox.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(TransactionalEmailService) private readonly email: TransactionalEmailService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  async record(
    tx: Prisma.TransactionClient,
    tenantId: string,
    invitationId: string,
    input: CustomerPortalInvitation,
  ) {
    this.email.assertInvitationDeliveryReady();
    const prepared = this.email.prepareCustomerPortalInvitation(input);
    if (!prepared) return null;
    const encrypted = sealTicketDelivery(this.config, tenantId, invitationId, {
      email: prepared,
      acceptUrl: input.acceptUrl,
      login: input.login,
    });
    const event = await tx.outboxEvent.create({
      data: {
        tenantId,
        type: TICKET_PORTAL_EMAIL_REQUESTED,
        aggregateId: `tickets:portal-email:${invitationId}`,
        // The initiating request owns the first lease before committing the invitation.
        // A restarted processor may recover it only after the bounded provider call has ended.
        status: "PROCESSING",
        processingAt: new Date(),
        attempts: 1,
        payload: JSON.parse(JSON.stringify({ version: 1, invitationId, encrypted })),
      },
    });
    if (!event.processingAt) throw Error("Missing email lease");
    return { id: event.id, processingAt: event.processingAt, attempts: event.attempts };
  }
  async deliverRecorded(lease: TicketEmailLease | null) {
    if (!lease) return { delivered: false as const, provider: "local-preview" as const };
    try {
      return await this.deliverClaimed(lease.id, lease);
    } catch (error) {
      const response = error instanceof ServiceUnavailableException ? error.getResponse() : null;
      if (
        response &&
        typeof response === "object" &&
        "code" in response &&
        response.code === "CUSTOMER_PORTAL_INVITATION_DELIVERY_FAILED"
      )
        throw error;
      // A committed intent with a lost lease/DB acknowledgement is not provider rejection.
      throw error instanceof TicketEmailDeliveryUncertain
        ? error
        : new TicketEmailDeliveryUncertain();
    }
  }
  private async deliverClaimed(id: string, lease: TicketEmailLease, signal?: AbortSignal) {
    const event = await this.prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    if (
      event.type !== TICKET_PORTAL_EMAIL_REQUESTED ||
      event.status !== "PROCESSING" ||
      event.processingAt?.getTime() !== lease.processingAt.getTime() ||
      event.attempts !== lease.attempts
    )
      throw new ServiceUnavailableException({ code: "TICKET_EMAIL_LEASE_REQUIRED" });
    const own = {
      id,
      type: TICKET_PORTAL_EMAIL_REQUESTED,
      status: "PROCESSING" as const,
      processingAt: lease.processingAt,
      attempts: lease.attempts,
    };
    try {
      const intent = event.payload as unknown as Intent;
      if (intent?.version !== 1 || typeof intent.invitationId !== "string")
        throw Error("Invalid intent");
      if (Date.now() - event.createdAt.getTime() >= SAFE_RETRY_WINDOW_MS) {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            attempts: MAX_ATTEMPTS,
            processingAt: null,
            lastError: "MANUAL_RECONCILIATION_REQUIRED_PROVIDER_WINDOW",
          },
        });
        throw new ServiceUnavailableException({ code: "TICKET_EMAIL_RECONCILIATION_REQUIRED" });
      }
      try {
        await this.entitlements.assertFeature(event.tenantId, "tickets");
      } catch (error) {
        // A module/tenant block consumes no provider attempt and keeps the intent
        // held for a later authorized retry, without granting or enabling Chat.
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            processingAt: null,
            attempts: { decrement: 1 },
            lastError: "TICKET_EMAIL_MODULE_BLOCKED",
          },
        });
        throw error;
      }
      const invitation = await this.prisma.userInvitation.findFirst({
        where: {
          id: intent.invitationId,
          tenantId: event.tenantId,
          status: "PENDING",
          expiresAt: { gt: new Date() },
        },
        select: { tokenHash: true, email: true, portalAccessId: true },
      });
      const access = invitation?.portalAccessId
        ? await this.prisma.customerPortalAccess.findFirst({
            where: {
              id: invitation.portalAccessId,
              tenantId: event.tenantId,
              revokedAt: null,
              contact: { active: true, archivedAt: null },
              customer: { status: "ACTIVE", archivedAt: null },
              branch: { status: "ACTIVE", archivedAt: null },
              OR: [
                { accessProfile: "FULL_ACCESS" },
                { department: { active: true, archivedAt: null } },
              ],
            },
            select: { login: true, contact: { select: { email: true } } },
          })
        : null;
      if (!invitation || !access) {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "PROCESSED",
            processedAt: new Date(),
            processingAt: null,
            lastError: "OBSOLETE_INVITATION_NOT_SENT",
          },
        });
        return { delivered: false as const, provider: "resend" as const, messageId: null };
      }
      const delivery = openTicketDelivery<Delivery>(
        this.config,
        event.tenantId,
        intent.invitationId,
        intent.encrypted,
      );
      const token = new URL(delivery.acceptUrl).searchParams.get("invite");
      if (
        !token ||
        createHash("sha256").update(token).digest("hex") !== invitation.tokenHash ||
        delivery.email.to.length !== 1 ||
        delivery.email.to[0] !== invitation.email ||
        access.login !== delivery.login ||
        access.contact.email?.toLowerCase() !== invitation.email.toLowerCase()
      )
        throw Error("Invitation identity changed");
      let result: Awaited<
        ReturnType<TransactionalEmailService["sendPreparedCustomerPortalInvitation"]>
      >;
      try {
        result = await this.email.sendPreparedCustomerPortalInvitation(
          delivery.email,
          `ticket-portal:${intent.invitationId}`,
          signal,
        );
      } catch (error) {
        const response = error instanceof ServiceUnavailableException ? error.getResponse() : null;
        // Explicit provider rejection is distinct from a lost/invalid acceptance response.
        if (
          response &&
          typeof response === "object" &&
          "code" in response &&
          [
            "CUSTOMER_PORTAL_INVITATION_DELIVERY_FAILED",
            "CUSTOMER_PORTAL_INVITATION_DELIVERY_NOT_CONFIGURED",
          ].includes(String(response.code))
        )
          throw error;
        throw new TicketEmailDeliveryUncertain();
      }
      try {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "PROCESSED",
            processedAt: new Date(),
            processingAt: null,
            lastError: null,
            payload: JSON.parse(JSON.stringify({ ...intent, messageId: result.messageId })),
          },
        });
      } catch {
        // Provider acceptance is known; a ledger write failure does not turn it into
        // a delivery rejection. The retained lease retries with the same provider key.
        this.logger.warn({ event: "ticket.email.receipt.pending", outboxEventId: id });
      }
      return result;
    } catch (error) {
      // No raw recipient, activation token, ciphertext or provider error is logged.
      try {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            processingAt: null,
            lastError: "TICKET_EMAIL_DELIVERY_UNRESOLVED",
          },
        });
      } catch {
        this.logger.warn({ event: "ticket.email.failure_receipt.pending", outboxEventId: id });
      }
      throw error;
    }
  }
  async processPending(limit = 25, signal?: AbortSignal) {
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: TICKET_PORTAL_EMAIL_REQUESTED,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - LEASE_MS) },
        attempts: { gte: MAX_ATTEMPTS },
      },
      data: {
        status: "FAILED",
        processingAt: null,
        lastError: "MANUAL_RECONCILIATION_REQUIRED_EXHAUSTED_LEASE",
      },
    });
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: TICKET_PORTAL_EMAIL_REQUESTED,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - LEASE_MS) },
        attempts: { lt: MAX_ATTEMPTS },
      },
      data: {
        status: "PENDING",
        processingAt: null,
        lastError: "INTERRUPTED_TICKET_EMAIL_DELIVERY",
      },
    });
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        type: TICKET_PORTAL_EMAIL_REQUESTED,
        OR: [
          { status: "PENDING" },
          { status: "FAILED", updatedAt: { lte: new Date(Date.now() - 60000) } },
        ],
        attempts: { lt: MAX_ATTEMPTS },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true },
    });
    let processed = 0;
    for (const event of events) {
      if (signal?.aborted) break;
      const processingAt = new Date();
      const claimed = await this.prisma.outboxEvent.updateMany({
        where: {
          id: event.id,
          type: TICKET_PORTAL_EMAIL_REQUESTED,
          OR: [
            { status: "PENDING" },
            { status: "FAILED", updatedAt: { lte: new Date(Date.now() - 60000) } },
          ],
          attempts: { lt: MAX_ATTEMPTS },
        },
        data: { status: "PROCESSING", processingAt, attempts: { increment: 1 } },
      });
      if (claimed.count !== 1) continue;
      try {
        const current = await this.prisma.outboxEvent.findUniqueOrThrow({
          where: { id: event.id },
        });
        await this.deliverClaimed(
          event.id,
          { id: event.id, processingAt, attempts: current.attempts },
          signal,
        );
        processed++;
      } catch {
        /* Persisted failure remains bounded and observable. */
      }
    }
    return { scanned: events.length, processed };
  }
}
