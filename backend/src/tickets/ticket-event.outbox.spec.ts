import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { TicketEventOutbox } from "./ticket-event.outbox";
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const event = {
    id: "event-a",
    tenantId: "tenant-a",
    status: "PENDING",
    processingAt: null as Date | null,
    attempts: 0,
    payload: {
      version: 1,
      method: "publishTicketUpdated",
      input: { tenantId: "tenant-a", ticketId: "ticket-a" },
    },
  };
  const db = {
    outboxEvent: {
      updateMany: vi.fn().mockImplementation(async ({ where, data }) => {
        if (where.processingAt && where.processingAt !== event.processingAt) return { count: 0 };
        Object.assign(event, {
          ...data,
          ...(data.attempts ? { attempts: event.attempts + 1 } : {}),
        });
        return { count: 1 };
      }),
      findUniqueOrThrow: vi.fn().mockImplementation(async () => ({ ...event })),
    },
  };
  return {
    event,
    db,
    service: new TicketEventOutbox(
      db as never,
      new ConfigService({
        TRIXUS_TICKET_EVENT_OUTBOX_ENABLED: "true",
        TRIXUS_TICKET_EVENT_BRIDGE_URL: "http://127.0.0.1:1234",
        TRIXUS_TICKET_EVENT_BRIDGE_SECRET: "synthetic-bridge-key-32-bytes-minimum",
      }),
    ),
  };
}
describe("durable Ticket realtime lease", () => {
  it("never acknowledges a successor lease when an old request completes late", async () => {
    const { event, service } = fixture();
    let complete!: (value: unknown) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => new Promise((resolve) => (complete = resolve))),
    );
    const first = service.deliver(event.id);
    await vi.waitFor(() => expect(complete).toBeTypeOf("function"));
    const successor = new Date(Date.now() + 1000);
    event.processingAt = successor;
    event.status = "PROCESSING";
    complete({ ok: true, json: async () => ({ accepted: true }) });
    expect(await first).toBe(false);
    expect(event.processingAt).toBe(successor);
    expect(event.status).toBe("PROCESSING");
  });
  it("never marks a successor failed when an old request rejects late", async () => {
    const { event, service } = fixture();
    let fail!: (error: Error) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => new Promise((_, reject) => (fail = reject))),
    );
    const first = service.deliver(event.id);
    await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
    const successor = new Date(Date.now() + 1000);
    event.processingAt = successor;
    event.status = "PROCESSING";
    fail(Error("old connection lost"));
    expect(await first).toBe(false);
    expect(event.processingAt).toBe(successor);
    expect(event.status).toBe("PROCESSING");
  });
});
