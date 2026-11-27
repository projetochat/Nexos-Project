BEGIN;
-- Stronger immutable-origin unique indexes and one-current-request guard already exist.
DROP INDEX public."messages_tenantId_connectionId_externalMessageId_key";
DROP INDEX public."messages_tenantId_connectionId_providerMessageId_key";
DROP INDEX public."messaging_history_imports_connectionId_kind_key";
-- Immutable origins replace the former suffix workaround. Never rewrite IDs.
DROP TRIGGER IF EXISTS reconcile_duplicate_message_ids_on_connection_move ON public.messages;
DROP TRIGGER IF EXISTS rewrite_quoted_provider_ids_on_connection_move ON public.messages;
COMMIT;
