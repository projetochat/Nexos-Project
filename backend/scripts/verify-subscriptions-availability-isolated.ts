import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { startServiceApplication } from "../src/service-composition/http-application";
import { SubscriptionsModule } from "../src/subscriptions/subscriptions.module";
import { AppModule } from "../src/app.module";
function guard() {
  const u = new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/trixus_test_architecture");
}
async function consumer() {
  guard();
  const app = await startServiceApplication(SubscriptionsModule, 0, "issuer");
  process.send?.({ url: await app.getUrl() });
  process.on("message", (m) => {
    if (m === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  guard();
  const db = new PrismaClient();
  let peer: Awaited<ReturnType<typeof startServiceApplication>> | undefined,
    child: ChildProcess | undefined;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.equal(marker.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(marker.value, /^[a-f0-9]{48}$/);
    Object.assign(process.env, {
      TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED: "false",
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "false",
      TRIXUS_AUTH_TOKEN_ROLE: "issuer",
      TRIXUS_SESSION_CLEANUP_OWNER: "identity-worker",
    });
    const tenant = await db.tenant.create({
        data: { name: "Availability fixture", slug: "availability-" + randomUUID() },
      }),
      roles = await seedTenantRoles(db as never, tenant.id),
      user = await db.user.create({
        data: {
          email: randomUUID() + "@architecture.invalid",
          name: "Fixture",
          passwordHash: "not-login",
          platformRole: "ADMIN",
        },
      }),
      member = await db.tenantMembership.create({
        data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
      });
    await db.tenantOnboarding.create({ data: { tenantId: tenant.id, status: "COMPLETED" } });
    const plan = await db.plan.create({
      data: { code: randomUUID(), name: "Fixture license", features: {}, limits: {} },
    });
    await db.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planId: plan.id,
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 600000),
        featuresSnapshot: { chat: true, tickets: true, subscriptions: true },
        limitsSnapshot: {},
      },
    });
    const session = await db.authSession.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          membershipId: member.id,
          expiresAt: new Date(Date.now() + 600000),
        },
      }),
      central = await db.authSession.create({
        data: { userId: user.id, expiresAt: new Date(Date.now() + 600000) },
      }),
      jwt = new JwtService();
    const token = await jwt.signAsync(
      {
        sub: user.id,
        tenantId: tenant.id,
        membershipId: member.id,
        roleId: member.roleId,
        roleKey: "tenant_admin",
        platformRole: "ADMIN",
        surface: "tenant",
        aud: "trixus-tenant",
        typ: "access",
        sid: session.id,
      },
      { secret: process.env.JWT_SECRET, expiresIn: "10m" },
    );
    const platform = await jwt.signAsync(
      {
        sub: user.id,
        tenantId: "",
        membershipId: "",
        roleId: "",
        roleKey: "",
        platformRole: "ADMIN",
        surface: "platform",
        aud: "trixus-platform",
        typ: "access",
        sid: central.id,
      },
      { secret: process.env.JWT_SECRET, expiresIn: "10m" },
    );
    peer = await startServiceApplication(AppModule, 0, "issuer");
    const base = await peer.getUrl();
    async function get(path: string, access = token, status = 200) {
      const r = await fetch(base + "/api" + path, {
        headers: { authorization: "Bearer " + access },
      });
      const body = await r.text();
      assert.equal(r.status, status, path + ": " + body);
    }
    await get("/subscriptions/products", token, 503);
    const paths = ["/messaging/connections", "/tickets?page=1&pageSize=10", "/crm/customers"];
    for (const path of paths) await get(path);
    await get("/platform/control/capabilities", platform);
    child = fork(__filename, ["--consumer"], {
      env: process.env,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const standaloneBase = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Consumer timeout")), 30000);
      child!.once("message", (message) => {
        clearTimeout(timer);
        resolve((message as { url: string }).url);
      });
      child!.once("exit", (code) => {
        clearTimeout(timer);
        reject(Error("Consumer exit " + code));
      });
    });
    assert.equal((await fetch(standaloneBase + "/api/health/live")).status, 200);
    assert.equal(
      (
        await fetch(standaloneBase + "/api/subscriptions/products", {
          headers: { authorization: "Bearer " + token },
        })
      ).status,
      503,
    );
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
    for (const path of paths) await get(path);
    await get("/platform/control/capabilities", platform);
    await get("/subscriptions/products", token, 503);
    console.log(
      JSON.stringify({
        result: "SUBSCRIPTIONS_AVAILABILITY_ISOLATED_PASSED",
        commercialFailureStatus: 503,
        standaloneSubscriptionsProcessKilled: true,
        currentMonolithBusinessPathsPreserved: true,
        unaffectedBusinessRequests: [...paths, "/platform/control/capabilities"],
        limitations: [
          "Prepared service crash and scoped 503 do not certify distributed database/CPU/network capacity or a production cutover",
          "Chat and tickets still retain their current compositions; this is a disposable integration availability proof",
        ],
        currentEnvironmentsChanged: false,
      }),
    );
  } finally {
    if (child && child.exitCode === null) child.kill("SIGKILL");
    await peer?.close();
    await db.$disconnect();
  }
}
(process.argv.includes("--consumer") ? consumer() : main()).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
