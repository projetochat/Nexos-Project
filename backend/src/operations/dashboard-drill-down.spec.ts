import { describe, expect, it, vi } from "vitest";
import { OperationsService } from "./operations.service";
function fixture() {
  const prisma = {
    tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: "America/Sao_Paulo" }) },
    conversation: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
  };
  const service = new OperationsService(prisma as never, {} as never);
  const current = {
    tenantId: "tenant-a",
    membershipId: "self",
    roleKey: "agent",
    connectionIds: ["allowed-instance"],
    chatDepartmentIds: ["allowed-department"],
    permissions: [],
  };
  return { prisma, service, current };
}
describe("dashboard drill-down", () => {
  it("intersects segment with tenant and current access scopes instead of overriding filters", async () => {
    const { prisma, service, current } = fixture();
    await service.dashboardDrillDown(current as never, {
      groupBy: "department",
      segment: "other-department",
      departmentId: "selected-department",
      period: "today",
    });
    const where = prisma.conversation.findMany.mock.calls[0][0].where;
    expect(where.AND[0]).toMatchObject({
      tenantId: "tenant-a",
      departmentId: "selected-department",
    });
    expect(where.AND[0].AND).toEqual(
      expect.arrayContaining([
        { connectionId: { in: ["allowed-instance"] } },
        { departmentId: { in: ["allowed-department"] } },
      ]),
    );
    expect(where.AND[2]).toMatchObject({ departmentId: "other-department" });
    expect(where.AND[1].createdAt).toBeDefined();
  });
  it("preserves the existing all-current semantics for in-service status only", async () => {
    const { prisma, service, current } = fixture();
    await service.dashboardDrillDown(current as never, {
      groupBy: "status",
      segment: "EM_ANDAMENTO",
      period: "today",
    });
    expect(prisma.conversation.findMany.mock.calls[0][0].where.AND[1]).toEqual({});
  });
  it("rejects unknown groups before loading records", async () => {
    const { prisma, service, current } = fixture();
    await expect(
      service.dashboardDrillDown(current as never, { groupBy: "arbitrary", segment: "x" }),
    ).rejects.toThrow("Detalhamento indisponível");
    expect(prisma.conversation.findMany).not.toHaveBeenCalled();
  });
});
it("includes tag conversations without an active department while retaining tenant, period and grants", async () => {
  const { prisma, service, current } = fixture();
  await service.dashboardDrillDown(current as never, {
    groupBy: "tag",
    segment: "tag-a",
    period: "today",
  });
  const clauses = prisma.conversation.findMany.mock.calls[0][0].where.AND;
  expect(clauses[2]).toEqual({
    contact: { tags: { some: { tagId: "tag-a", tag: { archivedAt: null } } } },
  });
  expect(clauses[0]).toMatchObject({
    tenantId: "tenant-a",
    AND: expect.arrayContaining([{ departmentId: { in: ["allowed-department"] } }]),
  });
  expect(clauses[1].createdAt).toBeDefined();
});
it("does not discard a customer's conversations because their department is missing or inactive", async () => {
  const { prisma, service, current } = fixture();
  await service.dashboardDrillDown(current as never, {
    groupBy: "customer",
    segment: "customer-a",
    period: "today",
  });
  const clauses = prisma.conversation.findMany.mock.calls[0][0].where.AND;
  expect(clauses[2]).toEqual({ contact: { customerId: "customer-a" } });
  expect(clauses[0]).toMatchObject({ tenantId: "tenant-a" });
  expect(clauses[1].createdAt).toBeDefined();
});
it.each([
  ["department", "departmentId"],
  ["agent", "assignedMembershipId"],
  ["connection", "connectionId"],
])(
  "includes the unlinked %s category without removing access restrictions",
  async (groupBy, key) => {
    const { prisma, service, current } = fixture();
    await service.dashboardDrillDown(current as never, {
      groupBy,
      segment: "__none__",
      period: "today",
    });
    const clauses = prisma.conversation.findMany.mock.calls[0][0].where.AND;
    expect(clauses[2]).toEqual({ [key]: null });
    expect(clauses[0]).toMatchObject({
      tenantId: "tenant-a",
      AND: expect.arrayContaining([{ departmentId: { in: ["allowed-department"] } }]),
    });
    expect(clauses[1].createdAt).toBeDefined();
  },
);
it("orders the entire paginated detail by protocol ascending with unnumbered conversations last", async () => {
  const { prisma, service, current } = fixture();
  await service.dashboardDrillDown(current as never, {
    groupBy: "agent",
    segment: "agent-a",
    period: "today",
    page: 2,
    pageSize: 25,
  });
  expect(prisma.conversation.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      orderBy: [{ protocol: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      skip: 25,
      take: 25,
    }),
  );
});

it.each(["ativas", "standby", "fila", "leads"])(
  "details current %s queue with the same access boundaries",
  async (segment) => {
    const { prisma, service, current } = fixture();
    await service.dashboardDrillDown(current as never, {
      groupBy: "queue",
      segment,
      period: "today",
    });
    const clauses = prisma.conversation.findMany.mock.calls[0][0].where.AND;
    expect(clauses[0]).toMatchObject({
      tenantId: "tenant-a",
      AND: expect.arrayContaining([{ connectionId: { in: ["allowed-instance"] } }]),
    });
    expect(clauses[1]).toEqual({});
    expect(clauses[2]).not.toEqual({});
  },
);
it("bounds closed queue detail by the selected closing period", async () => {
  const { prisma, service, current } = fixture();
  await service.dashboardDrillDown(current as never, {
    groupBy: "queue",
    segment: "fechadas",
    period: "today",
  });
  const clauses = prisma.conversation.findMany.mock.calls[0][0].where.AND;
  expect(clauses[2]).toEqual({ status: "FECHADA" });
  expect(JSON.stringify(clauses[1])).toContain("closedAt");
});
it("rejects an unsupported queue instead of broadening the detail", async () => {
  const { prisma, service, current } = fixture();
  await expect(
    service.dashboardDrillDown(current as never, { groupBy: "queue", segment: "anything" }),
  ).rejects.toThrow("Fila inválida");
  expect(prisma.conversation.findMany).not.toHaveBeenCalled();
});
