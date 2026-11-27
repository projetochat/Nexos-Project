import { createHmac, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import { RealtimeEventBridgeController } from "./realtime-event-bridge.controller";
import { TicketEventBridgeController } from "../messaging/ticket-event-bridge.controller";

describe("independent realtime bridge shutdown", () => {
  it.each(["generic", "tickets"])(
    "drains admitted %s requests and rejects new work before reopening nonce Redis",
    async (kind) => {
      const secret = "synthetic-bridge-key-at-least-32-characters";
      const tenantId = randomUUID();
      const input =
        kind === "generic"
          ? {
              version: 1,
              eventId: randomUUID(),
              intent: {
                version: 1,
                tenantId,
                target: { tenantId },
                event: "authorization.updated",
                data: { tenantId },
              },
            }
          : {
              version: 1,
              eventId: randomUUID(),
              intent: {
                version: 1,
                method: "publishTicketCreated",
                input: { tenantId, ticketId: randomUUID() },
              },
            };
      let release!: (value: null) => void;
      const lookup = vi.fn(
        () =>
          new Promise<null>((resolve) => {
            release = resolve;
          }),
      );
      const db = { outboxEvent: { findFirst: lookup } };
      const config = new ConfigService({
        TRIXUS_REALTIME_BRIDGE_SECRET: secret,
        TRIXUS_TICKET_EVENT_BRIDGE_SECRET: secret,
      });
      const controller =
        kind === "generic"
          ? new RealtimeEventBridgeController(config, db as never, {} as never)
          : new TicketEventBridgeController(config, db as never, {} as never);
      const timestamp = String(Date.now()),
        nonce = randomUUID();
      const signature = createHmac("sha256", secret)
        .update(timestamp + "." + nonce + "." + JSON.stringify(input))
        .digest("hex");
      const work = controller.execute(input as never, timestamp, nonce, signature);
      const rejected = expect(work).rejects.toMatchObject({ status: 400 });
      expect(lookup).toHaveBeenCalledTimes(1);
      let closed = false;
      const closing = controller.onModuleDestroy().then(() => {
        closed = true;
      });
      await Promise.resolve();
      expect(closed).toBe(false);
      await expect(
        controller.execute(input as never, timestamp, randomUUID(), signature),
      ).rejects.toMatchObject({ status: 503 });
      expect(lookup).toHaveBeenCalledTimes(1);
      release(null);
      await Promise.all([closing, rejected]);
      expect(closed).toBe(true);
    },
  );
});
