import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const controlAdminProfile = JSON.parse(
  readFileSync(new URL("./control-admin-db-profile.json", import.meta.url), "utf8"),
);
const identifier = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(value))
    throw new Error("Invalid explicit database identifier.");
  return `"${value}"`;
};
const literal = (value) => `'${value.replaceAll("'", "''")}'`;

export function assertControlAdminSchema(schema) {
  if (createHash("sha256").update(schema).digest("hex") !== controlAdminProfile.prismaSchemaSha256)
    throw new Error("Control database profile requires schema review.");
}

/** Offline SQL preparation only. It never connects, creates roles, or changes PUBLIC. */
export function controlAdminProfileStatements({
  role,
  database,
  schema = "public",
  acknowledgeControlAuthority = false,
}) {
  if (acknowledgeControlAuthority !== true)
    throw new Error(
      "Explicit acknowledgement required for technical Control, lifecycle/bootstrap/settings authority and explicit legacy lifecycle/root-link/finance deletes with shared-primary residual authority; no activation approved.",
    );
  if (!/^trixus_control_admin_runtime_[a-z0-9_]+$/.test(role))
    throw new Error("Use a dedicated Control role.");
  const quotedRole = identifier(role),
    quotedSchema = identifier(schema),
    quotedDb = identifier(database);
  const cleanup = controlAdminProfile.exclusiveLoginCleanup;
  const migrationPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../",
    cleanup?.migrationFile ?? "",
  );
  if (
    cleanup?.signature !== "public.delete_tenant_with_exclusive_logins(text)" ||
    createHash("sha256").update(readFileSync(migrationPath)).digest("hex") !==
      cleanup.migrationSha256
  )
    throw Error("Tenant login cleanup requires exact migration review.");
  const body = /AS \$exclusive_logins\$([\s\S]*?)\$exclusive_logins\$;/.exec(
    readFileSync(migrationPath, "utf8"),
  )?.[1];
  if (!body || createHash("md5").update(body).digest("hex") !== cleanup.sourceMd5)
    throw Error("Tenant login cleanup body drift.");
  const allowed = [];
  const grants = [
    `GRANT EXECUTE ON FUNCTION public.delete_tenant_with_exclusive_logins(text) TO ${quotedRole}`,
  ];
  const allowedRelations = [];
  for (const entry of controlAdminProfile.tables) {
    for (const privilege of entry.tableGrants ?? []) {
      if (
        privilege !== "DELETE" ||
        ![
          "role_permissions",
          "customer_commercial_profiles",
          "plans",
          "invoices",
          "tenant_subscriptions",
          "subscription_revisions",
          "tenants",
          "task_history",
          "task_deliveries",
          "task_occurrences",
        ].includes(entry.table)
      )
        throw new Error("Unreviewed table privilege in provisioning manifest.");
      allowedRelations.push({ schema_name: schema, table_name: entry.table, privilege });
      grants.push(
        `GRANT DELETE ON TABLE ${quotedSchema}.${identifier(entry.table)} TO ${quotedRole}`,
      );
    }
    for (const [privilege, columns] of Object.entries(entry.grants)) {
      if (!["SELECT", "INSERT", "UPDATE"].includes(privilege) || !columns.length)
        throw new Error("Invalid Control privilege manifest.");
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
  for (const entry of controlAdminProfile.sqlTables ?? []) {
    const names = [
      "history",
      "occurrences",
      "events",
      "rules",
      "vehicle_bindings",
      "dashboard_configurations",
      "configuration_history",
      "integrations",
    ];
    if (
      entry.schema !== "trixus_telemetry" ||
      !names.includes(entry.table) ||
      entry.purpose !== "existing-explicit-tenant-deletion" ||
      JSON.stringify(entry.grants) !== JSON.stringify({ SELECT: ["tenant_id"] }) ||
      JSON.stringify(entry.tableGrants) !== JSON.stringify(["DELETE"])
    )
      throw Error("UNREVIEWED_TELEMETRY_LIFECYCLE_AUTHORITY");
    grants.push(`GRANT USAGE ON SCHEMA trixus_telemetry TO ${quotedRole}`);
    allowedRelations.push({
      schema_name: entry.schema,
      table_name: entry.table,
      privilege: "DELETE",
    });
    allowed.push({
      schema_name: entry.schema,
      table_name: entry.table,
      column_name: "tenant_id",
      privilege: "SELECT",
    });
    grants.push(
      `GRANT SELECT (tenant_id),DELETE ON TABLE trixus_telemetry.${identifier(entry.table)} TO ${quotedRole}`,
    );
  }
  const guard = `DO $control_runtime_profile$
DECLARE target oid; obj record; requested_privilege text;
allowed jsonb := ${literal(JSON.stringify(allowed))}::jsonb;
allowed_relations jsonb := ${literal(JSON.stringify(allowedRelations))}::jsonb;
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
  IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_roles owner ON owner.oid=p.proowner JOIN pg_language lang ON lang.oid=p.prolang
    WHERE p.oid=to_regprocedure('public.delete_tenant_with_exclusive_logins(text)')AND p.prosecdef AND p.prokind='f' AND p.provolatile='v' AND lang.lanname='plpgsql' AND p.prorettype='jsonb'::regtype AND owner.rolname='postgres'
    AND p.proconfig=ARRAY['search_path=pg_catalog']::text[] AND md5(p.prosrc)=${literal(cleanup.sourceMd5)}
    AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'))
  THEN RAISE EXCEPTION 'Tenant exclusive login cleanup is missing or changed';END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND p.prosecdef
    AND has_function_privilege(target, p.oid, 'EXECUTE') AND p.oid<>to_regprocedure('public.delete_tenant_with_exclusive_logins(text)'))
  THEN RAISE EXCEPTION 'Runtime can execute an unreviewed SECURITY DEFINER routine'; END IF;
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
END $control_runtime_profile$`;
  return [
    "SET LOCAL search_path = pg_catalog",
    guard,
    `GRANT CONNECT ON DATABASE ${quotedDb} TO ${quotedRole}`,
    `GRANT USAGE ON SCHEMA ${quotedSchema} TO ${quotedRole}`,
    ...grants,
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (
    args.length !== 7 ||
    args[0] !== "--role" ||
    args[2] !== "--database" ||
    args[4] !== "--output" ||
    args[6] !== "--acknowledge-control-admin-authority"
  )
    throw new Error(
      "Usage: --role <dedicated-role> --database <explicit-db> --output <sql-file> --acknowledge-control-admin-authority",
    );
  assertControlAdminSchema(
    readFileSync(new URL("../../backend/prisma/schema.prisma", import.meta.url), "utf8"),
  );
  const statements = controlAdminProfileStatements({
    role: args[1],
    database: args[3],
    acknowledgeControlAuthority: true,
  });
  writeFileSync(
    resolve(args[5]),
    `-- Prepared only; requires administrative review, dedicated role and safe PUBLIC/default privileges. Technical Control and bootstrap authority with residual cross-domain writes; no activation approved.\nBEGIN;\n${statements.join(";\n")};\nCOMMIT;\n`,
    { flag: "wx" },
  );
  process.stdout.write(
    JSON.stringify({ generated: true, statements: statements.length, databaseConnection: false }) +
      "\n",
  );
}
