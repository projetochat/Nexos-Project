BEGIN;
-- Never silently replace a distinct authentication identity during unification.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "task_smtp_accounts" WHERE "username" <> "fromAddress") THEN
  RAISE EXCEPTION 'SMTP email unification requires explicit reconciliation of distinct username/sender accounts';
 END IF;
END $$;
UPDATE "task_smtp_accounts" SET "fromName"="name" WHERE btrim("fromName")='';
ALTER TABLE "task_smtp_accounts" DROP COLUMN "name", DROP COLUMN "username";
ALTER TABLE "task_smtp_accounts" RENAME COLUMN "fromAddress" TO "email";
-- Historical proof fingerprints are retained; v2 requires a new explicit test.
COMMIT;
