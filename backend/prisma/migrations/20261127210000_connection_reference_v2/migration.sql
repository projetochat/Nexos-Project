BEGIN;
-- Existing references keep their previous format. Only new rows inherit v2.
ALTER TABLE public.messaging_connections ADD COLUMN "referenceFormatVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.messaging_connections ALTER COLUMN "referenceFormatVersion" SET DEFAULT 2;
ALTER TABLE public.messaging_connections ADD CONSTRAINT connection_reference_format_version CHECK("referenceFormatVersion" IN(1,2));
DO $$ DECLARE r RECORD; BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname !~ '^pg_' AND rolname<>'postgres' LOOP
  IF has_column_privilege(r.rolname,'public.messaging_connections','id','SELECT') THEN EXECUTE format('GRANT SELECT("referenceFormatVersion") ON public.messaging_connections TO %I',r.rolname); END IF;
  IF has_column_privilege(r.rolname,'public.messaging_connections','id','INSERT') THEN EXECUTE format('GRANT INSERT("referenceFormatVersion") ON public.messaging_connections TO %I',r.rolname); END IF;
 END LOOP;
END $$;
COMMIT;
