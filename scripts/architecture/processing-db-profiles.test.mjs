import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  processingProfiles,
  processingProfileStatements,
  assertProcessingSchema,
} from "./processing-db-profiles.mjs";
import { processorOwnershipStatements } from "./processor-ownership-profile.mjs";
test("prepared processing capabilities exclude passwords, admission policies and unreviewed schema", () => {
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  for (const [service, profile] of Object.entries(processingProfiles)) {
    assertProcessingSchema(schema, service);
    assert.throws(() => assertProcessingSchema(schema + "\n// drift", service));
    assert.equal(profile.activationApproved, false);
    for (const table of profile.tables) {
      assert.ok(
        ![
          "processor_ownership",
          "processor_ownership_transitions",
          "release_execution_guard",
        ].includes(table.table),
      );
      for (const columns of Object.values(table.grants)) {
        assert.ok(columns.length);
        assert.ok(!columns.includes("*"));
        if (table.model === "User") assert.ok(!columns.includes("passwordHash"));
      }
    }
    const options = {
      role: "trixus_" + service.replaceAll("-", "_") + "_proof",
      database: "proof_db",
      service,
      acknowledgeProcessingAuthority: true,
    };
    assert.throws(() =>
      processingProfileStatements({ ...options, acknowledgeProcessingAuthority: false }),
    );
    assert.throws(() => processingProfileStatements({ ...options, role: "postgres" }));
    assert.throws(() =>
      processingProfileStatements({ ...options, database: 'proof";DROP DATABASE x' }),
    );
    const sql = processingProfileStatements(options).join("\n");
    assert.match(sql, /future table\/sequence default grants/);
    assert.match(sql, /SECURITY DEFINER/);
    assert.doesNotMatch(sql, /GRANT ALL|WITH GRANT OPTION/);
  }
});
test("control credential preparation is function-only and refuses implicit databases and roles", () => {
  assert.throws(() => processorOwnershipStatements({ role: "postgres", database: "proof_db" }));
  assert.throws(() =>
    processorOwnershipStatements({ role: "trixus_processor_owner_proof", database: 'bad"' }),
  );
  const sql = processorOwnershipStatements({
    role: "trixus_processor_owner_proof",
    database: "proof_db",
  }).join("\n");
  assert.match(sql, /PUBLIC or future data grants/);
  assert.match(sql, /session|ownership|control/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public.processor_claim/);
  assert.doesNotMatch(sql, /GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)/);
});

test("customer template namespaces have minimal read-only grants in the three wired consumers", () => {
  const consumers = new Set(["chat", "chat-schedules", "evolution-ingress"]);
  for (const [service, profile] of Object.entries(processingProfiles)) {
    const table = profile.tables.find((entry) => entry.table === "customer_custom_field_values");
    if (!consumers.has(service)) {
      assert.equal(table, undefined);
      continue;
    }
    assert.equal(table.model, "CustomerCustomFieldValue");
    assert.deepEqual(table.grants, {
      SELECT: ["id", "tenantId", "customerId", "fieldId", "field_table", "value"],
    });
    const sql = processingProfileStatements({
      service,
      role: "trixus_" + service.replaceAll("-", "_") + "_proof",
      database: "proof_db",
      acknowledgeProcessingAuthority: true,
    }).join("\n");
    assert.match(
      sql,
      /GRANT SELECT \("id", "tenantId", "customerId", "fieldId", "field_table", "value"\) ON TABLE "public"\."customer_custom_field_values"/,
    );
  }
});

test("visual Chat filter configuration and its append-only audit are Chat-only capabilities", () => {
  for (const [service, profile] of Object.entries(processingProfiles)) {
    const configuration = profile.tables.find((t) => t.model === "TenantChatFilterConfiguration");
    if (service !== "chat") {
      assert.equal(configuration, undefined);
      continue;
    }
    assert.deepEqual(configuration.grants, {
      SELECT: ["tenantId", "revision", "configuration", "updatedAt"],
      INSERT: ["tenantId", "revision", "configuration", "updatedAt"],
      UPDATE: ["revision", "configuration", "updatedAt"],
    });
    assert.deepEqual(profile.tables.find((t) => t.model === "PlatformAuditLog").grants, {
      INSERT: [
        "id",
        "actorUserId",
        "actorPlatformRole",
        "action",
        "targetType",
        "targetId",
        "tenantId",
        "metadataJson",
        "createdAt",
      ],
    });
  }
});

test("Chat connection cleanup is allowed to remove only its linked AI execution records", () => {
  const profile = processingProfiles.chat;
  const aiExecution = profile.tables.find((table) => table.table === "ai_executions");
  assert.deepEqual(aiExecution.tableGrants, ["DELETE"]);
  assert.ok(profile.allowedTableDeletes.includes("ai_executions"));
  const sql = processingProfileStatements({
    service: "chat",
    role: "trixus_chat_profile_proof",
    database: "proof_db",
    acknowledgeProcessingAuthority: true,
  }).join("\n");
  assert.match(
    sql,
    /GRANT DELETE ON TABLE "public"\."ai_executions" TO "trixus_chat_profile_proof"/,
  );
});
