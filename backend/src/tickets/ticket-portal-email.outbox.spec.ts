import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { createHash } from "node:crypto";
import { TicketPortalEmailOutbox } from "./ticket-portal-email.outbox";
import { sealTicketDelivery } from "./ticket-delivery-crypto";
const config = new ConfigService({
  TRIXUS_TICKETS_DELIVERY_KEYS_JSON: JSON.stringify({
    proof: Buffer.alloc(32, 1).toString("base64"),
  }),
  TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID: "proof",
});
const input = {
  to: "contact@architecture.invalid",
  contactName: "Contact",
  customerName: "Customer",
  login: "contact@architecture.invalid",
  profileName: "Full",
  departmentName: "Dept",
  branchName: "Main",
  acceptUrl: "https://example.invalid/login?invite=token",
  expiresAt: new Date(Date.now() + 60000),
};
const prepared = {
  from: "Trixus <sender@architecture.invalid>",
  to: [input.to],
  subject: "Proof",
  text: "token",
  html: "<p>token</p>",
};
function fixture() {
  const event = {
    id: "event-a",
    tenantId: "tenant-a",
    type: "ticket.portal.email.requested",
    status: "PROCESSING",
    processingAt: new Date(),
    attempts: 1,
    createdAt: new Date(),
    payload: {
      version: 1,
      invitationId: "invite-a",
      encrypted: sealTicketDelivery(config, "tenant-a", "invite-a", {
        email: prepared,
        acceptUrl: input.acceptUrl,
        login: input.login,
      }),
    },
  };
  const db = {
    outboxEvent: {
      create: vi.fn().mockResolvedValue(event),
      findUniqueOrThrow: vi.fn().mockResolvedValue(event),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    userInvitation: {
      findFirst: vi.fn().mockResolvedValue({
        email: input.to,
        portalAccessId: "access-a",
        tokenHash: createHash("sha256").update("token").digest("hex"),
      }),
    },
    customerPortalAccess: {
      findFirst: vi.fn().mockResolvedValue({ login: input.login, contact: { email: input.to } }),
    },
  };
  const email = {
    assertInvitationDeliveryReady: vi.fn(),
    prepareCustomerPortalInvitation: vi.fn().mockReturnValue(prepared),
    sendPreparedCustomerPortalInvitation: vi
      .fn()
      .mockResolvedValue({ delivered: true, provider: "resend", messageId: "provider-a" }),
  };
  return {
    event,
    db,
    email,
    service: new TicketPortalEmailOutbox(
      db as never,
      config,
      email as never,
      { assertFeature: vi.fn() } as never,
    ),
  };
}
describe("ticket email outbox", () => {
  it("records ciphertext on the caller's transaction and reserves the initial lease without sending", async () => {
    const { service, db, email, event } = fixture();
    expect(await service.record(db as never, "tenant-a", "invite-a", input)).toMatchObject({
      id: "event-a",
      attempts: 1,
      processingAt: expect.any(Date),
    });
    const row = db.outboxEvent.create.mock.calls[0][0].data;
    expect(row.status).toBe("PROCESSING");
    expect(row.attempts).toBe(1);
    expect(JSON.stringify(row.payload)).not.toContain(input.to);
    expect(JSON.stringify(row.payload)).not.toContain("invite=token");
    expect(email.sendPreparedCustomerPortalInvitation).not.toHaveBeenCalled();
  });
  it("uses the frozen provider body and a stable key on delivery", async () => {
    const { service, db, email, event } = fixture();
    expect(
      await service.deliverRecorded({
        id: "event-a",
        processingAt: event.processingAt,
        attempts: event.attempts,
      }),
    ).toMatchObject({
      delivered: true,
      messageId: "provider-a",
    });
    expect(email.sendPreparedCustomerPortalInvitation).toHaveBeenCalledWith(
      prepared,
      "ticket-portal:invite-a",
      undefined,
    );
    expect(db.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PROCESSED", lastError: null }),
      }),
    );
  });
  it("keeps an uncertain send retryable without changing its key and never logs activation data", async () => {
    const { service, db, email, event } = fixture();
    email.sendPreparedCustomerPortalInvitation.mockRejectedValue(
      new Error("provider disconnected"),
    );
    await expect(
      service.deliverRecorded({
        id: "event-a",
        processingAt: event.processingAt,
        attempts: event.attempts,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: "TICKET_EMAIL_DELIVERY_UNCERTAIN" }),
    });
    expect(db.outboxEvent.updateMany).toHaveBeenCalledWith({
      where: {
        id: "event-a",
        type: "ticket.portal.email.requested",
        status: "PROCESSING",
        processingAt: event.processingAt,
        attempts: event.attempts,
      },
      data: { status: "FAILED", processingAt: null, lastError: "TICKET_EMAIL_DELIVERY_UNRESOLVED" },
    });
  });
  it("preserves uncertainty when recording the failure also fails", async () => {
    const { service, db, email, event } = fixture();
    email.sendPreparedCustomerPortalInvitation.mockRejectedValue(
      new Error("acceptance response lost"),
    );
    db.outboxEvent.updateMany.mockRejectedValue(new Error("ledger unavailable"));
    await expect(
      service.deliverRecorded({
        id: event.id,
        processingAt: event.processingAt,
        attempts: event.attempts,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: "TICKET_EMAIL_DELIVERY_UNCERTAIN" }),
    });
  });
  it("treats a lost initial lease as recoverable rather than provider rejection", async () => {
    const { service, email, event } = fixture();
    await expect(
      service.deliverRecorded({
        id: event.id,
        processingAt: new Date(event.processingAt.getTime() - 1),
        attempts: event.attempts,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: "TICKET_EMAIL_DELIVERY_UNCERTAIN" }),
    });
    expect(email.sendPreparedCustomerPortalInvitation).not.toHaveBeenCalled();
  });
  it("does not deliver revoked/expired invitations or retry outside the conservative provider window", async () => {
    const obsolete = fixture();
    obsolete.db.userInvitation.findFirst.mockResolvedValue(null);
    expect(
      await obsolete.service.deliverRecorded({
        id: "event-a",
        processingAt: obsolete.event.processingAt,
        attempts: obsolete.event.attempts,
      }),
    ).toMatchObject({ delivered: false });
    expect(obsolete.email.sendPreparedCustomerPortalInvitation).not.toHaveBeenCalled();
    const old = fixture();
    old.event.createdAt = new Date(Date.now() - 24 * 3600000);
    await expect(
      old.service.deliverRecorded({
        id: "event-a",
        processingAt: old.event.processingAt,
        attempts: old.event.attempts,
      }),
    ).rejects.toThrow();
    expect(old.email.sendPreparedCustomerPortalInvitation).not.toHaveBeenCalled();
    expect(old.db.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          attempts: 25,
          lastError: "MANUAL_RECONCILIATION_REQUIRED_PROVIDER_WINDOW",
        }),
      }),
    );
  });
});
