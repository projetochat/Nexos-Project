import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const processingProfiles = JSON.parse(
  readFileSync(new URL("./processing-db-profiles.json", import.meta.url), "utf8"),
).profiles;
const identifier = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(value))
    throw new Error("Invalid explicit database identifier.");
  return `"${value}"`;
};
const literal = (value) => `'${value.replaceAll("'", "''")}'`;

export function assertProcessingSchema(schema, service) {
  const ticketsProcessorProfile = processingProfiles[service];
  if (!ticketsProcessorProfile) throw Error("Unknown explicit processing profile");
  if (
    createHash("sha256").update(schema).digest("hex") !== ticketsProcessorProfile.prismaSchemaSha256
  )
    throw new Error("Processing database profile requires schema review.");
}

/** Offline SQL preparation only. It never connects, creates roles, or changes PUBLIC. */
export function processingProfileStatements({
  role,
  database,
  service,
  schema = "public",
  acknowledgeProcessingAuthority = false,
}) {
  const ticketsProcessorProfile = processingProfiles[service];
  if (!ticketsProcessorProfile) throw Error("Unknown explicit processing profile");
  if (acknowledgeProcessingAuthority !== true)
    throw new Error(
      "Explicit acknowledgement required for the selected shared-primary capabilities and residuals; no activation approved.",
    );
  if (!new RegExp("^trixus_" + service.replaceAll("-", "_") + "_[a-z0-9_]+$").test(role))
    throw new Error("Use a dedicated role for the selected processing service.");
  const quotedRole = identifier(role),
    quotedSchema = identifier(schema),
    quotedDb = identifier(database);
  const reviewedFunctions = ticketsProcessorProfile.connectionMigration?.functions ?? [];
  if (reviewedFunctions.length && service !== "chat")
    throw Error("Connection migration is Chat-only");
  for (const routine of reviewedFunctions) {
    if (
      ![
        "public.plan_connection_migration(text,text,text,text)",
        "public.apply_connection_migration(text,text,text,text)",
        "public.connection_migration_remaining(text,text,text)",
      ].includes(routine.signature) ||
      routine.owner !== "trixus_connection_migrator" ||
      !/^[a-f0-9]{32}$/.test(routine.bodyMd5)
    )
      throw Error("Unreviewed connection migration routine");
  }
  const reviewedHelpers = ticketsProcessorProfile.connectionMigration?.helpers ?? [];
  if (reviewedFunctions.length && reviewedHelpers.length !== 3)
    throw Error("Missing reviewed migration helper closure");
  for (const helper of reviewedHelpers) {
    if (
      ![
        "trixus_connection_migration.assert_actor(text,text,text,text)",
        "trixus_connection_migration.payload(jsonb,text,text)",
        "trixus_connection_migration.state(text,text,text)",
      ].includes(helper.signature) ||
      helper.owner !== "trixus_connection_migrator" ||
      !/^[a-f0-9]{32}$/.test(helper.bodyMd5)
    )
      throw Error("Unreviewed migration helper");
  }
  const allowed = [];
  const grants = reviewedFunctions.map(
    (routine) => `GRANT EXECUTE ON FUNCTION ${routine.signature} TO ${quotedRole}`,
  );
  const allowedRelations = [];
  for (const entry of ticketsProcessorProfile.tables) {
    for (const privilege of entry.tableGrants ?? []) {
      if (
        privilege !== "DELETE" ||
        !ticketsProcessorProfile.allowedTableDeletes.includes(entry.table)
      )
        throw new Error("Unreviewed table privilege in provisioning manifest.");
      allowedRelations.push({ schema_name: schema, table_name: entry.table, privilege });
      grants.push(
        `GRANT DELETE ON TABLE ${quotedSchema}.${identifier(entry.table)} TO ${quotedRole}`,
      );
    }
    for (const [privilege, columns] of Object.entries(entry.grants)) {
      if (!["SELECT", "INSERT", "UPDATE"].includes(privilege) || !columns.length)
        throw new Error("Invalid Tickets privilege manifest.");
      const quotedColumns = columns.map(identifier);
      for (const column of columns)
        allowed.push({
          schema_name: schema,
          table_name: entry.table,
          column_name: column,
          privilege,
        });
      grants.push(
        `GRANT ${privilege} (${quotedColumns.join(", ")}) ON TABLE ${quotedSchema}.${identifier(entry.table)} TO ${quotedRole}`,
      );
    }
  }
  // Explicit Chat-owned namespace; no authority is inherited by the other processing profiles.
  for (const entry of ticketsProcessorProfile.sqlTables ?? []) {
    const waiting =
      service === "chat" &&
      entry.schema === "trixus_chat_waiting" &&
      entry.logicalOwner === "chat" &&
      ["configuration", "popup_checkpoints", "alert_receipts"].includes(entry.table);
    const botTables = {
      chat: ["flows", "releases", "bindings", "runs", "events", "audit"],
      "evolution-ingress": ["releases", "bindings", "runs", "events"],
      "chat-outbound": ["releases", "bindings", "runs"],
      "chat-inactivity": ["runs"],
    };
    const bot =
      entry.schema === "trixus_chat_bot" &&
      entry.logicalOwner === "chat" &&
      entry.purpose === "chat-bot-runtime" &&
      botTables[service]?.includes(entry.table);
    const workspace =
      ["chat", "chat-inactivity"].includes(service) &&
      entry.schema === "trixus_chat_workspace" &&
      entry.logicalOwner === "chat" &&
      ((service === "chat" &&
        entry.purpose === "personal-chat-workspace" &&
        entry.table === "responses") ||
        (service === "chat" &&
          entry.purpose === "tenant-shared-kanban" &&
          ["boards", "cards"].includes(entry.table)) ||
        (service === "chat" &&
          entry.purpose === "connection-removal-progress" &&
          entry.table === "connection_operations") ||
        (entry.purpose === "personal-chat-pins" && entry.table === "pins" && service === "chat") ||
        (entry.purpose === "selective-history-content" &&
          ["message_content_retention", "audio_transcriptions"].includes(entry.table)) ||
        (entry.purpose === "closed-history-retention" && entry.table === "history_retention") ||
        (["chat", "chat-inactivity"].includes(service) &&
          entry.purpose === "participant-consented-call-transcription" &&
          [
            "call_transcription_settings",
            "call_transcription_states",
            "call_transcription_chunks",
          ].includes(entry.table)) ||
        (["chat", "chat-inactivity"].includes(service) &&
          entry.purpose === "native-group-calls" &&
          ["group_call_rooms", "group_call_participants", "group_call_transcripts"].includes(
            entry.table,
          )) ||
        (service === "chat" &&
          entry.purpose === "native-call-admission" &&
          entry.table === "call_admissions") ||
        (service === "chat" &&
          entry.purpose === "manual-local-audio-transcription" &&
          entry.table === "audio_transcriptions"));
    const metaTables = {
      chat: ["apps", "bindings", "oauth_states", "template_requests", "audit"],
      "evolution-ingress": ["apps", "bindings"],
      "chat-outbound": ["apps", "bindings", "template_requests"],
    };
    const meta =
      entry.schema === "trixus_meta_cloud" &&
      entry.logicalOwner === "chat" &&
      entry.purpose === "official-meta-messaging" &&
      metaTables[service]?.includes(entry.table);
    if ((!waiting && !bot && !workspace && !meta) || (entry.tableGrants ?? []).length)
      throw Error("UNREVIEWED_CHAT_SQL_NAMESPACE");
    grants.push(`GRANT USAGE ON SCHEMA ${identifier(entry.schema)} TO ${quotedRole}`);
    for (const [privilege, columns] of Object.entries(entry.grants)) {
      if (!["SELECT", "INSERT", "UPDATE"].includes(privilege) || !columns.length)
        throw Error("CHAT_WAITING_COLUMN_AUTHORITY_REQUIRED");
      for (const column of columns)
        allowed.push({
          schema_name: entry.schema,
          table_name: entry.table,
          column_name: column,
          privilege,
        });
      grants.push(
        `GRANT ${privilege} (${columns.map(identifier).join(", ")}) ON TABLE ${identifier(entry.schema)}.${identifier(entry.table)} TO ${quotedRole}`,
      );
    }
  }
  const guard = `DO $processing_profile$
DECLARE target oid; obj record; requested_privilege text;
allowed jsonb := ${literal(JSON.stringify(allowed))}::jsonb;
allowed_relations jsonb := ${literal(JSON.stringify(allowedRelations))}::jsonb;
reviewed_helpers jsonb := ${literal(JSON.stringify(reviewedHelpers))}::jsonb;
reviewed_functions jsonb := ${literal(JSON.stringify(reviewedFunctions))}::jsonb;
BEGIN
  IF current_database() <> ${literal(database)} THEN RAISE EXCEPTION 'Wrong explicit profile database'; END IF;
  SELECT oid INTO target FROM pg_roles WHERE rolname = ${literal(role)};
  IF target IS NULL THEN RAISE EXCEPTION 'Create a dedicated role administratively before preparation'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE oid = target AND
    (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit OR NOT rolcanlogin))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = target)
    OR EXISTS (SELECT 1 FROM pg_shdepend WHERE refclassid = 'pg_authid'::regclass AND refobjid = target AND deptype = 'o')
  THEN RAISE EXCEPTION 'Runtime role has ownership, membership or administrative capabilities'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND a.grantee = 0)
    OR EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(a.attacl) acl
      WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND acl.grantee = 0)
  THEN RAISE EXCEPTION 'PUBLIC relation privileges require administrative review'; END IF;
  IF has_database_privilege(target, current_database(), 'CREATE') OR has_database_privilege(target, current_database(), 'TEMP')
  THEN RAISE EXCEPTION 'Runtime has CREATE/TEMP via direct or PUBLIC grants; review administratively'; END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE left(nspname, 3) <> 'pg_' AND nspname <> 'information_schema'
    AND has_schema_privilege(target, oid, 'CREATE'))
  THEN RAISE EXCEPTION 'Runtime has schema CREATE capability'; END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND p.prosecdef
    AND has_function_privilege(target, p.oid, 'EXECUTE')
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(reviewed_functions) f(signature text, owner text, "bodyMd5" text)
      JOIN pg_roles o ON o.rolname=f.owner
      WHERE p.oid=to_regprocedure(f.signature) AND p.proowner=o.oid AND md5(p.prosrc)=f."bodyMd5"
      AND p.proconfig=ARRAY['search_path=pg_catalog'] AND NOT(o.rolcanlogin OR o.rolsuper OR o.rolcreatedb OR o.rolcreaterole OR o.rolinherit OR o.rolbypassrls OR o.rolreplication)
      AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=o.oid OR roleid=o.oid)))
  THEN RAISE EXCEPTION 'Runtime can execute an unreviewed SECURITY DEFINER routine'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(reviewed_helpers) f(signature text, owner text, "bodyMd5" text)
    WHERE NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner
      WHERE p.oid=to_regprocedure(f.signature) AND o.rolname=f.owner AND md5(p.prosrc)=f."bodyMd5"
      AND p.proconfig=ARRAY['search_path=pg_catalog'] AND NOT p.prosecdef
      AND NOT has_function_privilege(target,p.oid,'EXECUTE')))
  THEN RAISE EXCEPTION 'Migration helper differs from reviewed closure or is exposed'; END IF;
  IF EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclobjtype IN ('r','S') AND a.grantee IN (0, target))
  THEN RAISE EXCEPTION 'Runtime or PUBLIC has future table/sequence default grants'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE left(n.nspname, 3) <> 'pg_'
    AND a.grantee = target AND a.is_grantable)
  THEN RAISE EXCEPTION 'Runtime has grant options'; END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(a.attacl) acl
    WHERE left(n.nspname, 3) <> 'pg_' AND acl.grantee = target AND acl.is_grantable)
  THEN RAISE EXCEPTION 'Runtime has column grant options'; END IF;
  FOR obj IN SELECT c.oid, n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
  LOOP
    IF obj.relname IS NULL THEN RAISE EXCEPTION 'Invalid relation'; END IF;
    IF (SELECT relkind FROM pg_class WHERE oid = obj.oid) = 'S' THEN
      IF has_sequence_privilege(target, obj.oid, 'USAGE, SELECT, UPDATE') THEN RAISE EXCEPTION 'Runtime has sequence privileges'; END IF;
    ELSE
      FOR requested_privilege IN SELECT unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) LOOP
        IF has_table_privilege(target, obj.oid, requested_privilege)
          AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(allowed_relations) AS x(schema_name text, table_name text, privilege text)
            WHERE x.schema_name = obj.nspname AND x.table_name = obj.relname AND x.privilege = requested_privilege)
        THEN RAISE EXCEPTION 'Runtime has unexpected relation privileges: % %', obj.relname, requested_privilege; END IF;
      END LOOP;
      FOR requested_privilege IN SELECT unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) LOOP
        IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = obj.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND has_column_privilege(target, obj.oid, a.attnum, requested_privilege)
          AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(allowed) AS x(schema_name text, table_name text, column_name text, privilege text)
            WHERE x.schema_name = obj.nspname AND x.table_name = obj.relname AND x.column_name = a.attname AND x.privilege = requested_privilege))
        THEN RAISE EXCEPTION 'Runtime has unexpected column privileges: % %', obj.relname, requested_privilege; END IF;
      END LOOP;
    END IF;
  END LOOP;
END $processing_profile$`;
  return [
    "SET LOCAL search_path = pg_catalog",
    guard,
    `GRANT CONNECT ON DATABASE ${quotedDb} TO ${quotedRole}`,
    `GRANT USAGE ON SCHEMA ${quotedSchema} TO ${quotedRole}`,
    ...grants,
  ];
}
