import { describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import {
  ticketCreateCommand,
  readTicketCreateReceipt,
  recordTicketCreateReceipt,
} from "./ticket-create-command";
const actor = {
  tenantId: "t-a",
  userId: "u-a",
  membershipId: "m-a",
  portalAccessId: "p-a",
} as never;
const dto = {
  idempotencyKey: "797b947b-bba0-4446-9654-5295b8c084bf",
  title: "Título",
  descriptionHtml: "<p>Texto</p>",
};
describe("durable ticket creation command", () => {
  it("keeps legacy requests compatible and scopes a canonical fingerprint to the chosen actor/binding", () => {
    expect(ticketCreateCommand({ title: "Título", descriptionHtml: "Texto" }, actor)).toBeNull();
    const command = ticketCreateCommand(dto, actor)!;
    expect(
      ticketCreateCommand(
        {
          descriptionHtml: dto.descriptionHtml,
          title: dto.title,
          idempotencyKey: dto.idempotencyKey,
        },
        actor,
      ),
    ).toEqual(command);
    for (const change of [
      { membershipId: "other" },
      { portalAccessId: "other" },
      { userId: "other" },
    ]) {
      expect(
        ticketCreateCommand(dto, { ...(actor as object), ...change } as never)?.fingerprint,
      ).not.toEqual(command.fingerprint);
    }
    expect(command.aggregateId).toBe(`tickets:create:${dto.idempotencyKey}`);
  });
  it("returns a persisted result and refuses altered payloads or corrupt receipts", async () => {
    const command = ticketCreateCommand(dto, actor)!;
    const findUnique = vi.fn().mockResolvedValue(null);
    const create = vi.fn();
    const db = { outboxEvent: { findUnique, create } } as never;
    expect(await readTicketCreateReceipt(db, command)).toBeNull();
    findUnique.mockResolvedValue({
      payload: { fingerprint: command.fingerprint, ticketId: "ticket-a" },
    });
    expect(await readTicketCreateReceipt(db, command)).toBe("ticket-a");
    await expect(
      readTicketCreateReceipt(db, { ...command, fingerprint: "changed" }),
    ).rejects.toBeInstanceOf(ConflictException);
    findUnique.mockResolvedValue({ payload: null });
    await expect(readTicketCreateReceipt(db, command)).rejects.toBeInstanceOf(ConflictException);
    await recordTicketCreateReceipt(db, command, "ticket-a");
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "t-a",
        status: "PROCESSED",
        aggregateId: command.aggregateId,
        payload: {
          fingerprint: command.fingerprint,
          actorFingerprint: command.actorFingerprint,
          ticketId: "ticket-a",
        },
      }),
    });
  });
});
