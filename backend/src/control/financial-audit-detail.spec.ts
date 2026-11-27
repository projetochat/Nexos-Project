import { describe, expect, it, vi } from "vitest";
import { FinancialLedgerService } from "./financial-ledger.service";
import { PlatformService } from "../platform/platform.service";
const owner = "11111111-1111-4111-8111-111111111111";
const createdAt = new Date("2026-11-16T10:00:00Z");
const updatedAt = new Date("2026-11-17T10:00:00Z");
describe("financial audit identity", () => {
  it("returns persisted entry creation/edit dates and resolves only recorded actors", async () => {
    const findFirst = vi.fn().mockResolvedValue({
      id: "entry",
      createdAt,
      updatedAt,
      history: [
        { id: "edit", action: "UPDATED", actorUserId: "editor", createdAt: updatedAt },
        { id: "create", action: "CREATED", actorUserId: "creator", createdAt },
      ],
    });
    const findMany = vi.fn().mockResolvedValue([
      { id: "creator", name: "Creator" },
      { id: "editor", name: "Editor" },
    ]);
    const service = new FinancialLedgerService(
      { financialEntry: { findFirst }, user: { findMany } } as never,
      { get: () => owner } as never,
    );
    const result = await service.detail("entry", { tenantId: owner } as never);
    expect(findFirst.mock.calls[0][0].where).toEqual({ id: "entry", ownerTenantId: owner });
    expect(findMany.mock.calls[0][0].select).toEqual({ id: true, name: true });
    expect(result.audit).toEqual({
      createdAt,
      updatedAt,
      createdBy: "Creator",
      updatedBy: "Editor",
    });
    expect(result.history[0].actorName).toBe("Editor");
  });
  it("does not fabricate an identity for legacy records without history", async () => {
    const service = new FinancialLedgerService(
      {
        financialEntry: {
          findFirst: vi.fn().mockResolvedValue({ createdAt, updatedAt, history: [] }),
        },
        user: { findMany: vi.fn().mockResolvedValue([]) },
      } as never,
      { get: () => owner } as never,
    );
    expect((await service.detail("entry", { tenantId: owner } as never)).audit).toEqual({
      createdAt,
      updatedAt,
      createdBy: null,
      updatedBy: null,
    });
  });
  it("enriches invoice detail from its own audit and financial histories without snapshots", async () => {
    const db = {
      invoice: { findUnique: vi.fn().mockResolvedValue({ id: "invoice", createdAt, updatedAt }) },
      platformAuditLog: {
        findMany: vi.fn().mockResolvedValue([
          { id: "create", action: "invoice.created", createdAt, actor: { name: "Creator" } },
          {
            id: "status",
            action: "invoice.status.changed",
            createdAt: new Date("2026-11-17T11:00:00Z"),
            actor: { name: "Status editor" },
          },
        ]),
      },
      invoiceFinancialHistory: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: "edit", action: "UPDATED", createdAt: updatedAt, actorUserId: "editor" },
          ]),
      },
      user: { findMany: vi.fn().mockResolvedValue([{ id: "editor", name: "Editor" }]) },
    };
    const service = new PlatformService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const result = await service.invoiceDetail("invoice");
    expect(db.platformAuditLog.findMany.mock.calls[0][0].where).toMatchObject({
      targetType: "invoice",
      targetId: "invoice",
    });
    expect(db.invoiceFinancialHistory.findMany.mock.calls[0][0].where).toEqual({
      invoiceId: "invoice",
    });
    expect(result.audit).toEqual({
      createdAt,
      updatedAt,
      createdBy: "Creator",
      updatedBy: "Status editor",
    });
    expect(result.history.map((event) => event.action)).toEqual([
      "CREATED",
      "UPDATED",
      "STATUS_CHANGED",
    ]);
    expect(result.history[1]).toEqual({
      id: "edit",
      action: "UPDATED",
      createdAt: updatedAt,
      actorName: "Editor",
    });
  });
});
