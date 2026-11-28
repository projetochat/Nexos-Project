import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { hash } from "bcryptjs";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { DirectoryModule } from "../src/service-composition/directory.module";
import { startServiceApplication } from "../src/service-composition/http-application";

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let app: Awaited<ReturnType<typeof startServiceApplication>> | undefined;
  try {
    const [target] = await db.$queryRaw<
      Array<{ db: string; marker: string | null; server: string | null }>
    >`SELECT current_database() AS db,current_setting('trixus.architecture_disposable',true) AS marker,host(inet_server_addr()) AS server`;
    assert.equal(target.db, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const stage = process.argv[2];
    assert.ok(["hml", "production"].includes(stage));
    const live = await fetch("http://127.0.0.1:3801/api/health/live");
    assert.equal(live.status, 200);
    assert.equal(((await live.json()) as { status: string }).status, "alive");
    assert.equal((await fetch("http://127.0.0.1:3801/api/auth/me")).status, 401);
    const front = await fetch("http://127.0.0.1:3802/login");
    assert.equal(front.status, 200);
    assert.match(front.headers.get("content-type")!, /text\/html/);
    const html = await front.text();
    const assets = [
      ...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+\.(?:js|css)[^"]*)"/g),
    ].map((match) => new URL(match[1], "http://127.0.0.1:3802"));
    assert.ok(
      assets.some((asset) => asset.pathname.endsWith(".js")),
      "Restored document must load the client entry",
    );
    assert.ok(
      assets.some((asset) => asset.pathname.endsWith(".css")),
      "Restored document must load its stylesheet",
    );
    for (const asset of assets) {
      assert.equal(asset.origin, "http://127.0.0.1:3802");
      const response = await fetch(asset);
      assert.equal(response.status, 200);
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    const suffix = randomUUID(),
      password = "Synthetic-restore-only-2026";
    const user = await db.user.create({
      data: {
        email: `restore-${stage}-${suffix}@architecture.invalid`,
        name: "Synthetic restore fixture",
        passwordHash: await hash(password, 10),
      },
    });
    const tenant = await db.tenant.create({
      data: { name: "Synthetic restore " + stage, slug: `restore-${stage}-${suffix}` },
    });
    const roles = await seedTenantRoles(db as never, tenant.id);
    await db.tenantOnboarding.create({
      data: { tenantId: tenant.id, status: "COMPLETED", completedAt: new Date() },
    });
    const features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, k !== "chat"]));
    const limits = Object.fromEntries(
      CONTROL_LIMIT_KEYS.map((k) => [k, k === "maxStorageBytes" ? 100_000_000 : 100]),
    );
    const plan = await db.plan.create({
      data: {
        code: "restore-" + suffix,
        name: "Synthetic legacy plan",
        priceCents: 100,
        features,
        limits,
      },
    });
    await db.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planId: plan.id,
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        featuresSnapshot: features,
        limitsSnapshot: limits,
      },
    });
    const member = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
    });
    const session = await db.authSession.create({
      data: {
        tenantId: tenant.id,
        membershipId: member.id,
        userId: user.id,
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    const department = await db.department.findFirstOrThrow({ where: { tenantId: tenant.id } });
    const contact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Synthetic restore requester",
        phone: "11999999999",
        normalizedPhone: "5511999999999",
      },
    });
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const token = await new JwtService().signAsync(
      {
        sub: user.id,
        tenantId: tenant.id,
        membershipId: member.id,
        roleId: member.roleId,
        roleKey: "tenant_admin",
        platformRole: "USER",
        surface: "tenant",
        aud: "trixus-tenant",
        typ: "access",
        sid: session.id,
        iatMs: Date.now(),
      },
      {
        privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        algorithm: "RS256",
        issuer: "trixus-identity",
        expiresIn: "15m",
      },
    );
    for (const name of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
      delete process.env[name];
    process.env.TRIXUS_JWT_ASYMMETRIC_ENABLED = "true";
    process.env.TRIXUS_AUTH_TOKEN_ROLE = "verifier";
    process.env.TRIXUS_JWT_PUBLIC_KEY = keys.publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    app = await startServiceApplication(DirectoryModule, 0, "verifier");
    const newer = await app.getUrl();
    async function json(
      base: string,
      method: string,
      path: string,
      access: string | null,
      body: unknown,
      expected: number,
    ) {
      const response = await fetch(base + "/api" + path, {
        method,
        headers: {
          ...(access ? { Authorization: "Bearer " + access } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.status, expected, await response.clone().text());
      return response.json() as Promise<Record<string, unknown>>;
    }
    const customer = await json(
      newer,
      "POST",
      "/crm/customers",
      token,
      { name: "Written by new Directory " + suffix },
      201,
    );
    const old = "http://127.0.0.1:3801";
    const login = await json(
      old,
      "POST",
      "/auth/login",
      null,
      { email: user.email, password, tenantSlug: tenant.slug },
      201,
    );
    assert.equal(typeof login.accessToken, "string");
    const oldToken = login.accessToken as string;
    const found = await json(old, "GET", "/crm/customers/" + customer.id, oldToken, null, 200);
    assert.equal(found.id, customer.id);
    await json(
      old,
      "PATCH",
      "/crm/customers/" + customer.id,
      oldToken,
      { notes: "Changed by restored application" },
      200,
    );
    const returned = await json(newer, "GET", "/crm/customers/" + customer.id, token, null, 200);
    assert.equal(returned.notas, "Changed by restored application");
    const ticket = await json(
      old,
      "POST",
      "/tickets",
      oldToken,
      {
        title: "Restoration proof",
        descriptionHtml: "<p>Synthetic restore</p>",
        departmentId: department.id,
        requesterContactId: contact.id,
      },
      201,
    );
    const pdf = Buffer.from("%PDF-1.7\nsynthetic restored upload");
    const upload = await fetch(old + `/api/tickets/${ticket.id}/attachments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + oldToken,
        "Content-Type": "application/pdf",
        "X-File-Name": "restore.pdf",
        "X-File-Size": String(pdf.length),
      },
      body: pdf,
    });
    assert.equal(upload.status, 201, await upload.clone().text());
    const attachment = (await upload.json()) as { id: string };
    const download = await fetch(
      old + `/api/tickets/${ticket.id}/attachments/${attachment.id}/download`,
      { headers: { Authorization: "Bearer " + oldToken } },
    );
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);
    const persisted = await db.customer.findUniqueOrThrow({ where: { id: String(customer.id) } });
    assert.equal(persisted.tenantId, tenant.id);
    process.stdout.write(
      JSON.stringify({
        result: "RESTORED_SOFTWARE_RUNTIME_PASSED",
        stage,
        checks: [
          "preserved backend liveness and unauthenticated rejection",
          "preserved frontend login document and client/style assets (form hydration not certified)",
          "real legacy login and scoped database access",
          "current Directory writes; restored version reads and updates; current version reads the update without restoring a dump",
          "restored ticket creation and actual attachment roundtrip",
        ],
        loginHtmlBytes: Buffer.byteLength(html),
        migrationExecuted: false,
        currentEnvironmentsChanged: false,
        limitations: [
          "synthetic expanded current schema and data only",
          "not full operational rollback, image currently published, UI acceptance or zero downtime certification",
        ],
      }) + "\n",
    );
  } finally {
    await app?.close();
    await db.$disconnect();
  }
}
void main().catch((e) => {
  process.stderr.write(String(e.stack ?? e) + "\n");
  process.exitCode = 1;
});
