import { describe, expect, it, vi } from "vitest";
import { PlatformService } from "./platform.service";

function setup(platformRole: string, memberships: Array<{ id: string }> = []) {
  const tx = {
    user: {
      findUnique: vi.fn().mockResolvedValue({ id: "central-user", platformRole, memberships }),
      upsert: vi.fn(),
    },
    tenant: { create: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  const service = new PlatformService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  vi.spyOn(
    service as unknown as { activePlanOrThrow: PlatformService["activePlanOrThrow"] },
    "activePlanOrThrow",
  ).mockResolvedValue({
    id: "plan-a",
    limits: {},
    features: {},
  } as never);
  vi.spyOn(service, "settings").mockResolvedValue({
    defaultTrialDays: 14,
    defaultSubscriptionPeriodDays: 30,
    defaultCurrency: "BRL",
  } as never);
  return { service, tx };
}

const dto = {
  name: "Empresa",
  slug: "empresa-teste",
  planId: "plan-a",
  admin: { name: "Administrador", email: "central@example.invalid", password: "dummy" },
};
const actor = { userId: "platform-actor", platformRole: "ADMIN", surface: "platform" };

describe("legacy tenant provisioning protects central identities", () => {
  it.each(["ADMIN", "SUPPORT", "READONLY"])(
    "rejects an orphan %s identity before creating a tenant or changing credentials",
    async (role) => {
      const { service, tx } = setup(role);
      await expect(service.createTenant(dto as never, actor as never)).rejects.toThrow(
        "pertence a um acesso da plataforma",
      );
      expect(tx.tenant.create).not.toHaveBeenCalled();
      expect(tx.user.upsert).not.toHaveBeenCalled();
    },
  );
  it("continues rejecting an existing ordinary identity linked to another tenant", async () => {
    const { service, tx } = setup("USER", [{ id: "existing-membership" }]);
    await expect(service.createTenant(dto as never, actor as never)).rejects.toThrow(
      "já está vinculado a outra empresa",
    );
    expect(tx.tenant.create).not.toHaveBeenCalled();
    expect(tx.user.upsert).not.toHaveBeenCalled();
  });
});
