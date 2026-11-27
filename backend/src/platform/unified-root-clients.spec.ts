import { describe, it, expect, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { UnifiedRootClientsService } from "./unified-root-clients.service";
import {
  lockRootClientRegistration,
  refreshRootClientRegistration,
} from "./root-client-registration.participant";
import { CustomerRegistryService } from "../crm/customer-registry.service";
import { PlatformService } from "./platform.service";
const root = "22222222-2222-4222-8222-222222222222",
  customerId = "33333333-3333-4333-8333-333333333333";
const actor = {
  userId: "actor",
  tenantId: root,
  membershipId: "membership",
  platformRole: "USER",
} as never;
const payload = {
  customerId,
  responsibleName: "Responsável do acesso",
  responsibleEmail: "access@example.test",
  status: "ACTIVE" as const,
};
function fixture() {
  const customer = {
    id: customerId,
    name: "Cliente Geral",
    document: "12.345.678/0001-90",
    personType: "LEGAL",
    status: "ACTIVE",
    archivedAt: null,
    city: "Goiânia",
    state: "GO",
    country: "Brasil",
    cityId: null,
    notes: "Cadastro único",
    email: "general@example.test",
    responsibleContactName: "Contato Geral",
    commercialProfile: null,
  };
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([]),
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({
        role: { key: "agent", active: true, permissions: [{ permissionId: "contacts.read" }] },
      }),
    },
    customer: {
      findFirst: vi.fn().mockResolvedValue(customer),
      findMany: vi.fn().mockResolvedValue([customer]),
      count: vi.fn().mockResolvedValue(1),
    },
    customerCommercialProfile: {
      create: vi.fn(async ({ data }) => ({ id: "commercial", ...data, customer })),
      findUnique: vi.fn().mockResolvedValue(null),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
    },
    platformAuditLog: { create: vi.fn() },
  };
  const db = {
    ...tx,
    $transaction: vi.fn(async (x) => (typeof x === "function" ? x(tx) : Promise.all(x))),
  };
  const service = new UnifiedRootClientsService(
    db as never,
    new ConfigService({ TRIXUS_ROOT_TENANT_ID: root }),
  );
  return { tx, db, service, customer };
}
describe("D-022 canonical root client registration", () => {
  it("allows missing CNPJ when changing a prospect relationship to active", async () => {
    const f = fixture();
    f.customer.document = "";
    Object.assign(f.tx.customerCommercialProfile, {
      findUnique: vi.fn().mockResolvedValue({
        id: "commercial",
        status: "PROSPECTING",
        customerTenantId: root,
        customerId,
        customer: f.customer,
        responsibleName: "Access",
        responsibleEmail: "access@example.test",
      }),
      update: vi.fn().mockResolvedValue({ id: "commercial", tenantId: null, status: "ACTIVE" }),
    });
    const svc = new PlatformService(
      f.db as never,
      {} as never,
      {} as never,
      new ConfigService({ TRIXUS_ROOT_TENANT_ID: root }),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      svc.updateClient("commercial", { status: "ACTIVE" }, actor),
    ).resolves.toMatchObject({ status: "ACTIVE" });
    expect(f.tx.customerCommercialProfile.update).toHaveBeenCalled();
  });

  it("creates only commercial extension and exact root link, taking common data from selected Customer", async () => {
    const f = fixture();
    const result = await f.service.register(payload, actor);
    expect(result.name).toBe("Cliente Geral");
    expect(result.responsibleEmail).toBe("access@example.test");
    expect(f.tx.customerCommercialProfile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          customerTenantId: root,
          customerId,
          responsibleName: payload.responsibleName,
          responsibleEmail: payload.responsibleEmail,
          status: "ACTIVE",
          registeredAt: expect.any(Date),
          linkedByUserId: "actor",
        },
      }),
    );
    const written = f.tx.customerCommercialProfile.create.mock.calls[0][0].data;
    expect(written).not.toHaveProperty("name");
    expect(written).not.toHaveProperty("document");
    expect(written).not.toHaveProperty("notes");
    expect(f.tx.platformAuditLog.create).toHaveBeenCalledOnce();
    expect(f.tx.customer).not.toHaveProperty("create");
  });
  it("requires explicit UUID instead of independent or inferred customer creation", async () => {
    const f = fixture();
    await expect(
      f.service.register({ ...payload, customerId: undefined } as never, actor),
    ).rejects.toThrow("Selecione");
    expect(f.tx.customer.findFirst).not.toHaveBeenCalled();
  });
  it("rejects a customer from another tenant, archived or cancelled via exact root lookup", async () => {
    const f = fixture();
    f.tx.customer.findFirst.mockResolvedValue(null as never);
    await expect(f.service.register(payload, actor)).rejects.toThrow("não disponível");
    expect(f.tx.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: customerId, tenantId: root, archivedAt: null, status: { not: "CANCELLED" } },
      }),
    );
    expect(f.tx.customerCommercialProfile.create).not.toHaveBeenCalled();
  });
  it("rejects a non-root session without searching customer data", async () => {
    const f = fixture();
    await expect(
      f.service.options({}, { ...(actor as object), tenantId: customerId } as never),
    ).rejects.toThrow("raiz registrada");
    expect(f.tx.customer.findMany).not.toHaveBeenCalled();
  });
  it("Central grants do not replace active membership and contacts.read for selection or direct enrollment", async () => {
    for (const operation of ["options", "register"] as const) {
      const f = fixture();
      f.tx.tenantMembership.findFirst.mockResolvedValue({
        role: { key: "agent", active: true, permissions: [] },
      } as never);
      await expect(
        operation === "options" ? f.service.options({}, actor) : f.service.register(payload, actor),
      ).rejects.toThrow("leitura de Clientes");
      expect(f.tx.customer.findMany).not.toHaveBeenCalled();
      expect(f.tx.customer.findFirst).not.toHaveBeenCalled();
    }
  });
  it.each(["PHYSICAL", "incomplete"])(
    "allows physical customers and missing documents: %s",
    async (kind) => {
      const f = fixture();
      if (kind === "PHYSICAL") f.customer.personType = "PHYSICAL";
      else f.customer.document = "";
      await expect(f.service.register(payload, actor)).resolves.toBeDefined();
      expect(f.tx.customerCommercialProfile.create).toHaveBeenCalled();
    },
  );
  it("permits a prospect without CNPJ or administrative recipient and does not invent credentials", async () => {
    const f = fixture();
    f.customer.document = "";
    const result = await f.service.register({ customerId, status: "PROSPECTING" }, actor);
    expect(result).toMatchObject({
      document: "",
      responsibleName: "",
      responsibleEmail: "",
      status: "PROSPECTING",
    });
  });
  it("a retry reuses the exact relationship without mutating its recipient or creating a second one", async () => {
    const f = fixture();
    f.customer.commercialProfile = { id: "commercial", customerTenantId: root } as never;
    f.tx.customerCommercialProfile.findUnique.mockResolvedValue({
      id: "commercial",
      ...payload,
      customerTenantId: root,
      customer: f.customer,
    } as never);
    await expect(f.service.register(payload, actor)).resolves.toMatchObject({ id: "commercial" });
    expect(f.tx.customerCommercialProfile.create).not.toHaveBeenCalled();
    await expect(
      f.service.register({ ...payload, responsibleEmail: "different@example.test" }, actor),
    ).rejects.toThrow("já existe");
  });
  it("rejects a legacy unlinked or former-root relation before new operations", async () => {
    const f = fixture();
    f.tx.customerCommercialProfile.findUnique.mockResolvedValue(null as never);
    await expect(f.service.assertLinked(f.tx as never, "commercial")).rejects.toThrow("Associe");
    f.tx.customerCommercialProfile.findUnique.mockResolvedValue({
      customerTenantId: customerId,
      customer: f.customer,
    });
    await expect(f.service.assertLinked(f.tx as never, "commercial")).rejects.toThrow("Associe");
  });
  it("root lock precedes observing absence, and duplicate validation excludes recipient, lifecycle and histories", async () => {
    const calls: string[] = [];
    const queries: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async (q) => {
        queries.push(q.strings.join("?"));
        calls.push("lookup");
        return [];
      }),
      $executeRaw: vi.fn(async (q) => {
        calls.push(q.strings.join("?"));
        return 1;
      }),
    };
    await expect(lockRootClientRegistration(tx as never, root, customerId)).resolves.toBe(false);
    expect(calls[0]).toContain("pg_advisory_xact_lock");
    expect(calls[1]).toBe("lookup");
    await refreshRootClientRegistration(tx as never, root, customerId);
    const sql = queries.at(-1)!;
    expect(sql).toContain('c."tenantId"=p."customerTenantId"');
    expect(sql).not.toMatch(
      /responsibleEmail|responsibleName|tenant_subscriptions|invoices|password|SET status/,
    );
  });
  it("archive of a linked General customer is rejected before contacts are detached", async () => {
    const tx = {
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn(async (q) =>
        q.strings.join("").includes("SELECT id FROM")
          ? [{ id: "link" }]
          : [{ value: { tenantId: root } }],
      ),
      contact: { updateMany: vi.fn() },
      customer: { update: vi.fn() },
    };
    const db = {
      $transaction: vi.fn((cb) => cb(tx)),
      customer: { findFirst: vi.fn().mockResolvedValue({ id: customerId }) },
    };
    const svc = new CustomerRegistryService(db as never, {} as never);
    await expect(svc.deleteCustomer(customerId, actor)).rejects.toThrow("vinculado à Central");
    expect(tx.contact.updateMany).not.toHaveBeenCalled();
    expect(tx.customer.update).not.toHaveBeenCalled();
  });
  it("General edits and uniqueness-check failures share the same transaction, without forwarding contact email", async () => {
    const f = fixture();
    f.tx.$queryRaw.mockImplementation(async (q) =>
      q.strings.join("").includes("SELECT id FROM")
        ? [{ id: "link" }]
        : q.strings.join("").includes("GROUP BY")
          ? []
          : [{ value: { tenantId: root } }],
    );
    Object.assign(f.tx.customer, {
      update: vi.fn().mockResolvedValue({ ...f.customer, email: "new-general@example.test" }),
    });
    f.db.customer.findFirst.mockResolvedValueOnce(f.customer).mockResolvedValueOnce(null as never);
    const svc = new CustomerRegistryService(f.db as never, {} as never);
    vi.spyOn(svc, "serializeCustomer").mockReturnValue({} as never);
    const query = f.tx.$queryRaw.getMockImplementation()!;
    f.tx.$queryRaw.mockImplementation(async (q) => {
      if (q.strings.join("").includes("GROUP BY")) throw Error("UNIQUENESS_CHECK_FAILED");
      return query(q);
    });
    await expect(
      svc.updateCustomer(customerId, { email: "new-general@example.test" }, actor),
    ).rejects.toThrow("UNIQUENESS_CHECK_FAILED");
    expect(f.tx.customer.update).toHaveBeenCalled();
    expect(f.tx.customerCommercialProfile.update).not.toHaveBeenCalled();
  });
  it("Central cannot edit canonical fields even through the legacy PATCH endpoint", async () => {
    const db = { $transaction: vi.fn() };
    const svc = new PlatformService(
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
    await expect(svc.updateClient("commercial", { name: "Override" }, actor)).rejects.toThrow(
      "Cadastros → Geral",
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
