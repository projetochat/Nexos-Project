import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const identityProfile = JSON.parse(
  readFileSync(new URL("./identity-db-profile.json", import.meta.url), "utf8"),
);
const identifier = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(value))
    throw new Error("Invalid explicit database identifier.");
  return `"${value}"`;
};
const literal = (value) => `'${value.replaceAll("'", "''")}'`;

export function assertIdentitySchema(schema) {
  if (createHash("sha256").update(schema).digest("hex") !== identityProfile.prismaSchemaSha256)
    throw new Error("Identity database profile requires schema review.");
}

/** Offline SQL preparation only. It never connects, creates roles, or changes PUBLIC. */
export function identityProfileStatements({
  role,
  database,
  schema = "public",
  acknowledgeIdentityAuthority = false,
}) {
  if (acknowledgeIdentityAuthority !== true)
    throw new Error(
      "Explicit acknowledgement required for credential/reset/invitation authority, default new-user platformRole INSERT, explicit identity lifecycle DELETE, snapshot/name preservation and cross-domain session/Portal/outbox writes; no activation approved.",
    );
  if (!/^trixus_identity_runtime_[a-z0-9_]+$/.test(role))
    throw new Error("Use a dedicated Identity role.");
  const quotedRole = identifier(role),
    quotedSchema = identifier(schema),
    quotedDb = identifier(database);
  const claim = identityProfile.originalAdministratorClaim;
  const migrationPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../",
    claim?.migrationFile ?? "",
  );
  if (
    claim?.signature !== "public.claim_original_tenant_administrator(text,text,text)" ||
    createHash("sha256").update(readFileSync(migrationPath)).digest("hex") !== claim.migrationSha256
  )
    throw new Error("Original administrator claim requires exact migration review.");
  const claimBody = /AS \$original_admin\$([\s\S]*?)\$original_admin\$;/.exec(
    readFileSync(migrationPath, "utf8"),
  )?.[1];
  if (!claimBody || createHash("md5").update(claimBody).digest("hex") !== claim.sourceMd5)
    throw new Error("Original administrator claim body drift.");
  const allowed = [];
  const grants = [
    `GRANT EXECUTE ON FUNCTION public.claim_original_tenant_administrator(text,text,text) TO ${quotedRole}`,
  ];
  const allowedRelations = [];
  for (const entry of identityProfile.tables) {
    for (const privilege of entry.tableGrants ?? []) {
      if (
        privilege !== "DELETE" ||
        ![
          "department_memberships",
          "membership_chat_department_preferences",
          "users",
          "tenant_memberships",
          "roles",
          "role_permissions",
          "user_invitations",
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
        throw new Error("Invalid Identity privilege manifest.");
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
  const guard = `DO $identity_runtime_profile$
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
  IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_roles owner ON owner.oid=p.proowner
    JOIN pg_language lang ON lang.oid=p.prolang
    WHERE p.oid=to_regprocedure('public.claim_original_tenant_administrator(text,text,text)')
      AND p.prosecdef AND p.prokind='f' AND p.provolatile='v' AND lang.lanname='plpgsql'
      AND p.prorettype='jsonb'::regtype AND owner.rolname='postgres'
      AND p.proconfig=ARRAY['search_path=pg_catalog']::text[] AND md5(p.prosrc)=${literal(claim.sourceMd5)}
      AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'))
  THEN RAISE EXCEPTION 'Original administrator claim function is missing or changed'; END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND p.prosecdef
    AND has_function_privilege(target, p.oid, 'EXECUTE')
    AND p.oid <> to_regprocedure('public.claim_original_tenant_administrator(text,text,text)'))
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
END $identity_runtime_profile$`;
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
    args[6] !== "--acknowledge-identity-authority"
  )
    throw new Error(
      "Usage: --role <dedicated-role> --database <explicit-db> --output <sql-file> --acknowledge-identity-authority",
    );
  assertIdentitySchema(
    readFileSync(new URL("../../backend/prisma/schema.prisma", import.meta.url), "utf8"),
  );
  const statements = identityProfileStatements({
    role: args[1],
    database: args[3],
    acknowledgeIdentityAuthority: true,
  });
  writeFileSync(
    resolve(args[5]),
    `-- Prepared only; requires administrative review, dedicated role and safe PUBLIC/default privileges. Identity credential/reset/invitation authority including residual default role INSERT and cross-domain writes; no activation approved.\nBEGIN;\n${statements.join(";\n")};\nCOMMIT;\n`,
    { flag: "wx" },
  );
  process.stdout.write(
    JSON.stringify({ generated: true, statements: statements.length, databaseConnection: false }) +
      "\n",
  );
}
