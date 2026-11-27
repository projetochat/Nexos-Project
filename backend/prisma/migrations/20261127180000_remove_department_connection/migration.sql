BEGIN;
-- Apply only after all consumers and migration functions use access-profile scopes.
-- Preserve an authenticated data/schema backup before this contract step.
DROP TABLE public.department_messaging_connections;
COMMIT;
