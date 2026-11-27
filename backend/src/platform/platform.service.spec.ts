import { describe, expect, it, vi } from "vitest";
import { compare } from "bcryptjs";
import { PlatformService } from "./platform.service";
import { Prisma } from "../generated/prisma";

describe("PlatformService health", () => {
  it("reports Redis-backed queues as degraded without failing the control plane", async () => {
    const service = new PlatformService(
      { $queryRaw: vi.fn().mockResolvedValue([{ ok: 1 }]) } as never,
      {} as never,
      {} as never,
      { get: vi.fn().mockReturnValue("true") } as never,
      { health: vi.fn().mockResolvedValue({ ok: false, configured: true }) } as never,
      {
        enabled: vi.fn().mockReturnValue(true),
        health: vi.fn().mockResolvedValue({ ok: false, configured: true }),
      } as never,
      { health: vi.fn().mockReturnValue({ status: "degraded", adapter: "memory" }) } as never,
      { provider: "local" } as never,
      {} as never,
    );

    await expect(service.health()).resolves.toMatchObject({
      ok: true,
      database: "up",
      redis: "down",
      outboundQueue: { status: "down", configured: true },
      campaignQueue: { status: "down", configured: true },
      workers: { outbound: "configured", campaign: "configured" },
      realtime: { status: "degraded", adapter: "memory" },
      storage: { status: "up", provider: "local" },
      campaignScheduler: "configured",
    });
  });

  it("creates another subscription when the client already has one in progress", async () => {
    const subscription = {
      id: "subscription-1",
      tenantId: null,
      planId: "plan-1",
      status: "REGISTERING",
    };
    const offeredPlan = {
      id: "plan-1",
      status: "ACTIVE",
      version: 0,
      updatedAt: new Date("2026-10-28T00:00:00Z"),
      priceCents: 29999,
      limits: {},
      features: {},
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      plan: { findUnique: vi.fn().mockResolvedValue(offeredPlan) },
      $executeRaw: vi.fn().mockResolvedValue(1),
      customerCommercialProfile: {
        findUnique: vi.fn().mockResolvedValue({
          id: "client-1",
          tenantId: "tenant-1",
          status: "ACTIVE",
        }),
      },
      tenant: { update: vi.fn().mockResolvedValue({ id: "tenant-1" }) },
      tenantSubscription: {
        findFirst: vi.fn().mockResolvedValue({ id: "subscription-existing" }),
        create: vi.fn().mockResolvedValue(subscription),
      },
      subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
      subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    };
    canonicalLinkFixture(tx);
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = new PlatformService(
      prisma as never,
      audit as never,
      {} as never,
      { get: () => undefined } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(
      service as unknown as { activePlanOrThrow: PlatformService["activePlanOrThrow"] },
      "activePlanOrThrow",
    ).mockResolvedValue(offeredPlan as never);
    vi.spyOn(service, "settings").mockResolvedValue({
      defaultTrialDays: 14,
      defaultSubscriptionPeriodDays: 30,
      defaultCurrency: "BRL",
    } as never);
    vi.spyOn(service, "subscriptionDetail").mockResolvedValue(subscription as never);

    await expect(
      service.createClientSubscription(
        "client-1",
        {
          planId: "plan-1",
          startsAt: "2026-09-29T00:00:00.000Z",
          indefinite: true,
          monthlyValueCents: 29999,
          reason: "Primeiro teste",
        },
        {
          userId: "platform-admin",
          tenantId: "",
          membershipId: "",
          roleId: "",
          roleKey: "platform_admin",
          platformRole: "ADMIN",
          context: "platform",
        },
      ),
    ).resolves.toEqual(subscription);

    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.tenantSubscription.findFirst).not.toHaveBeenCalled();
    expect(tx.tenantSubscription.create).toHaveBeenCalledOnce();
    expect(tx.tenantSubscription.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: null, status: "REGISTERING" }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "client.subscription.created",
        targetId: "subscription-1",
      }),
    );
  });

  it("releases an invoice without requiring a paid amount", async () => {
    const existing = {
      id: "invoice-1",
      tenantId: null,
      subscriptionId: "subscription-1",
      status: "OPEN",
      subtotalCents: 30000,
      discountCents: 0,
      totalCents: 30000,
      paidCents: 0,
      released: false,
      releasedAt: null,
      paidAt: null,
      dueAt: new Date("2026-10-10T12:00:00.000Z"),
      referenceDate: new Date("2026-09-29T12:00:00.000Z"),
      reference: "09/2026",
      couponCode: null,
      notes: null,
    };
    const tx = {
      invoice: {
        update: vi.fn().mockResolvedValue({ ...existing, status: "RELEASED", released: true }),
      },
      tenantSubscription: { update: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      invoice: { findUnique: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = new PlatformService(
      prisma as never,
      audit as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.updateInvoice("invoice-1", { released: true }, actor()),
    ).resolves.toMatchObject({ status: "RELEASED", released: true, paidCents: 0 });
    expect(tx.invoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paidCents: 0,
          released: true,
          status: "RELEASED",
          paidAt: null,
        }),
      }),
    );
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription-1" },
      data: { status: "FINANCE_RELEASED" },
    });
  });

  it("cancels a subscription by deleting its tenant and preserving the platform record", async () => {
    const existing = {
      id: "subscription-1",
      tenantId: "tenant-1",
      planId: "plan-1",
      status: "ACTIVE",
      tenant: { id: "tenant-1" },
    };
    const updated = { ...existing, tenantId: null, status: "CANCELLED" };
    const tx = {
      platformSetting: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ value: { tenantId: "c467de38-04b9-4f88-b643-2264b6062fae" } }),
      },
      $queryRaw: vi
        .fn()
        .mockImplementation(async (sql) =>
          sql.strings?.join("").includes("delete_tenant_with_exclusive_logins")
            ? [{ result: { tenantId: "tenant-1", deletedUserIds: [] } }]
            : [{ history: true, deliveries: true, occurrences: true, present: 0 }],
        ),
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenantSubscription: {
        findUnique: vi.fn().mockResolvedValue(existing),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue(updated),
      },
      tenant: { delete: vi.fn().mockResolvedValue({ id: "tenant-1" }) },
      subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
      subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      tenantSubscription: { findUnique: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = platformService(prisma, audit);

    await expect(
      service.cancelSubscription("subscription-1", { reason: "Contrato encerrado" }, actor()),
    ).resolves.toEqual(updated);

    expect(tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription-1" },
      data: expect.objectContaining({ tenantId: null, status: "CANCELLED" }),
    });
    expect(
      tx.$queryRaw.mock.calls.some(
        ([sql]) =>
          sql.strings?.join("").includes("delete_tenant_with_exclusive_logins") &&
          sql.values[0] === "tenant-1",
      ),
    ).toBe(true);
    expect(tx.subscriptionHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant-1",
        previousStatus: "ACTIVE",
        nextStatus: "CANCELLED",
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "subscription.cancelled",
        metadata: { deletedTenantId: "tenant-1" },
      }),
    );
    expect(audit.record.mock.calls[0]?.[0]).not.toHaveProperty("tenantId");
  });

  it("reactivates a suspended subscription using the existing tenant", async () => {
    const existing = {
      id: "subscription-1",
      tenantId: "tenant-1",
      planId: "plan-1",
      status: "SUSPENDED",
      client: { id: "client-1" },
      plan: { id: "plan-1" },
      invoices: [],
    };
    const detail = { ...existing, status: "ACTIVE" };
    const tx = {
      tenantSubscription: { update: vi.fn().mockResolvedValue(detail) },
      tenant: { update: vi.fn().mockResolvedValue({ id: "tenant-1", status: "ACTIVE" }) },
      subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
      subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    };
    canonicalLinkFixture(tx);
    Object.assign(tx, { $executeRaw: vi.fn() });
    const prisma = {
      tenantSubscription: { findUnique: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = platformService(prisma, audit);
    vi.spyOn(service, "subscriptionDetail").mockResolvedValue(detail as never);

    await expect(service.activateSubscription("subscription-1", actor())).resolves.toEqual(detail);
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription-1" },
      data: { status: "ACTIVE", suspensionReason: null },
    });
    expect(tx.tenant.update).toHaveBeenCalledWith({
      where: { id: "tenant-1" },
      data: expect.objectContaining({
        status: "ACTIVE",
        suspendedAt: null,
        suspensionReason: null,
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "tenant-1", action: "subscription.reactivated" }),
    );
  });

  it("reactivates a cancelled subscription by provisioning a new tenant from zero", async () => {
    const existing = {
      id: "subscription-1",
      tenantId: null,
      clientId: "client-1",
      planId: "plan-1",
      status: "CANCELLED",
      cancelledAt: new Date("2026-10-08T12:00:00.000Z"),
      cancelAtPeriodEnd: false,
      suspensionReason: null,
      limitsSnapshot: { maxUsers: 3, maxConnections: 1 },
      client: {
        id: "client-1",
        name: "Empresa Teste",
        customer: { name: "Empresa Teste", document: "12345678000190" },
        responsibleName: "Ana Admin",
        responsibleEmail: "ANA@example.com",
        document: "12345678000190",
        status: "ACTIVE",
      },
      plan: { id: "plan-1" },
      invoices: [],
    };
    const createdTenant = { id: "tenant-1", name: "Empresa Teste", slug: "empresa-teste" };
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      customerCommercialProfile: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      tenant: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(createdTenant),
      },
      department: {
        upsert: vi.fn().mockResolvedValue({ id: "tenant-1:atendimento" }),
      },
      permission: { upsert: vi.fn().mockResolvedValue({}) },
      role: {
        upsert: vi.fn().mockImplementation(({ create }) => Promise.resolve({ id: create.id })),
      },
      rolePermission: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => ({ id: "admin-user-1", ...data })),
      },
      tenantMembership: { create: vi.fn().mockResolvedValue({ id: "membership-1" }) },
      userInvitation: { create: vi.fn().mockResolvedValue({ id: "invitation-1" }) },
      tenantSubscription: {
        findUnique: vi.fn().mockResolvedValue(existing),
        update: vi.fn().mockResolvedValue({}),
      },
      invoice: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
      subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    };
    canonicalLinkFixture(tx);
    const prisma = {
      tenantSubscription: { findUnique: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const email = {
      assertInvitationDeliveryReady: vi.fn(),
      sendTenantAdministratorInvitation: vi.fn().mockResolvedValue({ delivered: true }),
    };
    const service = platformService(prisma, audit, email);
    vi.spyOn(service, "subscriptionDetail").mockResolvedValue({ id: "subscription-1" } as never);

    await expect(service.activateSubscription("subscription-1", actor())).resolves.toEqual({
      id: "subscription-1",
    });

    const administratorInsert = tx.$executeRaw.mock.calls
      .map(([query]) => query as { sql: string; values: unknown[] })
      .find((query) => query.sql?.includes("INSERT INTO users"));
    expect(administratorInsert).toBeDefined();
    expect(administratorInsert!.values).toEqual([
      expect.stringMatching(/^[a-f0-9-]{36}$/),
      "ana@example.com",
      expect.any(String),
    ]);
    expect(administratorInsert!.sql).toContain("'ACTIVE'");
    expect(administratorInsert!.sql).not.toContain('"platformRole"');
    await expect(compare("Trixus@2026", String(administratorInsert!.values[2]))).resolves.toBe(
      true,
    );
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.userInvitation.create).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true } }),
    );
    expect(tx.tenantMembership.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant-1",
        userId: administratorInsert!.values[0],
        roleId: "tenant-1:tenant_admin",
        presentationName: "Ana Admin",
      }),
    });
    expect(tx.userInvitation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-1",
          email: "ana@example.com",
          roleId: "tenant-1:tenant_admin",
          tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    );
    expect(email.assertInvitationDeliveryReady).not.toHaveBeenCalled();
    expect(email.sendTenantAdministratorInvitation).not.toHaveBeenCalled();
    expect(tx.customerCommercialProfile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "client-1" },
        include: expect.objectContaining({ customer: expect.any(Object) }),
      }),
    );
    expect(tx.customerCommercialProfile.update).not.toHaveBeenCalled();
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription-1" },
      data: expect.objectContaining({
        tenantId: "tenant-1",
        status: "ACTIVE",
        cancelledAt: null,
        cancelAtPeriodEnd: false,
      }),
    });
    expect(tx.subscriptionHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        previousStatus: "CANCELLED",
        nextStatus: "ACTIVE",
        reason: "subscription.reactivated_from_cancellation",
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "subscription.reactivated",
        tenantId: "tenant-1",
        metadata: expect.objectContaining({ recreatedFromCancellation: true }),
      }),
    );
    const linkedAccounts = tx.tenantMembership.create.mock.calls.length;
    const publishedAudits = audit.record.mock.calls.length;
    for (const code of ["23505", "42501"]) {
      const failure = new Prisma.PrismaClientKnownRequestError("Synthetic insert failure", {
        code: "P2010",
        clientVersion: "test",
        meta: { code },
      });
      tx.$executeRaw.mockImplementation(async (query) => {
        if ((query as { sql?: string }).sql?.includes("INSERT INTO users")) throw failure;
        return 1;
      });
      const attempt = service.activateSubscription("subscription-1", actor());
      if (code === "23505")
        await expect(attempt).rejects.toMatchObject({
          status: 409,
          message:
            "O e-mail do administrador já pertence a outro usuário. Informe um e-mail exclusivo.",
        });
      else await expect(attempt).rejects.toBe(failure);
      expect(tx.tenantMembership.create).toHaveBeenCalledTimes(linkedAccounts);
      expect(audit.record).toHaveBeenCalledTimes(publishedAudits);
    }
  });

  it("creates a distinct tenant for another subscription and links the existing administrator", async () => {
    const existing = {
      id: "subscription-2",
      tenantId: null,
      clientId: "client-1",
      planId: "plan-2",
      status: "FINANCE_RELEASED",
      limitsSnapshot: { maxUsers: 8, maxConnections: 3 },
      client: {
        id: "client-1",
        name: "Empresa Teste",
        customer: { name: "Empresa Teste", document: "12345678000190" },
        responsibleName: "Ana Admin",
        responsibleEmail: "ana@example.com",
        document: "12345678000190",
        status: "ACTIVE",
      },
      plan: { id: "plan-2" },
      invoices: [{ id: "invoice-2", status: "RELEASED", released: true }],
    };
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenantSubscription: {
        findUnique: vi.fn().mockResolvedValue(existing),
        update: vi.fn().mockResolvedValue({}),
      },
      tenant: {
        findUnique: vi.fn().mockResolvedValueOnce({ id: "tenant-1" }).mockResolvedValueOnce(null),
        create: vi.fn().mockImplementation(({ data }) => ({ id: "tenant-2", ...data })),
      },
      department: {
        upsert: vi.fn().mockResolvedValue({ id: "tenant-2:atendimento" }),
      },
      permission: { upsert: vi.fn().mockResolvedValue({}) },
      role: {
        upsert: vi.fn().mockImplementation(({ create }) => Promise.resolve({ id: create.id })),
      },
      rolePermission: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: "admin-user-1",
          status: "ACTIVE",
          platformRole: "USER",
          memberships: [
            {
              tenant: {
                subscriptions: [{ clientId: "client-1" }],
              },
            },
          ],
        }),
        create: vi.fn(),
      },
      tenantMembership: { create: vi.fn().mockResolvedValue({ id: "membership-2" }) },
      userInvitation: { create: vi.fn() },
      invoice: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
      subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    };
    canonicalLinkFixture(tx);
    const prisma = {
      tenantSubscription: { findUnique: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const email = {
      assertInvitationDeliveryReady: vi.fn(),
      sendTenantAdministratorInvitation: vi.fn(),
    };
    const service = platformService(prisma, audit, email);
    vi.spyOn(service, "subscriptionDetail").mockResolvedValue({ id: "subscription-2" } as never);

    await expect(service.activateSubscription("subscription-2", actor())).resolves.toEqual({
      id: "subscription-2",
    });

    expect(tx.tenant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          slug: "empresa-teste-2",
          maxUsers: 8,
          maxConnections: 3,
        }),
      }),
    );
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription-2" },
      data: { tenantId: "tenant-2", status: "ACTIVE" },
    });
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({
      where: { subscriptionId: "subscription-2" },
      data: { tenantId: "tenant-2" },
    });
    expect(tx.tenantMembership.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant-2",
        userId: "admin-user-1",
        roleId: "tenant-2:tenant_admin",
      }),
    });
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.userInvitation.create).not.toHaveBeenCalled();
    expect(email.sendTenantAdministratorInvitation).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-2",
        metadata: {
          administratorProvisioning: "existing_user_linked",
          passwordChangeRequired: false,
        },
      }),
    );
  });

  it("synchronizes tenant administrator credentials atomically without exposing the password", async () => {
    const userUpdate = vi.fn().mockResolvedValue({});
    const membershipUpdate = vi.fn().mockResolvedValue({});
    const tenantUpdate = vi.fn().mockResolvedValue({
      responsibleName: "Novo Responsável",
      responsibleEmail: "novo@example.com",
    });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: "tenant-1",
          status: "ACTIVE",
          responsibleName: "Responsável Antigo",
          responsibleEmail: "antigo@example.com",
          users: [
            {
              id: "membership-1",
              userId: "user-1",
              user: {
                memberships: [{ tenantId: "tenant-1", status: "ACTIVE" }],
              },
            },
          ],
        }),
        update: tenantUpdate,
      },
      user: { findUnique: vi.fn().mockResolvedValue(null), update: userUpdate },
      tenantMembership: { update: membershipUpdate },
      passwordResetToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      authSession: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      platformAuditLog: { create: auditCreate },
    };
    originalAdministratorFixture(tx);
    const tenantWithOriginal = await tx.tenant.findUnique();
    tenantWithOriginal.users.unshift({
      id: "delegated-membership",
      userId: "delegated-user",
      user: { memberships: [{ tenantId: "tenant-1", status: "ACTIVE" }] },
    });
    (
      tx as typeof tx & { platformSetting: { findUnique: ReturnType<typeof vi.fn> } }
    ).platformSetting.findUnique.mockResolvedValue({
      value: { version: 1, tenantId: "tenant-1", membershipId: "membership-1", userId: "user-1" },
    });

    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    const result = await service.updateTenantAdministratorCredentials(
      "tenant-1",
      {
        responsibleName: "  Novo Responsável  ",
        responsibleEmail: "NOVO@example.com",
        newPassword: "ci-only-password",
      },
      actor(),
    );

    expect(userUpdate.mock.calls[0]?.[0].where).toEqual({ id: "user-1" });
    const userData = userUpdate.mock.calls[0]?.[0].data;
    expect(userData).toMatchObject({ email: "novo@example.com" });
    expect(userData).not.toHaveProperty("name");
    await expect(compare("ci-only-password", userData.passwordHash)).resolves.toBe(true);
    expect(membershipUpdate).toHaveBeenCalledWith({
      where: { id: "membership-1" },
      data: { presentationName: "Novo Responsável" },
    });
    expect(tenantUpdate).toHaveBeenCalledWith({
      where: { id: "tenant-1" },
      data: expect.objectContaining({
        responsibleName: "Novo Responsável",
        responsibleEmail: "novo@example.com",
        technicalEmail: "novo@example.com",
        authRevokedAt: expect.any(Date),
      }),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "tenant.administrator_credentials.updated",
        metadataJson: expect.objectContaining({ passwordChanged: true }),
      }),
    });
    expect(result).toEqual(
      expect.objectContaining({
        ok: true,
        responsibleName: "Novo Responsável",
        responsibleEmail: "novo@example.com",
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      maxWait: 10_000,
      timeout: 30_000,
    });
    expect(JSON.stringify(result)).not.toContain("ci-only-password");
    expect(JSON.stringify(result)).not.toContain("passwordHash");
  });

  it("rejects credential changes for an administrator shared with another tenant", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: "tenant-1",
          status: "ACTIVE",
          responsibleName: "Responsável",
          responsibleEmail: "responsavel@example.com",
          users: [
            {
              id: "membership-1",
              userId: "user-1",
              user: {
                memberships: [
                  { tenantId: "tenant-1", status: "ACTIVE" },
                  { tenantId: "tenant-2", status: "ACTIVE" },
                ],
              },
            },
          ],
        }),
      },
      user: { findUnique: vi.fn(), update: vi.fn() },
    };
    originalAdministratorFixture(tx);
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(
      service.updateTenantAdministratorCredentials(
        "tenant-1",
        {
          responsibleName: "Responsável",
          responsibleEmail: "responsavel@example.com",
        },
        actor(),
      ),
    ).rejects.toThrow("O administrador está vinculado a outra empresa");
    expect(tx.user.findUnique).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("rejects credential management when the tenant is not active", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: "tenant-1",
          status: "TERMINATED",
          users: [],
        }),
      },
      user: { update: vi.fn() },
    };
    originalAdministratorFixture(tx);
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(
      service.updateTenantAdministratorCredentials(
        "tenant-1",
        {
          responsibleName: "Responsável",
          responsibleEmail: "responsavel@example.com",
        },
        actor(),
      ),
    ).rejects.toThrow("só podem ser gerenciadas em uma Tenant ativa");
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("provisions the administrator when a legacy tenant only has a pending invitation", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: "tenant-1",
          status: "ACTIVE",
          responsibleName: "Responsável antigo",
          responsibleEmail: "antigo@example.com",
          users: [],
        }),
        update: vi.fn().mockResolvedValue({
          responsibleName: "Natã Rabelo",
          responsibleEmail: "nata.rabelo@gmail.com",
        }),
      },
      role: { findFirst: vi.fn().mockResolvedValue({ id: "role-admin" }) },
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => ({ id: "user-admin", ...data })),
      },
      tenantMembership: {
        create: vi.fn().mockResolvedValue({ id: "membership-admin" }),
      },
      userInvitation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({ id: "required-password-marker" }),
      },
      platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    originalAdministratorFixture(tx);
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(
      service.updateTenantAdministratorCredentials(
        "tenant-1",
        {
          responsibleName: "Natã Rabelo",
          responsibleEmail: "nata.rabelo@gmail.com",
          newPassword: "ci-only-password",
        },
        actor(),
      ),
    ).resolves.toMatchObject({ ok: true, responsibleEmail: "nata.rabelo@gmail.com" });

    const createdUser = tx.user.create.mock.calls[0]?.[0].data;
    await expect(compare("ci-only-password", createdUser.passwordHash)).resolves.toBe(true);
    expect(tx.tenantMembership.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-admin",
        roleId: "role-admin",
      }),
    });
    expect(tx.userInvitation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "REVOKED" }) }),
    );
    expect(tx.userInvitation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "nata.rabelo@gmail.com",
          roleId: "role-admin",
        }),
      }),
    );
  });

  it("does not fall back to the known temporary password in invitation-only mode", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: "tenant-1",
          status: "ACTIVE",
          responsibleName: "Responsável",
          responsibleEmail: "responsavel@example.com",
          users: [],
        }),
      },
      user: { findUnique: vi.fn(), create: vi.fn() },
    };
    originalAdministratorFixture(tx);
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = new PlatformService(
      prisma as never,
      { record: vi.fn() } as never,
      {} as never,
      {
        get: vi.fn((name: string) =>
          name === "TENANT_ADMIN_PROVISIONING_MODE" ? "invitation_email" : undefined,
        ),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.updateTenantAdministratorCredentials(
        "tenant-1",
        {
          responsibleName: "Responsável",
          responsibleEmail: "responsavel@example.com",
        },
        actor(),
      ),
    ).rejects.toThrow("Informe uma senha inicial ou utilize o fluxo de convite");
    expect(tx.user.findUnique).not.toHaveBeenCalled();
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it("selects only safe user fields when returning tenant details", async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: "tenant-1",
      name: "Tenant",
      slug: "tenant",
      status: "ACTIVE",
      createdAt: new Date("2026-09-30T12:00:00.000Z"),
      updatedAt: new Date("2026-09-30T12:00:00.000Z"),
      subscriptions: [],
      users: [
        {
          id: "membership-1",
          user: { id: "user-1", email: "admin@example.com", name: "Admin" },
        },
      ],
      customerCommercialProfile: null,
    });
    const service = new PlatformService(
      { tenant: { findUnique } } as never,
      {} as never,
      { getUsage: vi.fn().mockResolvedValue({}) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.tenantDetail("tenant-1");
    const userSelect = findUnique.mock.calls[0]?.[0].include.users.select.user.select;
    expect(userSelect).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(result)).not.toContain("passwordHash");
  });

  it("does not generate finance for a cancelled subscription", async () => {
    const prisma = {
      tenantSubscription: {
        findUnique: vi.fn().mockResolvedValue({
          id: "subscription-1",
          status: "CANCELLED",
          invoices: [],
          client: { id: "client-1" },
        }),
      },
      $transaction: vi.fn(),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.generateSubscriptionFinance("subscription-1", actor())).rejects.toThrow(
      "Financeiro não pode ser gerado no estado atual.",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("blocks changing a prospect to active while responsible contact data is missing", async () => {
    const prisma = {
      customerCommercialProfile: {
        findUnique: vi.fn().mockResolvedValue({
          id: "client-1",
          document: "00000000000000",
          responsibleName: "",
          responsibleEmail: "",
          status: "PROSPECTING",
        }),
        update: vi.fn(),
      },
    };
    Object.assign(prisma, { $transaction: vi.fn((cb) => cb(prisma)), $executeRaw: vi.fn() });
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.updateClient("client-1", { status: "ACTIVE" }, actor())).rejects.toThrow(
      "Informe o responsável e o e-mail para o acesso da tenant.",
    );
    expect(prisma.customerCommercialProfile.update).not.toHaveBeenCalled();
  });

  it("blocks changing a prospect to active with an invalid responsible e-mail", async () => {
    const prisma = {
      customerCommercialProfile: {
        findUnique: vi.fn().mockResolvedValue({
          id: "client-1",
          document: "00000000000000",
          responsibleName: "Responsável",
          responsibleEmail: "invalido",
          status: "PROSPECTING",
        }),
        update: vi.fn(),
      },
    };
    Object.assign(prisma, { $transaction: vi.fn((cb) => cb(prisma)), $executeRaw: vi.fn() });
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.updateClient("client-1", { status: "ACTIVE" }, actor())).rejects.toThrow(
      "Informe um e-mail válido para o responsável pelo acesso.",
    );
    expect(prisma.customerCommercialProfile.update).not.toHaveBeenCalled();
  });

  it("deletes and audits a client that has never been used by a subscription atomically", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      customerCommercialProfile: {
        findUnique: vi.fn().mockResolvedValue({
          id: "client-1",
          name: "Cliente novo",
          customer: { name: "Cliente novo", document: "00000000000000" },
          document: "00000000000000",
          status: "ACTIVE",
          tenantId: null,
          _count: { subscriptions: 0 },
        }),
        delete: vi.fn().mockResolvedValue({ id: "client-1" }),
      },
      platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.deleteClient("client-1", actor())).resolves.toEqual({
      id: "client-1",
      deleted: true,
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.customerCommercialProfile.delete).toHaveBeenCalledWith({ where: { id: "client-1" } });
    expect(tx.platformAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "platform_client.deleted",
          targetId: "client-1",
        }),
      }),
    );
  });

  it("preserves a client that has any subscription history", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      customerCommercialProfile: {
        findUnique: vi.fn().mockResolvedValue({
          id: "client-1",
          _count: { subscriptions: 1 },
        }),
        delete: vi.fn(),
      },
      platformAuditLog: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.deleteClient("client-1", actor())).rejects.toThrow(
      "O cliente possui assinaturas vinculadas e não pode ser excluído. Cancele-o para preservar o histórico.",
    );
    expect(tx.customerCommercialProfile.delete).not.toHaveBeenCalled();
    expect(tx.platformAuditLog.create).not.toHaveBeenCalled();
  });

  it("cancels a used client without deleting it and records the history atomically", async () => {
    const client = { id: "client-1", tenantId: "tenant-1", status: "CANCELLED" };
    const tx = {
      customerCommercialProfile: {
        findUnique: vi.fn().mockResolvedValue({ ...client, status: "ACTIVE" }),
        update: vi.fn().mockResolvedValue(client),
      },
      platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.cancelClient("client-1", actor())).resolves.toEqual(client);
    expect(tx.customerCommercialProfile.update).toHaveBeenCalledWith({
      where: { id: "client-1" },
      data: { status: "CANCELLED" },
    });
    expect(tx.customerCommercialProfile).not.toHaveProperty("delete");
    expect(tx.platformAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "platform_client.cancelled" }),
      }),
    );
  });

  it("deletes a plan that has never been used by a subscription", async () => {
    const prisma = {
      plan: {
        findUnique: vi.fn().mockResolvedValue({
          id: "plan-1",
          code: "PROMO",
          status: "ACTIVE",
          _count: { subscriptions: 0 },
        }),
        delete: vi.fn().mockResolvedValue({ id: "plan-1" }),
      },
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = platformService(prisma, audit);

    await expect(service.deletePlan("plan-1", actor())).resolves.toEqual({
      id: "plan-1",
      deleted: true,
    });
    expect(prisma.plan.delete).toHaveBeenCalledWith({ where: { id: "plan-1" } });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "plan.deleted", targetId: "plan-1" }),
    );
  });

  it("preserves a plan that has subscription history", async () => {
    const prisma = {
      plan: {
        findUnique: vi.fn().mockResolvedValue({
          id: "plan-1",
          code: "PROMO",
          status: "ACTIVE",
          _count: { subscriptions: 20 },
        }),
        delete: vi.fn(),
      },
    };
    const service = platformService(prisma, { record: vi.fn() });

    await expect(service.deletePlan("plan-1", actor())).rejects.toThrow(
      "O plano possui assinaturas vinculadas e não pode ser excluído. Desative-o para impedir novas utilizações.",
    );
    expect(prisma.plan.delete).not.toHaveBeenCalled();
  });

  it("deactivates only the used plan without changing subscriptions or tenants", async () => {
    const prisma = {
      plan: {
        findUnique: vi.fn().mockResolvedValue({ id: "plan-1", status: "ACTIVE" }),
        update: vi.fn().mockResolvedValue({ id: "plan-1", status: "INACTIVE" }),
      },
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = platformService(prisma, audit);

    await expect(service.deactivatePlan("plan-1", actor())).resolves.toMatchObject({
      id: "plan-1",
      status: "INACTIVE",
    });
    expect(prisma.plan.update).toHaveBeenCalledWith({
      where: { id: "plan-1" },
      data: { status: "INACTIVE" },
    });
    expect(Object.keys(prisma)).toEqual(["plan"]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "plan.deactivated", targetId: "plan-1" }),
    );
  });

  it("activates an inactive plan again without changing subscriptions or tenants", async () => {
    const prisma = {
      plan: {
        findUnique: vi.fn().mockResolvedValue({ id: "plan-1", status: "INACTIVE" }),
        update: vi.fn().mockResolvedValue({ id: "plan-1", status: "ACTIVE" }),
      },
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = platformService(prisma, audit);

    await expect(service.activatePlan("plan-1", actor())).resolves.toMatchObject({
      id: "plan-1",
      status: "ACTIVE",
    });
    expect(prisma.plan.update).toHaveBeenCalledWith({
      where: { id: "plan-1" },
      data: { status: "ACTIVE" },
    });
    expect(Object.keys(prisma)).toEqual(["plan"]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "plan.activated", targetId: "plan-1" }),
    );
  });

  it("generates the plan identifiers internally from its name", async () => {
    const prisma = {
      $transaction: vi.fn(
        async (callback: (client: unknown) => unknown): Promise<unknown> => callback(prisma),
      ),
      platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
      planVersion: { create: vi.fn().mockResolvedValue({}) },
      plan: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => ({ id: "generated-id", ...data })),
      },
    };
    const service = platformService(prisma, { record: vi.fn().mockResolvedValue(undefined) });

    await expect(
      service.createPlan(
        {
          name: "Plano Promocional",
          status: "ACTIVE",
          features: { chat: true, campaigns: false, tickets: true },
          limits: { maxUsers: 3, maxConnections: 1, maxCampaigns: 0 },
        },
        actor(),
      ),
    ).resolves.toMatchObject({ id: "generated-id", code: "plano_promocional" });
    expect(prisma.plan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ code: "plano_promocional", name: "Plano Promocional" }),
      }),
    );
  });

  it("rejects a multibyte administrator password above bcrypt's 72-byte limit before hashing", async () => {
    const transaction = vi.fn();
    const service = platformService({ $transaction: transaction }, { record: vi.fn() });

    await expect(
      service.updateTenantAdministratorCredentials(
        "tenant-1",
        {
          responsibleName: "Responsável",
          responsibleEmail: "responsavel@example.com",
          newPassword: "😀".repeat(19),
        },
        actor(),
      ),
    ).rejects.toThrow("72 bytes");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects an initial multibyte administrator password above 72 bytes before tenant work", async () => {
    const transaction = vi.fn();
    const service = platformService({ $transaction: transaction }, { record: vi.fn() });
    const planLookup = vi.spyOn(
      service as unknown as { activePlanOrThrow: PlatformService["activePlanOrThrow"] },
      "activePlanOrThrow",
    );

    await expect(
      service.createTenant(
        {
          name: "Empresa",
          slug: "empresa-teste",
          planId: "plan-1",
          admin: {
            name: "Administrador",
            email: "admin@example.com",
            password: "😀".repeat(19),
          },
        },
        actor(),
      ),
    ).rejects.toThrow("72 bytes");
    expect(planLookup).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});

function platformService(prisma: unknown, audit: unknown, email?: unknown) {
  return new PlatformService(
    prisma as never,
    audit as never,
    {} as never,
    { get: vi.fn().mockReturnValue(undefined) } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    email as never,
  );
}

function actor() {
  return {
    userId: "platform-admin",
    tenantId: "",
    membershipId: "",
    roleId: "",
    roleKey: "platform_admin",
    platformRole: "ADMIN" as const,
    context: "platform" as const,
  };
}

describe("Platform tenant deletion task dependencies", () => {
  function fixture(present = true) {
    const tx = {
      platformSetting: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ value: { tenantId: "c467de38-04b9-4f88-b643-2264b6062fae" } }),
      },
      $queryRaw: vi
        .fn()
        .mockImplementation(async (sql) =>
          sql.strings?.join("").includes("delete_tenant_with_exclusive_logins")
            ? [{ result: { tenantId: "tenant-a", deletedUserIds: [] } }]
            : sql.strings?.join("").includes("trixus_telemetry")
              ? [{ present: 0 }]
              : [{ history: present, deliveries: present, occurrences: present }],
        ),
      $executeRaw: vi.fn().mockResolvedValue(1),
      tenant: { delete: vi.fn().mockResolvedValue({ id: "tenant-a" }) },
    };
    const service = platformService({}, {});
    const remove = () =>
      (
        service as unknown as {
          deleteTenantDatabase(client: unknown, tenantId: string): Promise<void>;
        }
      ).deleteTenantDatabase(tx, "tenant-a");
    return { tx, remove };
  }

  it("protects the canonical root before task cleanup or identity deletion", async () => {
    const { tx } = fixture();
    const service = platformService({}, {});
    const remove = (
      service as unknown as {
        deleteTenantDatabase(client: unknown, tenantId: string): Promise<void>;
      }
    ).deleteTenantDatabase(tx, "c467de38-04b9-4f88-b643-2264b6062fae");
    await expect(remove).rejects.toMatchObject({
      response: { code: "ROOT_TENANT_DELETION_FORBIDDEN" },
    });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.tenant.delete).not.toHaveBeenCalled();
  });
  it("cleans only the selected tenant in foreign-key order before deleting it", async () => {
    const { tx, remove } = fixture();
    await remove();
    expect(tx.$executeRaw.mock.calls.map(([sql, tenantId]) => [sql.join("?"), tenantId])).toEqual([
      ['DELETE FROM "task_history" WHERE "tenantId" = ?', "tenant-a"],
      ['DELETE FROM "task_deliveries" WHERE "tenantId" = ?', "tenant-a"],
      ['DELETE FROM "task_occurrences" WHERE "tenantId" = ?', "tenant-a"],
    ]);
    expect(
      tx.$queryRaw.mock.calls.some(
        ([sql]) =>
          sql.strings?.join("").includes("delete_tenant_with_exclusive_logins") &&
          sql.values[0] === "tenant-a",
      ),
    ).toBe(true);
    expect(tx.$executeRaw.mock.invocationCallOrder[2]).toBeLessThan(
      tx.$queryRaw.mock.invocationCallOrder.at(-1)!,
    );
  });

  it("preserves pre-migration deletion without querying absent task tables", async () => {
    const { tx, remove } = fixture(false);
    await remove();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(
      tx.$queryRaw.mock.calls.filter(([sql]) =>
        sql.strings?.join("").includes("delete_tenant_with_exclusive_logins"),
      ),
    ).toHaveLength(1);
  });

  it("fails closed when the task schema is only partially migrated", async () => {
    const { tx, remove } = fixture();
    tx.$queryRaw.mockResolvedValueOnce([{ history: true, deliveries: false, occurrences: true }]);
    await expect(remove()).rejects.toMatchObject({ response: { code: "TASK_SCHEMA_INCOMPLETE" } });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.tenant.delete).not.toHaveBeenCalled();
  });

  it("propagates cleanup failure without attempting the tenant delete", async () => {
    const { tx, remove } = fixture();
    tx.$executeRaw.mockRejectedValueOnce(new Error("cleanup failed"));
    await expect(remove()).rejects.toThrow("cleanup failed");
    expect(tx.tenant.delete).not.toHaveBeenCalled();
  });
});

describe("Platform subscription contract preservation", () => {
  function fixture() {
    const existing = {
      id: "subscription-a",
      tenantId: "tenant-a",
      planId: "plan-a",
      status: "ACTIVE",
      updatedAt: new Date("2026-10-28T12:00:00Z"),
      revision: 0,
      limitsSnapshot: { maxUsers: 7, maxConnections: 2 },
      featuresSnapshot: { chat: false, campaigns: true },
      plan: {
        id: "plan-a",
        status: "ACTIVE",
        version: 0,
        updatedAt: new Date("2026-10-28T00:00:00Z"),
        limits: { maxUsers: 20, maxConnections: 5 },
        features: { chat: true, campaigns: false },
      },
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      plan: { findUnique: vi.fn().mockResolvedValue(existing.plan) },
      tenantSubscription: {
        findUnique: vi.fn().mockResolvedValue(existing),
        update: vi.fn(async ({ data }) => ({
          ...existing,
          ...data,
          revision: existing.revision + 1,
          status: data.status ?? existing.status,
        })),
      },
      tenant: { update: vi.fn().mockResolvedValue({}) },
      subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
      subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      tenantSubscription: { findUnique: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = platformService(prisma, { record: vi.fn() });
    const nextPlan = vi.spyOn(
      service as unknown as { activePlanOrThrow: PlatformService["activePlanOrThrow"] },
      "activePlanOrThrow",
    );
    const downgrade = vi
      .spyOn(
        service as unknown as { assertDowngradeAllowed: PlatformService["assertDowngradeAllowed"] },
        "assertDowngradeAllowed",
      )
      .mockResolvedValue(undefined as never);
    return { service, tx, existing, nextPlan, downgrade };
  }

  it.each([undefined, "plan-a"])(
    "preserves sold resources when editing notes with planId=%s",
    async (planId) => {
      const { service, tx, existing, nextPlan, downgrade } = fixture();
      const updated = await service.updateSubscription(
        existing.id,
        { planId, notes: "Contract note" },
        actor(),
      );
      expect(updated.limitsSnapshot).toEqual(existing.limitsSnapshot);
      expect(updated.featuresSnapshot).toEqual(existing.featuresSnapshot);
      const data = tx.tenantSubscription.update.mock.calls[0][0].data;
      expect(data).not.toHaveProperty("limitsSnapshot");
      expect(data).not.toHaveProperty("featuresSnapshot");
      expect(tx.tenant.update).toHaveBeenCalledWith({
        where: { id: "tenant-a" },
        data: { status: "ACTIVE", maxUsers: 7, maxConnections: 2 },
      });
      expect(nextPlan).not.toHaveBeenCalled();
      expect(downgrade).not.toHaveBeenCalled();
      expect(tx.subscriptionHistory.create).toHaveBeenCalledOnce();
      expect(tx.subscriptionRevision.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ subscriptionId: existing.id, number: 1 }),
        }),
      );
    },
  );

  it("replaces snapshots only on an actual plan change, after checking usage", async () => {
    const { service, tx, nextPlan, downgrade } = fixture();
    const offeredPlan = {
      id: "plan-b",
      status: "ACTIVE",
      version: 0,
      updatedAt: new Date("2026-10-28T00:00:00Z"),
      limits: { maxUsers: 10, maxConnections: 3 },
      features: { chat: true },
    };
    nextPlan.mockResolvedValue(offeredPlan as never);
    tx.plan.findUnique.mockResolvedValueOnce(offeredPlan);
    await service.updateSubscription(
      "subscription-a",
      { planId: "plan-b", reason: "Approved change", confirmContractChange: true },
      actor(),
    );
    expect(downgrade).toHaveBeenCalledWith(
      "tenant-a",
      { maxUsers: 10, maxConnections: 3 },
      undefined,
      tx,
    );
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          planId: "plan-b",
          limitsSnapshot: expect.objectContaining({ maxUsers: 10 }),
          featuresSnapshot: expect.objectContaining({ chat: true }),
        }),
      }),
    );
    expect(tx.subscriptionHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          previousPlanId: "plan-a",
          nextPlanId: "plan-b",
          reason: "Approved change",
        }),
      }),
    );
  });

  it("rejects a plan reduction before any contract or history write", async () => {
    const { service, tx, nextPlan, downgrade } = fixture();
    nextPlan.mockResolvedValue({ id: "plan-b", limits: {}, features: {} } as never);
    downgrade.mockRejectedValue(new Error("usage exceeds limit") as never);
    await expect(
      service.updateSubscription(
        "subscription-a",
        { planId: "plan-b", reason: "Approved change", confirmContractChange: true },
        actor(),
      ),
    ).rejects.toThrow("usage exceeds limit");
    expect(tx.tenantSubscription.update).not.toHaveBeenCalled();
    expect(tx.subscriptionHistory.create).not.toHaveBeenCalled();
  });

  it("does not suspend or reactivate the tenant when marking the contract past due", async () => {
    const { service, tx } = fixture();
    await service.updateSubscription("subscription-a", { status: "PAST_DUE" }, actor());
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PAST_DUE" }) }),
    );
    expect(tx.tenant.update.mock.calls[0][0].data.status).toBeUndefined();
  });
  it("requires explicit confirmation and a reason before changing contracted resources", async () => {
    const { service, tx, nextPlan } = fixture();
    await expect(
      service.updateSubscription("subscription-a", { planId: "plan-b", reason: "change" }, actor()),
    ).rejects.toThrow("Confirme");
    await expect(
      service.updateSubscription(
        "subscription-a",
        { planId: "plan-b", confirmContractChange: true },
        actor(),
      ),
    ).rejects.toThrow("Confirme");
    expect(nextPlan).not.toHaveBeenCalled();
    expect(tx.tenantSubscription.update).not.toHaveBeenCalled();
  });
  it("rejects stale contract edits before writing revision or history", async () => {
    const { service, tx, existing } = fixture();
    tx.tenantSubscription.findUnique.mockResolvedValueOnce({
      ...existing,
      updatedAt: new Date("2026-10-29T12:00:00Z"),
    });
    await expect(
      service.updateSubscription(existing.id, { notes: "late edit" }, actor()),
    ).rejects.toThrow("Atualize");
    expect(tx.tenantSubscription.update).not.toHaveBeenCalled();
    expect(tx.subscriptionRevision.create).not.toHaveBeenCalled();
    expect(tx.subscriptionHistory.create).not.toHaveBeenCalled();
  });
});

describe("Commercial version compatibility", () => {
  it("rejects deletion of a plan with preserved versions using a clear conflict", async () => {
    const prisma = {
      plan: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: "p", _count: { subscriptions: 0, versions: 1 } }),
        delete: vi.fn(),
      },
    };
    await expect(platformService(prisma, {}).deletePlan("p", actor())).rejects.toThrow(
      "versões comerciais preservadas",
    );
    expect(prisma.plan.delete).not.toHaveBeenCalled();
  });
  it("does not allow a future plan to be newly contracted", async () => {
    const service = platformService(
      {
        plan: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ id: "p", effectiveAt: new Date("9999-01-01T00:00:00Z") }),
        },
      },
      {},
    );
    await expect(
      (service as unknown as { activePlanOrThrow(id: string): Promise<unknown> }).activePlanOrThrow(
        "p",
      ),
    ).rejects.toMatchObject({ response: { code: "PLAN_NOT_EFFECTIVE" } });
  });
  it("refuses a plan changed between selection and transaction instead of mixing versions", async () => {
    const old = {
      id: "p",
      status: "ACTIVE",
      version: 1,
      updatedAt: new Date("2026-10-28T00:00:00Z"),
    };
    const tx = {
      $queryRaw: vi.fn(),
      plan: { findUnique: vi.fn().mockResolvedValue({ ...old, version: 2 }) },
      planVersion: { findUnique: vi.fn() },
    };
    const service = platformService({}, {});
    await expect(
      (
        service as unknown as { contractFields(tx: unknown, plan: unknown): Promise<unknown> }
      ).contractFields(tx, old),
    ).rejects.toThrow("plano foi alterado");
    expect(tx.planVersion.findUnique).not.toHaveBeenCalled();
  });
  it("records plan creation audit in the same transaction as the version", async () => {
    const tx = {
      plan: { create: vi.fn().mockImplementation(({ data }) => ({ id: "p", ...data })) },
      planVersion: { create: vi.fn() },
      platformAuditLog: { create: vi.fn().mockRejectedValue(new Error("audit failed")) },
    };
    const prisma = {
      plan: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const outsideAudit = { record: vi.fn() };
    await expect(
      platformService(prisma, outsideAudit).createPlan(
        { name: "Plan", features: {}, limits: {} },
        actor(),
      ),
    ).rejects.toThrow("audit failed");
    expect(tx.planVersion.create).toHaveBeenCalledOnce();
    expect(outsideAudit.record).not.toHaveBeenCalled();
  });
});

function canonicalLinkFixture(tx: object) {
  const root = "22222222-2222-4222-8222-222222222222";
  const customer = {
    id: "canonical-customer",
    name: "Empresa Teste",
    status: "ACTIVE",
    archivedAt: null,
    personType: "LEGAL",
    document: "12345678000190",
    city: "Goiânia",
    state: "GO",
  };
  type Profile = {
    id: string;
    status: string;
    customer?: Partial<typeof customer>;
    customerTenantId?: string;
    customerId?: string;
  };
  const object = tx as {
    platformSetting?: { findUnique: ReturnType<typeof vi.fn> };
    customerCommercialProfile?: {
      findUnique: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<Profile | null>>>;
    };
  };
  object.platformSetting = { findUnique: vi.fn().mockResolvedValue({ value: { tenantId: root } }) };
  if (!object.customerCommercialProfile)
    object.customerCommercialProfile = {
      findUnique: vi.fn().mockResolvedValue({
        id: "client-1",
        status: "ACTIVE",
        customerTenantId: root,
        customerId: customer.id,
        customer,
      }),
    };
  else {
    const original = object.customerCommercialProfile.findUnique.getMockImplementation();
    object.customerCommercialProfile.findUnique.mockImplementation(async (...args: unknown[]) => {
      const row = original ? await original(...args) : { id: "client-1", status: "ACTIVE" };
      return row
        ? {
            ...row,
            customerTenantId: root,
            customerId: customer.id,
            customer: { ...customer, ...row.customer },
          }
        : row;
    });
  }
}

type OriginalFixtureMember = { id: string; userId: string; user: Record<string, unknown> };
type OriginalFixtureTransaction = {
  tenant: { findUnique: () => Promise<{ id: string; users: OriginalFixtureMember[] }> };
  $queryRaw?: ReturnType<typeof vi.fn>;
  platformSetting?: { findUnique: ReturnType<typeof vi.fn> };
  tenantMembership?: { findMany?: ReturnType<typeof vi.fn>; findFirst?: ReturnType<typeof vi.fn> };
};
function originalAdministratorFixture(tx: OriginalFixtureTransaction) {
  const originalRows = async () => {
    const tenant = await tx.tenant.findUnique();
    return tenant.users.map((member: OriginalFixtureMember) => ({
      ...member,
      tenantId: tenant.id,
      status: "ACTIVE",
      role: { key: "tenant_admin", active: true },
      user: { ...member.user, status: "ACTIVE" },
    }));
  };
  tx.$queryRaw ??= vi.fn().mockResolvedValue([]);
  tx.platformSetting = { findUnique: vi.fn().mockResolvedValue(null) };
  tx.tenantMembership ??= {};
  tx.tenantMembership.findMany = vi.fn(originalRows);
  tx.tenantMembership.findFirst = vi.fn(
    async ({ where }: { where: { id?: string; userId?: string } }) =>
      (await originalRows()).find(
        (member: OriginalFixtureMember) => member.id === where.id && member.userId === where.userId,
      ),
  );
}
