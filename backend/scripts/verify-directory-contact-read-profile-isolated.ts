import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, generateKeyPairSync } from "node:crypto";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import {
  assertDirectoryContactReadSchema,
  directoryContactReadProfileStatements,
} from "../../scripts/architecture/directory-contact-read-db-profile.mjs";
const load = createRequire(__filename);
function guard() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const u = new URL(process.env.DATABASE_URL!);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/trixus_test_architecture");
}
async function worker() {
  guard();
  assert.match(new URL(process.env.DATABASE_URL!).username, /^trixus_directory_read_[a-f0-9]+$/);
  for (const key of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
    assert.equal(process.env[key], undefined);
  const base = resolve(__dirname, "../dist-services/directory");
  const { DirectoryModule } = load(resolve(base, "service-composition/directory.module.js"));
  const { startServiceApplication } = load(
    resolve(base, "service-composition/http-application.js"),
  );
  const app = await startServiceApplication(DirectoryModule, 0, "verifier");
  process.send?.({ url: await app.getUrl() });
  process.on("message", (v) => {
    if (v === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  guard();
  const db = new PrismaClient();
  let child: ChildProcess | undefined;
  let runtime: PrismaClient | undefined;
  const role = "trixus_directory_read_" + randomBytes(6).toString("hex");
  const password = randomBytes(32).toString("hex");
  const suffix = randomUUID();
  let createdRole = false;
  const checks: string[] = [];
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string | null; server: string | null }>
    >`
      SELECT current_database() AS database,current_setting('trixus.architecture_disposable',true) AS marker,host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assertDirectoryContactReadSchema(
      readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"),
    );
    const statements = directoryContactReadProfileStatements({
      role,
      database: target.database,
      acknowledgeContactPersonalData: true,
    });
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    );
    createdRole = true;
    await db.$executeRawUnsafe('REVOKE TEMP ON DATABASE "trixus_test_architecture" FROM PUBLIC');
    const apply = () =>
      db.$transaction(
        async (tx) => {
          for (const sql of statements) await tx.$executeRawUnsafe(sql);
        },
        { timeout: 30000 },
      );
    await apply();
    await apply();
    const url = new URL(process.env.DATABASE_URL!);
    url.username = role;
    url.password = password;
    runtime = new PrismaClient({ datasourceUrl: url.toString() });
    const forbidden = [
      'SELECT "passwordHash" FROM users LIMIT 0',
      "SELECT email FROM users LIMIT 0",
      "SELECT * FROM messages LIMIT 0",
      "SELECT content FROM quick_replies LIMIT 0",
      "SELECT * FROM campaigns LIMIT 0",
      "SELECT * FROM commercial_contracts LIMIT 0",
      "UPDATE contacts SET name=name WHERE false",
      "DELETE FROM contacts WHERE false",
      "INSERT INTO contacts (id) VALUES ('forbidden')",
      "UPDATE customers SET name=name WHERE false",
      "DELETE FROM contact_custom_field_values WHERE false",
      'UPDATE auth_sessions SET "revokedAt"=now() WHERE false',
      "CREATE TABLE should_not_exist (id text)",
      "CREATE TEMP TABLE should_not_exist (id text)",
      "ALTER TABLE contacts ADD COLUMN should_not_exist text",
    ];
    for (const sql of forbidden) {
      await assert.rejects(
        runtime.$queryRawUnsafe(sql),
        (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501",
        sql,
      );
    }
    await db.$executeRawUnsafe(`GRANT SELECT (email) ON users TO "${role}"`);
    await assert.rejects(apply(), /unexpected column/);
    await db.$executeRawUnsafe(`REVOKE SELECT (email) ON users FROM "${role}"`);
    await apply();
    checks.push("read-only profile applies idempotently and rejects cross-domain overgrant");
    const actor = await db.user.create({
      data: {
        email: `reads-admin-${suffix}@architecture.invalid`,
        name: "Synthetic admin",
        passwordHash: "not-login",
        platformRole: "ADMIN",
      },
    });
    const user = await db.user.create({
      data: {
        email: `reads-user-${suffix}@architecture.invalid`,
        name: "Synthetic user",
        passwordHash: "not-login",
      },
    });
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    async function fixture(tag: string) {
      const tenant = await db.tenant.create({
        data: { name: "Synthetic reads " + tag, slug: `reads-profile-${tag}-${suffix}` },
      });
      const roles = await seedTenantRoles(db as never, tenant.id);
      await new ControlEntitlementsService(db as never).save(
        tenant.id,
        {
          expectedRevision: 0,
          mode: "legacy",
          reason: "Disposable read fixture",
          features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
          limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 100])),
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
      await db.tenantOnboarding.create({
        data: {
          tenantId: tenant.id,
          status: tag === "b" ? "PENDING" : "COMPLETED",
          completedAt: tag === "b" ? null : new Date(),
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
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "15m" },
      );
      return { tenant, member, token };
    }
    const a = await fixture("a"),
      b = await fixture("b");
    const contact = await db.contact.create({
      data: {
        tenantId: a.tenant.id,
        name: "Synthetic contact",
        phone: "synthetic",
        normalizedPhone: "synthetic",
      },
    });
    const archived = await db.contact.create({
      data: {
        tenantId: a.tenant.id,
        name: "Archived synthetic",
        phone: "archived",
        normalizedPhone: "archived",
        archivedAt: new Date(),
      },
    });
    const field = await db.contactCustomField.create({
      data: {
        tenantId: a.tenant.id,
        label: "Synthetic field",
        normalizedName: "synthetic field",
        variableKey: "synthetic_field",
        type: "TEXT",
      },
    });
    await db.contactCustomFieldValue.create({
      data: {
        tenantId: a.tenant.id,
        contactId: contact.id,
        fieldId: field.id,
        value: "synthetic value",
      },
    });
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: a.tenant.id,
        name: "Synthetic instance",
        providerType: "EVOLUTION",
        status: "CONNECTED",
      },
    });
    await db.messagingConnection.create({
      data: {
        tenantId: b.tenant.id,
        name: "Foreign instance",
        providerType: "EVOLUTION",
        status: "CONNECTED",
      },
    });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: url.toString(),
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_AUTH_TOKEN_ROLE: "verifier",
      TRIXUS_JWT_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    };
    for (const key of [
      "JWT_SECRET",
      "JWT_REFRESH_SECRET",
      "TRIXUS_JWT_PRIVATE_KEY",
      "TRIXUS_TEST_DATABASE_URL",
    ])
      delete env[key];
    child = fork(__filename, ["--worker"], { env, stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const base = await Promise.race([
      once(child, "message").then(([value]) => (value as { url: string }).url),
      once(child, "exit").then(() => {
        throw new Error("Read API exited before ready");
      }),
      new Promise<never>((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Read API startup timeout")), 20000);
        timer.unref();
      }),
    ]);
    async function api(path: string, token: string, expected = 200) {
      const response = await fetch(base + "/api/crm" + path, {
        headers: token ? { Authorization: "Bearer " + token } : {},
      });
      assert.equal(response.status, expected, await response.clone().text());
      return response.json() as Promise<Record<string, unknown>>;
    }
    const detail = await api("/contacts/" + contact.id, a.token);
    assert.equal(detail.nome, "Synthetic contact");
    assert.deepEqual(detail.customFields, { [field.id]: "synthetic value" });
    const options = await api("/contacts/options", a.token);
    assert.deepEqual(
      (options.instances as Array<{ id: string }>).map((item) => item.id),
      [connection.id],
    );
    await api("/contacts/" + contact.id, b.token, 404);
    await api("/contacts/" + archived.id, a.token, 404);
    await api("/contacts/" + contact.id, "", 401);
    const restricted = await db.role.create({
      data: {
        tenantId: a.tenant.id,
        key: "read_only_contact",
        name: "Read only contact",
        permissions: { create: [{ permissionId: "contacts.read" }] },
      },
    });
    await db.tenantMembership.update({
      where: { id: a.member.id },
      data: { roleId: restricted.id },
    });
    const withoutFields = await api("/contacts/" + contact.id, a.token);
    assert.equal("customFields" in withoutFields, false);
    assert.equal("customFieldValues" in withoutFields, false);
    await db.rolePermission.deleteMany({ where: { roleId: restricted.id } });
    await api("/contacts/" + contact.id, a.token, 403);
    await api("/contacts/options", a.token, 403);
    checks.push(
      "HTTP detail/options with only read credential and public signing key",
      "cross-tenant and archived contact 404",
      "unauthenticated 401 and removed read permission 403",
      "additional-field permission omits protected values while basic contact read remains allowed",
      "onboarding completed and pending with Chat disabled both retain current guard checks",
    );
    process.stdout.write(
      JSON.stringify({
        result: "DIRECTORY_CONTACT_READ_PROFILE_HTTP_PASSED",
        checks,
        sqlDenials: forbidden.length,
        tables: 24,
        activation: false,
        limitations: [
          "No SQL tenant isolation: column grants are cross-tenant; tenant separation is HTTP authorization",
          "Contact read personal data authority explicitly acknowledged only in disposable proof",
          "No writer grants, live activation or full contact CRUD extraction",
        ],
      }) + "\n",
    );
  } finally {
    if (child?.exitCode === null) {
      if (child.connected) child.send("close");
      const timer = setTimeout(() => child?.kill("SIGKILL"), 5000);
      timer.unref();
      await once(child, "exit");
      clearTimeout(timer);
    }
    await runtime?.$disconnect();
    if (createdRole) {
      await db.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
      await db.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
    }
    await db.$disconnect();
  }
}
void (process.argv.includes("--worker") ? worker() : main()).catch((error) => {
  process.stderr.write(String(error.stack ?? error) + "\n");
  process.exitCode = 1;
});
