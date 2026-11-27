import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { ConfigModule } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ControlModule } from "../control/control.module";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { IdentityModule } from "./identity.module";
import { AuthSessionCleanupService } from "../auth/auth-session-cleanup.service";
import { CampaignDispatchWorker } from "../campaigns/campaign-dispatch.worker";

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe.each([
  ["control", ControlModule],
  ["identity", IdentityModule],
  ["subscriptions", SubscriptionsModule],
] as const)("passive %s composition", (_name, composition) => {
  it("resolves without business workers and rejects unauthenticated protected routes", async () => {
    const db = { platformSetting: { findMany: vi.fn() }, tenant: { findUnique: vi.fn() } };
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), composition],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    expect(() => module.get(AuthSessionCleanupService)).toThrow();
    expect(() => module.get(CampaignDispatchWorker)).toThrow();
    app = module.createNestApplication();
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    expect((await fetch(url + "/api/health/live")).status).toBe(200);
    const protectedPath =
      _name === "control"
        ? "/api/platform/control/tenants/tenant-a/entitlements"
        : _name === "subscriptions"
          ? "/api/subscriptions/products"
          : "/api/auth/me";
    expect((await fetch(url + protectedPath)).status).toBe(401);
    expect((await fetch(url + "/api/conversations")).status).toBe(404);
    expect(db.platformSetting.findMany).not.toHaveBeenCalled();
    expect(db.tenant.findUnique).not.toHaveBeenCalled();
  });
});
