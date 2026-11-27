import { describe, expect, it, vi } from "vitest";
import { OperationsMetricsService } from "./operations-metrics.service";

describe("dashboard instance metrics", () => {
  it("uses the tenant membership presentation name in conversations by attendant", async () => {
    const prisma = {
      conversation: {
        groupBy: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ assignedMembershipId: "membership-a", _count: { _all: 2 } }])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([]),
      },
      message: { findMany: vi.fn().mockResolvedValue([]) },
      department: { findMany: vi.fn().mockResolvedValue([]) },
      tenantMembership: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "membership-a",
            presentationName: "Ana Atendente",
            user: { name: "ana@example.test" },
          },
        ]),
      },
      messagingConnection: { findMany: vi.fn().mockResolvedValue([]) },
      contact: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new OperationsMetricsService(prisma as never);

    const result = await service.chartData("tenant-a", {
      start: new Date("2026-09-01"),
      end: new Date("2026-10-01"),
    });

    expect(result.byAgent).toEqual([{ id: "membership-a", nome: "Ana Atendente", total: 2 }]);
  });

  it("intersects the requested instance with the profile scope in conversation, message and lead totals", async () => {
    const model = () => ({
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    });
    const prisma = {
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
      conversation: model(),
      message: model(),
      lead: model(),
      ticket: model(),
      customer: model(),
      contact: model(),
      department: model(),
      messagingConnection: model(),
    };
    const service = new OperationsMetricsService(prisma as never);
    await service.snapshot(
      "tenant-a",
      { start: new Date("2026-09-01"), end: new Date("2026-10-01") },
      { allowedConnectionIds: ["vocical"], connectionId: "other" },
    );
    for (const [args] of prisma.conversation.count.mock.calls) {
      expect(args.where.AND).toContainEqual({ connectionId: { in: ["vocical"] } });
      expect(args.where.connectionId).toBe("other");
    }
    for (const [args] of prisma.message.count.mock.calls) {
      expect(args.where.conversation.AND).toContainEqual({ connectionId: { in: ["vocical"] } });
    }
    for (const [args] of prisma.lead.count.mock.calls) {
      expect(args.where.AND).toContainEqual({
        conversation: { connectionId: { in: ["vocical"] } },
      });
    }
    expect(prisma.messagingConnection.count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: ["vocical"] } }) }),
    );
  });

  it("applies the selected period to the closed and total conversation counters", async () => {
    const model = () => ({
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    });
    const prisma = {
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
      conversation: model(),
      message: model(),
      lead: model(),
      ticket: model(),
      customer: model(),
      contact: model(),
      department: model(),
      messagingConnection: model(),
    };
    const service = new OperationsMetricsService(prisma as never);
    const range = { start: new Date("2026-09-01"), end: new Date("2026-10-01") };

    await service.snapshot("tenant-a", range);

    expect(prisma.conversation.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: "FECHADA",
        closedAt: { gte: range.start, lt: range.end },
        archivedAt: null,
      }),
    });
    expect(prisma.conversation.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        createdAt: { gte: range.start, lt: range.end },
        archivedAt: null,
      }),
    });
  });
});

it("counts tagged conversations independently of active departments, preserving the period and access scope", async () => {
  const groupBy = vi.fn(async ({ by, where }) =>
    by[0] === "contactId" && !where.department
      ? [{ contactId: "contact-a", _count: { _all: 4 } }]
      : [],
  );
  const prisma = {
    conversation: { groupBy },
    message: { findMany: vi.fn(async () => []) },
    department: { findMany: vi.fn(async () => []) },
    tenantMembership: { findMany: vi.fn(async () => []) },
    messagingConnection: { findMany: vi.fn(async () => []) },
    contact: {
      findMany: vi.fn(async () => [
        {
          id: "contact-a",
          customer: null,
          tags: [{ tag: { id: "tag-a", name: "VIP", color: "#123456" } }],
        },
      ]),
    },
  };
  const range = { start: new Date("2026-11-18T03:00:00Z"), end: new Date("2026-11-19T03:00:00Z") };
  const result = await new OperationsMetricsService(prisma as never).chartData("tenant-a", range, {
    allowedConnectionIds: ["connection-a"],
    allowedDepartmentIds: ["department-a"],
  });
  expect(result.byTag).toEqual([
    { id: "tag-a", nome: "VIP", cor: "#123456", total: 4, percentual: 100 },
  ]);
  const tagQuery = groupBy.mock.calls.find(
    ([args]) => args.by[0] === "contactId" && !args.where.department,
  )![0];
  expect(tagQuery.where).toMatchObject({
    tenantId: "tenant-a",
    createdAt: { gte: range.start, lt: range.end },
    archivedAt: null,
    AND: expect.arrayContaining([
      { connectionId: { in: ["connection-a"] } },
      { departmentId: { in: ["department-a"] } },
    ]),
  });
  expect(result.byCustomer).toEqual([]);
});
it("keeps the customer totals for contacts whose conversations have no active department", async () => {
  const groupBy = vi.fn(async ({ by, where }) =>
    by[0] === "contactId" && !where.department
      ? [
          { contactId: "a", _count: { _all: 1 } },
          { contactId: "b", _count: { _all: 1 } },
          { contactId: "c", _count: { _all: 2 } },
        ]
      : [],
  );
  const prisma = {
    conversation: { groupBy },
    message: { findMany: vi.fn(async () => []) },
    department: { findMany: vi.fn(async () => []) },
    tenantMembership: { findMany: vi.fn(async () => []) },
    messagingConnection: { findMany: vi.fn(async () => []) },
    contact: {
      findMany: vi.fn(async () => [
        { id: "a", customer: { id: "customer-a", name: "Cliente A", color: "#111111" }, tags: [] },
        { id: "b", customer: { id: "customer-b", name: "Cliente B", color: "#222222" }, tags: [] },
        { id: "c", customer: null, tags: [] },
      ]),
    },
  };
  const result = await new OperationsMetricsService(prisma as never).chartData("tenant-a", {
    start: new Date("2026-11-18"),
    end: new Date("2026-11-19"),
  });
  expect(result.byCustomer).toEqual([
    { id: "customer-a", nome: "Cliente A", cor: "#111111", total: 1 },
    { id: "customer-b", nome: "Cliente B", cor: "#222222", total: 1 },
  ]);
});
