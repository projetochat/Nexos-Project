import { describe, expect, it, vi } from "vitest";
import { TicketAttachmentCleanupProcessor } from "./ticket-attachment-cleanup.processor";
import { OutboxEventStatus } from "../generated/prisma";
import {
  TICKET_ATTACHMENT_CLEANUP_REQUESTED,
  TicketAttachmentCleanupService,
} from "./ticket-attachment-cleanup.service";

describe("TicketAttachmentCleanupService", () => {
  it("supports passive API processing without starting any poller", async () => {
    const prisma = cleanupPrisma();
    const storage = { deleteObject: vi.fn().mockResolvedValue(undefined) };
    const processor = new TicketAttachmentCleanupProcessor(prisma as never, storage as never);
    expect("onApplicationBootstrap" in processor).toBe(false);
    expect("onModuleDestroy" in processor).toBe(false);
    await expect(processor.process("event-a")).resolves.toBe(true);
    expect(storage.deleteObject).toHaveBeenCalledTimes(2);
  });
  it("deletes every storage object and marks the durable event processed", async () => {
    const prisma = cleanupPrisma();
    const storage = { deleteObject: vi.fn().mockResolvedValue(undefined) };
    const service = new TicketAttachmentCleanupService(prisma as never, storage as never);

    await expect(service.process("event-a")).resolves.toBe(true);

    expect(storage.deleteObject.mock.calls.map(([key]) => key)).toEqual([
      "tenants/tenant-a/tickets/ticket-a/object-a",
      "tenants/tenant-a/tickets/ticket-a/object-b",
    ]);
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: "event-a",
        status: "PROCESSING",
        processingAt: expect.any(Date),
        payload: expect.objectContaining({
          equals: expect.objectContaining({ ticketId: "ticket-a" }),
        }),
      }),
      data: expect.objectContaining({ status: OutboxEventStatus.PROCESSED, lastError: null }),
    });
  });

  it("keeps a failed event retryable without losing its object list", async () => {
    const prisma = cleanupPrisma();
    const storage = { deleteObject: vi.fn().mockRejectedValueOnce(new Error("storage offline")) };
    const service = new TicketAttachmentCleanupService(prisma as never, storage as never);

    await expect(service.process("event-a")).resolves.toBe(false);

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: "event-a",
        status: "PROCESSING",
        processingAt: expect.any(Date),
        payload: expect.objectContaining({
          equals: expect.objectContaining({ ticketId: "ticket-a" }),
        }),
      }),
      data: expect.objectContaining({
        status: OutboxEventStatus.FAILED,
        lastError: "storage offline",
      }),
    });
  });

  it("recovers a stale processing lease before scanning pending work", async () => {
    const prisma = cleanupPrisma();
    prisma.outboxEvent.findMany.mockResolvedValue([]);
    const service = new TicketAttachmentCleanupService(prisma as never, {} as never);

    await expect(service.processPending()).resolves.toEqual({ scanned: 0, processed: 0 });

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: OutboxEventStatus.PROCESSING }),
        data: expect.objectContaining({ status: OutboxEventStatus.FAILED, processingAt: null }),
      }),
    );
  });
});

function cleanupPrisma() {
  const event = {
    id: "event-a",
    tenantId: "tenant-a",
    status: "PROCESSING",
    processingAt: new Date(),
    payload: {
      ticketId: "ticket-a",
      objectKeys: [
        "tenants/tenant-a/tickets/ticket-a/object-a",
        "tenants/tenant-a/tickets/ticket-a/object-b",
      ],
    },
  };
  return {
    outboxEvent: {
      updateMany: vi.fn().mockImplementation(async ({ data }) => {
        if (data.processingAt) event.processingAt = data.processingAt;
        return { count: 1 };
      }),
      findUnique: vi.fn().mockImplementation(async () => event),
      update: vi.fn(),
      findMany: vi.fn(),
    },
  };
}
