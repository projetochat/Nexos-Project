import "reflect-metadata";
import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../conversations/department-routing-configuration.participant", () => ({
  saveDepartmentRoutingConfiguration: vi.fn(),
}));
import { saveDepartmentRoutingConfiguration } from "../conversations/department-routing-configuration.participant";
import { DirectoryDepartmentsService } from "./directory-departments.service";
import { ValidationPipe } from "@nestjs/common";
import { CreateDepartmentDto } from "./dto/create-department.dto";
const current = { tenantId: "tenant-a", membershipId: "actor" };
const routing = { mode: "sequential" as const, onlineOnly: true, participantIds: [], version: 0 };
function fixture(inactive = false) {
  const department = {
    id: "department-a",
    tenantId: "tenant-a",
    name: "Comercial",
    active: true,
    connections: [],
    createdAt: new Date("2026-11-18T12:00:00Z"),
    updatedAt: new Date("2026-11-18T12:00:00Z"),
  };
  const tx = {
    $queryRaw: vi
      .fn()
      .mockImplementation(async (sql) =>
        sql.strings.join("?").startsWith("SELECT version")
          ? inactive
            ? [{ version: 7 }]
            : []
          : [{ id: "tenant-a" }],
      ),
    department: {
      findMany: vi.fn().mockResolvedValue(inactive ? [{ ...department, active: false }] : []),
      create: vi.fn().mockResolvedValue(department),
      update: vi.fn().mockResolvedValue(department),
    },
    messagingConnection: { count: vi.fn().mockResolvedValue(0) },
    departmentConnection: { deleteMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (callback) => callback(tx)) };
  const entitlements = { assertTenantOperational: vi.fn(), assertFeature: vi.fn() };
  return {
    tx,
    prisma,
    entitlements,
    service: new DirectoryDepartmentsService(prisma as never, entitlements as never),
  };
}
beforeEach(() =>
  vi
    .mocked(saveDepartmentRoutingConfiguration)
    .mockReset()
    .mockResolvedValue({ ...routing, version: 1 }),
);
describe("department initial routing", () => {
  it("saves the department and routing using the same transaction", async () => {
    const f = fixture();
    await f.service.create({ name: "Comercial", connectionIds: [], routing }, current as never);
    expect(f.prisma.$transaction).toHaveBeenCalledOnce();
    expect(f.entitlements.assertFeature).toHaveBeenCalledWith("tenant-a", "chat");
    expect(saveDepartmentRoutingConfiguration).toHaveBeenCalledWith(
      f.tx,
      "tenant-a",
      "department-a",
      "actor",
      routing,
    );
    expect(f.tx.department.create.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(saveDepartmentRoutingConfiguration).mock.invocationCallOrder[0],
    );
  });
  it("propagates routing failure from inside the creation transaction", async () => {
    const f = fixture();
    vi.mocked(saveDepartmentRoutingConfiguration).mockRejectedValueOnce(new Error("AUDIT_FAILED"));
    await expect(
      f.service.create({ name: "Comercial", connectionIds: [], routing }, current as never),
    ).rejects.toThrow("AUDIT_FAILED");
    expect(f.prisma.$transaction).toHaveBeenCalledOnce();
    expect(saveDepartmentRoutingConfiguration).toHaveBeenCalledWith(
      f.tx,
      "tenant-a",
      "department-a",
      "actor",
      routing,
    );
  });
  it("does not manufacture or overwrite routing when the creation draft was untouched", async () => {
    const f = fixture();
    await f.service.create({ name: "Comercial", connectionIds: [] }, current as never);
    expect(saveDepartmentRoutingConfiguration).not.toHaveBeenCalled();
  });
  it("uses the existing locked revision when creation reactivates an inactive name", async () => {
    const f = fixture(true);
    await f.service.create({ name: "Comercial", connectionIds: [], routing }, current as never);
    expect(f.tx.department.create).not.toHaveBeenCalled();
    expect(saveDepartmentRoutingConfiguration).toHaveBeenCalledWith(
      f.tx,
      "tenant-a",
      "department-a",
      "actor",
      { ...routing, version: 7 },
    );
  });
  it("rejects routing without Chat before any creation write", async () => {
    const f = fixture();
    f.entitlements.assertFeature.mockRejectedValueOnce(new Error("CHAT_DISABLED"));
    await expect(
      f.service.create({ name: "Comercial", connectionIds: [], routing }, current as never),
    ).rejects.toThrow("CHAT_DISABLED");
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("validates nested distribution fields on the creation endpoint", async () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const metadata = { type: "body" as const, metatype: CreateDepartmentDto };
    await expect(
      pipe.transform({ name: "Comercial", connectionIds: [], routing }, metadata),
    ).resolves.toMatchObject({ routing });
    await expect(
      pipe.transform(
        { name: "Comercial", connectionIds: [], routing: { ...routing, mode: "unknown" } },
        metadata,
      ),
    ).rejects.toThrow();
    await expect(
      pipe.transform(
        { name: "Comercial", connectionIds: [], routing: { ...routing, onlineOnly: "yes" } },
        metadata,
      ),
    ).rejects.toThrow();
  });
});
