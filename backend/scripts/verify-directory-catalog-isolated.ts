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
  assertDirectoryCatalogSchema,
  directoryCatalogProfileStatements,
} from "../../scripts/architecture/directory-catalog-db-profile.mjs";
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
  assert.match(new URL(process.env.DATABASE_URL!).username, /^trixus_directory_catalog_[a-f0-9]+$/);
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
  const role = "trixus_directory_catalog_" + randomBytes(6).toString("hex"),
    password = randomBytes(32).toString("hex"),
    suffix = randomUUID(),
    fn = "architecture_catalog_" + suffix.replaceAll("-", "");
  let installed: string | null = null;
  const checks: string[] = [];
  const shapes = new Set<string>();
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string | null; server: string | null }>
    >`SELECT current_database() AS database,current_setting('trixus.architecture_disposable',true) AS marker,host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assertDirectoryCatalogSchema(
      readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"),
    );
    const statements = directoryCatalogProfileStatements({
      role,
      database: target.database,
      acknowledgeCatalogueAuthority: true,
    });
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    );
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
      "SELECT phone FROM contacts LIMIT 0",
      "SELECT value FROM contact_custom_field_values LIMIT 0",
      "SELECT * FROM messages LIMIT 0",
      "SELECT * FROM commercial_contracts LIMIT 0",
      "UPDATE users SET status=status WHERE false",
      "UPDATE tenants SET name=name WHERE false",
      "UPDATE roles SET name=name WHERE false",
      'UPDATE auth_sessions SET "revokedAt"=now() WHERE false',
      "UPDATE contacts SET name=name WHERE false",
      "UPDATE campaigns SET name=name WHERE false",
      "UPDATE quick_replies SET content=content WHERE false",
      'UPDATE automation_rules SET "responseText"="responseText" WHERE false',
      "UPDATE schedules SET payload=payload WHERE false",
      "UPDATE contact_custom_field_values SET value=value WHERE false",
      'UPDATE contact_custom_fields SET "variableKey"="variableKey" WHERE false',
      "DELETE FROM customers WHERE false",
      "DELETE FROM contact_profiles WHERE false",
      "TRUNCATE contact_custom_fields",
      "CREATE TABLE public.architecture_forbidden(id integer)",
      "CREATE TEMP TABLE architecture_forbidden(id integer)",
      "CREATE SCHEMA architecture_forbidden",
      "ALTER TABLE contacts ADD COLUMN architecture_forbidden integer",
      "CREATE ROLE architecture_forbidden",
      "SET ROLE postgres",
    ];
    for (const sql of forbidden)
      await assert.rejects(
        runtime.$queryRawUnsafe(sql),
        (e: unknown) => (e as { meta?: { code?: string } }).meta?.code === "42501",
        sql,
      );
    await db.$executeRawUnsafe(`GRANT UPDATE (name) ON campaigns TO "${role}"`);
    await assert.rejects(apply(), /unexpected column/);
    await db.$executeRawUnsafe(`REVOKE UPDATE (name) ON campaigns FROM "${role}"`);
    await apply();
    checks.push(
      `${forbidden.length} real SQL denials; preflight rejects cross-domain overgrant; profile applies idempotently`,
    );
    const actor = await db.user.create({
      data: {
        email: `catalog-admin-${suffix}@architecture.invalid`,
        name: "Synthetic admin",
        passwordHash: "not-login",
        platformRole: "ADMIN",
      },
    });
    const user = await db.user.create({
      data: {
        email: `catalog-user-${suffix}@architecture.invalid`,
        name: "Synthetic user",
        passwordHash: "not-login",
      },
    });
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    async function fixture(tag: string) {
      const tenant = await db.tenant.create({
        data: { name: "Synthetic catalogue " + tag, slug: `catalog-${tag}-${suffix}` },
      });
      const roles = await seedTenantRoles(db as never, tenant.id);
      await new ControlEntitlementsService(db as never).save(
        tenant.id,
        {
          expectedRevision: 0,
          mode: "legacy",
          reason: "Disposable catalogue fixture",
          features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, k !== "chat"])),
          limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 100])),
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
      await db.tenantOnboarding.create({
        data: { tenantId: tenant.id, status: "COMPLETED", completedAt: new Date() },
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
      return { tenant, member, session, token };
    }
    const a = await fixture("a"),
      b = await fixture("b");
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
      once(child, "message").then(([v]) => (v as { url: string }).url),
      once(child, "exit").then(() => {
        throw new Error("Catalogue child exited before ready");
      }),
      new Promise<never>((_, reject) => {
        const t = setTimeout(() => reject(new Error("Catalogue startup timeout")), 20000);
        t.unref();
      }),
    ]);
    async function api(
      method: string,
      path: string,
      token: string,
      body?: unknown,
      expected = 200,
    ) {
      shapes.add(method + " " + path.replace(/[a-f0-9]{8}-[a-f0-9-]{27,}/g, ":id"));
      const response = await fetch(base + "/api/crm" + path, {
        method,
        headers: {
          Authorization: "Bearer " + token,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.status, expected, await response.clone().text());
      return response.json() as Promise<Record<string, unknown>>;
    }
    for (const kind of ["departments", "profiles"]) {
      const path = "/contact-" + kind;
      await api("GET", path, a.token);
      const created = await api("POST", path, a.token, { name: "Synthetic " + kind }, 201);
      const id = String(created.id);
      await api("PATCH", path + "/" + id, a.token, { description: "Preserved" });
      await api("PATCH", path + "/" + id, b.token, { name: "Foreign" }, 404);
      await api("POST", path, a.token, { name: "Synthetic " + kind }, 409);
      const contact = await db.contact.create({
        data: {
          tenantId: a.tenant.id,
          name: "Linked " + kind,
          phone: "11999999999",
          normalizedPhone: kind === "profiles" ? "5511999999999" : "5511888888888",
          ...(kind === "profiles" ? { contactProfileId: id } : { contactDepartmentId: id }),
        },
      });
      if (kind === "profiles") {
        await db.$executeRawUnsafe(
          `CREATE FUNCTION "${fn}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${id}' THEN RAISE EXCEPTION 'synthetic catalogue archive fault'; END IF; RETURN NEW; END $$`,
        );
        await db.$executeRawUnsafe(
          `CREATE TRIGGER "${fn}" BEFORE UPDATE ON contact_profiles FOR EACH ROW EXECUTE FUNCTION "${fn}"()`,
        );
        installed = "contact_profiles";
        await api("DELETE", path + "/" + id, a.token, undefined, 500);
        assert.equal(
          (await db.contact.findUniqueOrThrow({ where: { id: contact.id } })).contactProfileId,
          id,
        );
        assert.equal(
          (await db.contactProfile.findUniqueOrThrow({ where: { id } })).archivedAt,
          null,
        );
        await db.$executeRawUnsafe(`DROP TRIGGER "${fn}" ON contact_profiles`);
        installed = null;
        await db.$executeRawUnsafe(`DROP FUNCTION "${fn}"()`);
      }
      await api("DELETE", path + "/" + id, a.token);
      const linked = await db.contact.findUniqueOrThrow({ where: { id: contact.id } });
      assert.equal(
        kind === "profiles" ? linked.contactProfileId : linked.contactDepartmentId,
        null,
      );
      const restored = await api("POST", path, a.token, { name: "Synthetic " + kind }, 201);
      assert.equal(restored.id, id);
    }
    checks.push(
      "all department/profile routes with restricted credential; tenant rejection, active-name conflict and restoration with original IDs; real archive failure rolls back prior contact unlink",
    );
    const field = await api(
      "POST",
      "/contact-custom-fields",
      a.token,
      { label: "Synthetic Attribute", type: "TEXT" },
      201,
    );
    const id = String(field.id);
    await api("GET", "/contact-custom-fields", a.token);
    await api("PATCH", "/contact-custom-fields/reorder", a.token, { fieldIds: [id] });
    const edited = await api("PATCH", "/contact-custom-fields/" + id, a.token, {
      label: "Renamed Attribute",
    });
    assert.equal(edited.variableKey, field.variableKey);
    await api("PATCH", "/contact-custom-fields/" + id, b.token, { label: "Foreign" }, 404);
    const oldPreview = await api("GET", `/contact-custom-fields/${id}/deletion-preview`, a.token);
    const contact = await db.contact.create({
      data: {
        tenantId: a.tenant.id,
        name: "Synthetic field owner",
        phone: "11999999997",
        normalizedPhone: "5511999999997",
      },
    });
    const value = await db.contactCustomFieldValue.create({
      data: {
        tenantId: a.tenant.id,
        contactId: contact.id,
        fieldId: id,
        value: "kept on rollback",
      },
    });
    const stale = await api("DELETE", "/contact-custom-fields/" + id, a.token, {
      snapshotToken: oldPreview.snapshotToken,
    });
    assert.equal(stale.status, "changed");
    const quick = await db.quickReply.create({
      data: {
        tenantId: a.tenant.id,
        title: "Synthetic reference",
        shortcut: suffix,
        normalizedShortcut: suffix,
        content: "{{" + field.variableKey + "}}",
      },
    });
    const blocked = await api("GET", `/contact-custom-fields/${id}/deletion-preview`, a.token);
    assert.equal(typeof blocked.blockedReason, "string");
    await api(
      "DELETE",
      "/contact-custom-fields/" + id,
      a.token,
      { snapshotToken: blocked.snapshotToken },
      400,
    );
    await db.quickReply.delete({ where: { id: quick.id } });
    const preview = await api("GET", `/contact-custom-fields/${id}/deletion-preview`, a.token);
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${fn}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id='${id}' THEN RAISE EXCEPTION 'synthetic field deletion fault'; END IF; RETURN OLD; END $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${fn}" BEFORE DELETE ON contact_custom_fields FOR EACH ROW EXECUTE FUNCTION "${fn}"()`,
    );
    installed = "contact_custom_fields";
    await api(
      "DELETE",
      "/contact-custom-fields/" + id,
      a.token,
      { snapshotToken: preview.snapshotToken },
      500,
    );
    assert.equal(await db.contactCustomFieldValue.count({ where: { id: value.id } }), 1);
    assert.equal(await db.contactCustomField.count({ where: { id } }), 1);
    await db.$executeRawUnsafe(`DROP TRIGGER "${fn}" ON contact_custom_fields`);
    installed = null;
    await db.$executeRawUnsafe(`DROP FUNCTION "${fn}"()`);
    const removed = await api("DELETE", "/contact-custom-fields/" + id, a.token, {
      snapshotToken: preview.snapshotToken,
    });
    assert.equal(removed.status, "deleted");
    assert.equal(await db.contactCustomFieldValue.count({ where: { id: value.id } }), 0);
    const restrictedRole = await db.role.create({
      data: {
        tenantId: a.tenant.id,
        key: "synthetic_catalog_reader",
        name: "Synthetic reader",
        permissions: { create: { permissionId: "contacts.read" } },
      },
    });
    await db.tenantMembership.update({
      where: { id: a.member.id },
      data: { roleId: restrictedRole.id },
    });
    await api("GET", "/contact-custom-fields", a.token, undefined, 403);
    checks.push(
      "all six custom-field routes, persistent variable identity, changed snapshots, active template blocking, real physical-delete failure rolls back value deletion, successful confirmed delete and granular permission revalidation",
    );
    assert.equal(shapes.size, 14);
    process.stdout.write(
      JSON.stringify({
        result: "DIRECTORY_CATALOG_PROFILE_HTTP_PASSED",
        checks,
        routeShapes: [...shapes].sort(),
        sqlDenials: forbidden.length,
        tables: 29,
        activation: false,
        limitations: [
          "No SQL tenant isolation; whole-table DELETE limited to field definitions and values",
          "Contact CRUD/tag/internal-department extraction and live cutover incomplete",
        ],
      }) + "\n",
    );
  } finally {
    if (child?.exitCode === null) {
      if (child.connected) child.send("close");
      const t = setTimeout(() => child?.kill("SIGKILL"), 5000);
      t.unref();
      await once(child, "exit");
      clearTimeout(t);
    }
    if (installed) await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${fn}" ON "${installed}"`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fn}"()`);
    await runtime?.$disconnect();
    await db.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
    await db.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
    await db.$disconnect();
  }
}
void (process.argv.includes("--worker") ? worker() : main()).catch((e) => {
  process.stderr.write(String(e.stack ?? e) + "\n");
  process.exitCode = 1;
});
