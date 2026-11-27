import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { assertIdentitySchema, identityProfileStatements } from "./identity-db-profile.mjs";

test("rejects injection, ambiguous roles and invalid identifiers before preparing SQL", () => {
  for (const role of [
    "postgres",
    "public",
    'trixus_identity_runtime_x"; DROP ROLE postgres;',
    "trixus_identity_runtime_" + "x".repeat(64),
  ])
    assert.throws(() =>
      identityProfileStatements({ role, database: "test_db", acknowledgeIdentityAuthority: true }),
    );
  assert.throws(() =>
    identityProfileStatements({
      role: "trixus_identity_runtime_test",
      database: "test_db; drop database x",
      acknowledgeIdentityAuthority: true,
    }),
  );
  assert.throws(() =>
    identityProfileStatements({
      role: "trixus_identity_runtime_test",
      database: "test_db",
      acknowledgeIdentityAuthority: true,
      schema: 'public";',
    }),
  );
});

test("requires a reviewed Prisma schema snapshot", () => {
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertIdentitySchema(schema));
  assert.throws(() => assertIdentitySchema(schema + "\n// schema changed"), /schema review/);
});

test("preparation never provisions roles or changes PUBLIC; credential writes stay explicit", () => {
  const sql = identityProfileStatements({
    role: "trixus_identity_runtime_test",
    database: "test_db",
    acknowledgeIdentityAuthority: true,
  }).join(";\n");
  assert.doesNotMatch(sql, /^(CREATE|ALTER|DROP) ROLE|^REVOKE|TO PUBLIC|ON ALL TABLES/m);

  assert.match(sql, /GRANT SELECT[^\n]*"passwordHash"[^\n]*ON TABLE "public"\."users"/);
  assert.match(sql, /GRANT DELETE ON TABLE "public"\."department_memberships"/);
  const grants = sql
    .split("\n")
    .filter((line) => line.startsWith("GRANT "))
    .map((line) => line.replace(/;$/, ""));
  const deletes = grants
    .filter((line) => line.startsWith("GRANT DELETE"))
    .map((line) => line.match(/ON TABLE "public"\."([^"]+)"/)[1])
    .sort();
  assert.deepEqual(
    deletes,
    [
      "department_memberships",
      "membership_chat_department_preferences",
      "role_permissions",
      "roles",
      "tenant_memberships",
      "user_invitations",
      "users",
    ].sort(),
  );
  const userUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."users"'),
  );
  assert.ok(
    userUpdate.includes('"passwordHash"') &&
      userUpdate.includes('"email"') &&
      userUpdate.includes('"status"'),
  );
  assert.doesNotMatch(userUpdate, /"name"|"platformRole"|"createdAt"|"id"/);
  const membershipUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."tenant_memberships"'),
  );
  assert.ok(membershipUpdate?.includes('"presentation_name"'));
  const messageSelect = grants.find(
    (line) => line.startsWith("GRANT SELECT") && line.includes('"public"."messages"'),
  );
  assert.equal(
    messageSelect,
    'GRANT SELECT ("id", "tenantId", "authorMembershipId", "participantName", "externalIdentityOrigin") ON TABLE "public"."messages" TO "trixus_identity_runtime_test"',
  );
  const messageUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."messages"'),
  );
  assert.equal(
    messageUpdate,
    'GRANT UPDATE ("participantName", "updatedAt") ON TABLE "public"."messages" TO "trixus_identity_runtime_test"',
  );
  assert.doesNotMatch(
    sql,
    /GRANT (?:INSERT|UPDATE)[^\n]*ON TABLE "public"\."(?:platform_settings|tenant_subscriptions|plans|commercial_contracts)"/,
  );
  assert.doesNotMatch(
    sql,
    /GRANT [^\n]*ON TABLE "public"\."(?:processor_ownership|release_execution_guard|_prisma_migrations|ai_connections|task_smtp_accounts)"/,
  );
  const departmentUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."departments"'),
  );
  assert.equal(
    departmentUpdate,
    'GRANT UPDATE ("name", "updatedAt") ON TABLE "public"."departments" TO "trixus_identity_runtime_test"',
  );
});

test("requires acknowledgement of credential, new identity and cross-domain authority", () => {
  assert.throws(
    () => identityProfileStatements({ role: "trixus_identity_runtime_test", database: "test_db" }),
    /acknowledgement/,
  );
});

test("protocol advance has only counter writes and read-only legacy baselines", () => {
  const p = JSON.parse(
    readFileSync(new URL("./identity-db-profile.json", import.meta.url), "utf8"),
  );
  const table = (model) => p.tables.find((t) => t.model === model);
  assert.deepEqual(table("ProtocolSequenceCounter").grants.INSERT, [
    "tenantId",
    "module",
    "periodKey",
    "lastNumber",
    "updatedAt",
  ]);
  assert.deepEqual(table("ProtocolSequenceCounter").grants.UPDATE, ["lastNumber", "updatedAt"]);
  assert.equal(table("ProtocolSequenceCounter").grants.DELETE, undefined);
  for (const model of ["ConversationProtocolCounter", "TicketProtocolCounter"])
    assert.deepEqual(table(model).grants, { SELECT: ["tenantId", "lastNumber"] });
  assert.ok(table("Conversation").grants.SELECT.includes("protocol"));
  assert.ok(table("Ticket").grants.SELECT.includes("protocol"));
  assert.ok(table("Ticket").grants.SELECT.includes("number"));
});

test("original administrator claim is one reviewed function, never generic settings writes", () => {
  const p = JSON.parse(
    readFileSync(new URL("./identity-db-profile.json", import.meta.url), "utf8"),
  );
  assert.equal(
    p.originalAdministratorClaim.signature,
    "public.claim_original_tenant_administrator(text,text,text)",
  );
  const settings = p.tables.find((t) => t.model === "PlatformSetting");
  assert.deepEqual(Object.keys(settings.grants), ["SELECT"]);
  const sql = identityProfileStatements({
    role: "trixus_identity_runtime_proof",
    database: "proof",
    acknowledgeIdentityAuthority: true,
  }).join("\n");
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.claim_original_tenant_administrator\(text,text,text\)/,
  );
  assert.match(sql, /md5\(p.prosrc\)/);
  assert.match(sql, /owner.rolname='postgres'/);
  assert.match(sql, /search_path=pg_catalog/);
  assert.match(sql, /unreviewed SECURITY DEFINER/);
});
