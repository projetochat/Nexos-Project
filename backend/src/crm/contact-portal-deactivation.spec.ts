import { unexpectedDependency } from "../../test-support/unexpected-dependency";
import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CrmController } from "./crm.controller";

const current = {
  userId: "user-a",
  tenantId: "tenant-a",
  membershipId: "agent-membership",
  roleId: "role-agent",
  roleKey: "agent",
  platformRole: "USER",
  permissions: ["contacts.update"],
} satisfies AuthenticatedUser;

function contact(active: boolean) {
  return {
    id: "contact-a",
    tenantId: "tenant-a",
    customerId: "customer-a",
    departmentId: null,
    contactDepartmentId: null,
    contactProfileId: null,
    name: "Clara",
    phone: "+5562981147652",
    normalizedPhone: "5562981147652",
    email: "clara@example.test",
    avatarUrl: null,
    departmentName: null,
    companyRole: null,
    instance: null,
    instanceIds: [],
    customerBranchId: null,
    customerDepartmentId: null,
    customerAccessProfile: "COLLABORATOR",
    active,
    portalMembershipId: "portal-membership",
    portalAccessActive: active,
    archivedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    customer: null,
    customerBranch: null,
    customerDepartment: null,
    contactDepartment: null,
    contactProfile: null,
    customFieldValues: [],
    tags: [],
  };
}

function setup(initialActive: boolean) {
  const updated = contact(!initialActive);
  const prisma = {
    contact: {
      findFirst: vi.fn().mockResolvedValue(contact(initialActive)),
      update: vi.fn().mockResolvedValue(updated),
    },
    customerPortalAccess: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([{ id: "access-a" }, { id: "access-b" }]),
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    userInvitation: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tenantMembership: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    authSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(prisma)),
  };
  const realtime = { publishContactUpdated: vi.fn() };
  const controller = new CrmController(
    prisma as never,
    realtime as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    unexpectedDependency<ConstructorParameters<typeof CrmController>[6]>("CrmController.argument7"),
  );
  return { controller, prisma };
}

describe("portal de contato inativo", () => {
  it.each(["acesso ativo", "convite pendente"])(
    "bloqueia alteração de e-mail enquanto houver %s do portal",
    async () => {
      const { controller, prisma } = setup(true);
      prisma.customerPortalAccess.findFirst.mockResolvedValue({ id: "access-a" });

      await expect(
        controller.updateContact("contact-a", { email: "novo@example.test" }, current),
      ).rejects.toMatchObject({
        response: {
          code: "CONTACT_EMAIL_PORTAL_ACCESS_ACTIVE",
          message: "Revogue o acesso ao Portal do Cliente antes de alterar o e-mail deste contato.",
        },
      });

      expect(prisma.customerPortalAccess.findFirst).toHaveBeenCalledWith({
        where: {
          tenantId: "tenant-a",
          contactId: "contact-a",
          OR: [{ active: true }, { invitations: { some: { status: "PENDING" } } }],
        },
        select: { id: true },
      });
      expect(prisma.contact.update).not.toHaveBeenCalled();
    },
  );

  it("permite salvar o mesmo e-mail normalizado sem tratar como troca de identidade", async () => {
    const { controller, prisma } = setup(true);

    await controller.updateContact("contact-a", { email: " CLARA@EXAMPLE.TEST " }, current);

    expect(prisma.customerPortalAccess.findFirst).not.toHaveBeenCalled();
    expect(prisma.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: "clara@example.test" }) }),
    );
  });

  it("revoga convites, membership e sessões na mesma transação ao desativar", async () => {
    const { controller, prisma } = setup(true);

    await controller.updateContact("contact-a", { active: false }, current);

    expect(prisma.userInvitation.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        portalAccessId: { in: ["access-a", "access-b"] },
        status: "PENDING",
      },
      data: { status: "REVOKED", revokedAt: expect.any(Date) },
    });
    expect(prisma.customerPortalAccess.updateMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", id: { in: ["access-a", "access-b"] } },
      data: { active: false },
    });
    expect(prisma.tenantMembership.updateMany).toHaveBeenCalledWith({
      where: {
        id: "portal-membership",
        tenantId: "tenant-a",
        role: { key: "customer_portal" },
      },
      data: { status: "DISABLED" },
    });
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        portalAccessId: { in: ["access-a", "access-b"] },
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        membershipId: "portal-membership",
        portalAccessId: null,
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ active: false, portalAccessActive: false }),
      }),
    );
  });

  it("reativa o cadastro sem religar membership, sessão ou acesso ao portal", async () => {
    const { controller, prisma } = setup(false);

    await controller.updateContact("contact-a", { active: true }, current);

    expect(prisma.userInvitation.updateMany).not.toHaveBeenCalled();
    expect(prisma.tenantMembership.updateMany).not.toHaveBeenCalled();
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
    expect(prisma.customerPortalAccess.updateMany).not.toHaveBeenCalled();
    expect(prisma.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ active: true, portalAccessActive: undefined }),
      }),
    );
  });
});
