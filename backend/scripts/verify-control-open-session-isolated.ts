import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { AppModule } from "../src/app.module";
import { createServiceApplication } from "../src/service-composition/http-application";
import { ControlTenantsService } from "../src/control/control-tenants.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  process.env.TRIXUS_STORAGE_LOCAL_PATH = "/tmp/stage-two-files";
  process.env.TRIXUS_MESSAGE_STORAGE_LOCAL_PATH = "/tmp/stage-two-messages";
  const db = new PrismaClient();
  let app: Awaited<ReturnType<typeof createServiceApplication>> | undefined;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.equal(marker.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(marker.value, /^[a-f0-9]{48}$/);
    const suffix = randomUUID(),
      password = "Disposable-Stage-Two-2026";
    const actor = await db.user.create({
      data: {
        email: `session-${suffix}@architecture.invalid`,
        name: "Fixture actor",
        passwordHash: "not-a-login",
        platformRole: "ADMIN",
      },
    });
    const current = { userId: actor.id, platformRole: "ADMIN", surface: "platform" } as never;
    const control = new ControlEntitlementsService(db as never),
      tenants = new ControlTenantsService(db as never, control);
    const features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
      limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 20]));
    async function fixture(tag: string) {
      return tenants.create(
        {
          name: "Open session " + tag,
          slug: tag + "-" + suffix,
          initialStatus: "ACTIVE",
          locale: "pt-BR",
          timezone: "America/Sao_Paulo",
          admin: {
            email: `${tag}-${suffix}@architecture.invalid`,
            name: "Fixture tenant admin",
            password,
          },
          entitlements: {
            mode: "legacy",
            expectedRevision: 0,
            features,
            limits,
            reason: "Open session fixture",
          },
        } as never,
        current,
      );
    }
    const a = await fixture("open-a"),
      b = await fixture("open-b");
    // Explicit fixture setup, not a product-side automatic onboarding completion.
    await db.tenantOnboarding.updateMany({
      where: { tenantId: { in: [a.tenant.id, b.tenant.id] } },
      data: { status: "COMPLETED" },
    });
    app = await createServiceApplication(AppModule);
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    async function call(path: string, token?: string, body?: unknown) {
      const r = await fetch(base + "/api" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return {
        status: r.status,
        body: (await r.json()) as {
          accessToken: string;
          permissions: string[];
          limits: Record<string, number>;
        },
      };
    }
    const loginA = await call("/auth/tenant/login", undefined, {
      email: `open-a-${suffix}@architecture.invalid`,
      password,
    });
    assert.equal(loginA.status, 201);
    const loginB = await call("/auth/tenant/login", undefined, {
      email: `open-b-${suffix}@architecture.invalid`,
      password,
    });
    assert.equal(loginB.status, 201);
    const tokenA = loginA.body.accessToken,
      tokenB = loginB.body.accessToken;
    const routes = ["/conversations", "/campaigns", "/tickets", "/subscriptions/products"];
    for (const token of [tokenA, tokenB])
      for (const route of routes) assert.equal((await call(route, token)).status, 200, route);
    await control.save(
      a.tenant.id,
      {
        expectedRevision: 1,
        mode: "legacy",
        features: {
          ...features,
          chat: false,
          campaigns: false,
          tickets: false,
          subscriptions: false,
        },
        limits: { ...limits, maxUsers: 2 },
        reason: "Remove in open session",
      } as never,
      current,
    );
    for (const route of routes) {
      assert.equal((await call(route, tokenA)).status, 403, route);
      assert.equal((await call(route, tokenB)).status, 200, route + " other tenant");
    }
    const deniedProfile = await call("/auth/me", tokenA);
    assert.equal(deniedProfile.status, 200);
    for (const prefix of ["conversations.", "campaigns.", "tickets.", "subscriptions."])
      assert.ok(!deniedProfile.body.permissions.some((p: string) => p.startsWith(prefix)));
    const ent = await call("/tenant/entitlements", tokenA);
    assert.equal(ent.body.limits.maxUsers, 2);
    await control.save(
      a.tenant.id,
      {
        expectedRevision: 2,
        mode: "legacy",
        features,
        limits,
        reason: "Restore in same open session",
      } as never,
      current,
    );
    for (const route of routes)
      assert.equal((await call(route, tokenA)).status, 200, route + " restored");
    const restored = await call("/auth/me", tokenA);
    assert.ok(restored.body.permissions.includes("tickets.read"));
    assert.equal(
      (await db.tenantOnboarding.findUniqueOrThrow({ where: { tenantId: a.tenant.id } })).status,
      "COMPLETED",
    );
    console.log(
      JSON.stringify({
        result: "CONTROL_OPEN_SESSION_ISOLATED_PASSED",
        sameAccessToken: true,
        modules: ["chat", "campaigns", "tickets", "subscriptions"],
        directRoutes: routes,
        twoTenantsIsolated: true,
        profileRevalidated: true,
        limitsOnPrimary: true,
        onboardingPreserved: true,
        currentEnvironmentsChanged: false,
      }),
    );
  } finally {
    await app?.close();
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
