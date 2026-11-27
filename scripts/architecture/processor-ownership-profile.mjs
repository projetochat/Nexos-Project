/** Offline SQL only; operator separately creates a dedicated non-owner LOGIN role. */
export function processorOwnershipStatements({ role, database }) {
  if (
    !/^trixus_processor_owner_[a-z0-9_]+$/.test(role) ||
    !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(database)
  )
    throw Error("Explicit dedicated ownership role/database required");
  const r = '"' + role + '"',
    d = '"' + database + '"';
  return [
    `DO $$ BEGIN IF current_database() <> '${database}' THEN RAISE EXCEPTION 'Wrong explicit ownership database'; END IF; IF EXISTS(SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE d.defaclobjtype IN ('r','S') AND a.grantee IN (0,(SELECT oid FROM pg_roles WHERE rolname='${role}'))) OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE n.nspname='public' AND a.grantee=0) OR EXISTS(SELECT 1 FROM pg_attribute att JOIN pg_class c ON c.oid=att.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(att.attacl) a WHERE n.nspname='public' AND a.grantee=0) THEN RAISE EXCEPTION 'PUBLIC or future data grants require review'; END IF; END $$`,
    `DO $$ DECLARE target oid; BEGIN SELECT oid INTO target FROM pg_roles WHERE rolname='${role}'; IF target IS NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE oid=target AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit OR NOT rolcanlogin)) OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=target) OR EXISTS(SELECT 1 FROM pg_shdepend WHERE refclassid='pg_authid'::regclass AND refobjid=target AND deptype='o') THEN RAISE EXCEPTION 'Unsafe processor control role'; END IF; IF has_database_privilege(target,current_database(),'CREATE,TEMP') OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='public' AND has_schema_privilege(target,oid,'CREATE')) THEN RAISE EXCEPTION 'Review PUBLIC CREATE/TEMP before provisioning'; END IF; END $$`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${r}`,
    `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${r}`,
    `DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND (has_any_column_privilege('${role}',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('${role}',c.oid,'DELETE,TRUNCATE,TRIGGER'))) THEN RAISE EXCEPTION 'Control credential retains data capability'; END IF; END $$`,
    `GRANT CONNECT ON DATABASE ${d} TO ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    `GRANT EXECUTE ON FUNCTION public.processor_claim(text,text,bigint,text,text,integer),public.processor_renew(text,bigint,text,integer),public.processor_drain(text,bigint,text,boolean) TO ${r}`,
  ];
}
