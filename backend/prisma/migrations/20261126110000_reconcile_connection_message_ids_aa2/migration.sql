BEGIN;
CREATE OR REPLACE FUNCTION trixus_connection_migration.state(t TEXT,s TEXT,d TEXT) RETURNS JSONB
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE src RECORD; dst RECORD; blocked JSONB='[]'::jsonb; counts JSONB; fingerprint TEXT;
BEGIN
 SELECT * INTO src FROM public.messaging_connections WHERE id=s AND "tenantId"=t;
 SELECT * INTO dst FROM public.messaging_connections WHERE id=d AND "tenantId"=t;
 IF src.id IS NULL OR dst.id IS NULL OR s=d THEN RAISE EXCEPTION 'Selecione duas instâncias diferentes da mesma empresa.'; END IF;
 -- Source admission is atomically disabled by apply under both connection locks.
 IF dst."archivedAt" IS NOT NULL OR dst.status='REMOVED' OR NOT dst."serviceEnabled" THEN blocked=blocked||jsonb_build_array('A instância de destino não está disponível.'); END IF;
 IF src."providerType"<>dst."providerType" THEN blocked=blocked||jsonb_build_array('As instâncias devem usar o mesmo provedor.'); END IF;
 IF EXISTS(SELECT 1 FROM public.conversations x JOIN public.conversations y ON y."tenantId"=t AND y."connectionId"=d AND y."contactId"=x."contactId" AND y.status<>'FECHADA' AND y."archivedAt" IS NULL WHERE x."tenantId"=t AND x."connectionId"=s AND x.status<>'FECHADA' AND x."archivedAt" IS NULL) THEN blocked=blocked||jsonb_build_array('Há atendimentos ativos do mesmo contato nas duas instâncias. Encerre um deles antes de migrar; os históricos serão preservados separados.'); END IF;
 IF EXISTS(SELECT 1 FROM public.conversations x JOIN public.conversations y ON y."tenantId"=t AND y."connectionId"=d AND y."externalChatId"=x."externalChatId" AND y."conversationType"='GROUP' AND y."archivedAt" IS NULL WHERE x."tenantId"=t AND x."connectionId"=s AND x."conversationType"='GROUP' AND x."archivedAt" IS NULL AND x."externalChatId" IS NOT NULL) THEN blocked=blocked||jsonb_build_array('Há conversas do mesmo grupo nas duas instâncias. Revise os vínculos antes de migrar para preservar o destino das próximas mensagens.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messaging_history_imports x JOIN public.messaging_history_imports y ON y."connectionId"=d AND y.kind=x.kind WHERE x."connectionId"=s AND x."tenantId"=t) THEN blocked=blocked||jsonb_build_array('As duas instâncias possuem controles de importação do mesmo tipo. Revise-os antes de migrar.'); END IF;
 IF EXISTS(SELECT 1 FROM trixus_chat_bot.bindings x JOIN trixus_chat_bot.bindings y ON y.tenant_id=t AND y.connection_id=d WHERE x.tenant_id=t AND x.connection_id=s AND x.release_id<>y.release_id) THEN blocked=blocked||jsonb_build_array('As instâncias possuem configurações de Bot diferentes. Desvincule uma delas antes de migrar.'); END IF;
 counts=jsonb_build_object(
 'conversations',(SELECT count(*) FROM public.conversations WHERE "tenantId"=t AND "connectionId"=s),
 'messages',(SELECT count(*) FROM public.messages WHERE "tenantId"=t AND "connectionId"=s),
 'messageIdsReconciled',(SELECT count(DISTINCT x.id) FROM public.messages x JOIN public.messages y ON y."tenantId"=t AND y."connectionId"=d AND ((x."externalMessageId" IS NOT NULL AND x."externalMessageId"=y."externalMessageId") OR (x."providerMessageId" IS NOT NULL AND x."providerMessageId"=y."providerMessageId")) WHERE x."tenantId"=t AND x."connectionId"=s),
 'departments',(SELECT count(*) FROM public.department_messaging_connections WHERE "tenantId"=t AND "connectionId"=s),
 'contacts',(SELECT count(*) FROM public.contacts WHERE "tenantId"=t AND (instance IN(s,src."externalReference") OR "instanceIds" && ARRAY[s,src."externalReference"])),
 'accessProfiles',(SELECT count(*) FROM public.roles WHERE "tenantId"=t AND (metadata->'connectionIds' ? s OR metadata->'chatScopes' @> jsonb_build_array(jsonb_build_object('connectionId',s)))),
 'campaigns',(SELECT count(*) FROM public.campaigns WHERE "tenantId"=t AND "connectionId"=s),
 'schedules',(SELECT count(*) FROM public.schedules WHERE "tenantId"=t AND "connectionId"=s),
 'tasks',(SELECT count(*) FROM public.task_definitions WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload));
 fingerprint=md5(jsonb_build_object('source',to_jsonb(src),'destination',to_jsonb(dst),'counts',counts,
 'conversations',(SELECT md5(coalesce(string_agg(id||"updatedAt"::text,'' ORDER BY id),'')) FROM public.conversations WHERE "tenantId"=t AND "connectionId" IN(s,d)),
 'messages',(SELECT md5(coalesce(string_agg(id||"updatedAt"::text||coalesce("externalMessageId",'')||coalesce("providerMessageId",'')||coalesce("quotedProviderMessageId",''),'' ORDER BY id),'')) FROM public.messages WHERE "tenantId"=t AND "connectionId" IN(s,d)),
 'roles',(SELECT md5(coalesce(string_agg(id||coalesce(metadata::text,''),'' ORDER BY id),'')) FROM public.roles WHERE "tenantId"=t),
 'tasks',(SELECT md5(coalesce(string_agg(id||version::text,'' ORDER BY id),'')) FROM public.task_definitions WHERE "tenantId"=t AND payload#>>'{input,channels,whatsapp,connectionId}' IN(s,d)))::text);
 fingerprint=md5(fingerprint||jsonb_build_object('contacts',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.contacts r WHERE r."tenantId"=t AND (instance IN(s,src."externalReference") OR "instanceIds" && ARRAY[s,src."externalReference"])),'department_messaging_connections',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.department_messaging_connections r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'product_connection_access',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.product_connection_access r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'messaging_history_imports',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.messaging_history_imports r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'campaigns',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.campaigns r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'schedules',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.schedules r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'notifications',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.notifications r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'task_definitions',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_definitions r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload)),'task_deliveries',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_deliveries r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload)),'task_occurrences',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_occurrences r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(snapshot,s,d) IS DISTINCT FROM snapshot OR trixus_connection_migration.payload(snapshot,d,s) IS DISTINCT FROM snapshot)),'bot',(SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY connection_id),''))FROM trixus_chat_bot.bindings r WHERE tenant_id=t AND connection_id IN(s,d)))::text);
 RETURN jsonb_build_object('counts',counts,'blockedReasons',blocked,'fingerprint',fingerprint,'sourceName',src.name,'destinationName',dst.name);
END $$;
ALTER FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) FROM PUBLIC;

GRANT UPDATE ("externalMessageId","providerMessageId","quotedProviderMessageId") ON public.messages TO trixus_connection_migrator;

CREATE OR REPLACE FUNCTION trixus_connection_migration.reconcile_duplicate_message_ids()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE next_external TEXT; next_provider TEXT;
BEGIN
 IF NEW."connectionId" IS NOT DISTINCT FROM OLD."connectionId" OR NEW."connectionId" IS NULL OR OLD."connectionId" IS NULL THEN
  RETURN NEW;
 END IF;
 IF NEW."externalMessageId" IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.messages x WHERE x."tenantId"=NEW."tenantId" AND x."connectionId"=NEW."connectionId"
   AND x."externalMessageId"=NEW."externalMessageId" AND x.id<>NEW.id
 ) THEN
  next_external=NEW."externalMessageId"||'aa2';
  IF EXISTS(SELECT 1 FROM public.messages x WHERE x."tenantId"=NEW."tenantId" AND x."connectionId" IN(OLD."connectionId",NEW."connectionId")
   AND x."externalMessageId"=next_external AND x.id<>NEW.id) THEN
   RAISE EXCEPTION 'Não foi possível acrescentar aa2 ao identificador externo sem criar outra duplicidade.';
  END IF;
  NEW."externalMessageId"=next_external;
 END IF;
 IF NEW."providerMessageId" IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.messages x WHERE x."tenantId"=NEW."tenantId" AND x."connectionId"=NEW."connectionId"
   AND x."providerMessageId"=NEW."providerMessageId" AND x.id<>NEW.id
 ) THEN
  next_provider=NEW."providerMessageId"||'aa2';
  IF EXISTS(SELECT 1 FROM public.messages x WHERE x."tenantId"=NEW."tenantId" AND x."connectionId" IN(OLD."connectionId",NEW."connectionId")
   AND x."providerMessageId"=next_provider AND x.id<>NEW.id) THEN
   RAISE EXCEPTION 'Não foi possível acrescentar aa2 ao identificador do provedor sem criar outra duplicidade.';
  END IF;
  NEW."providerMessageId"=next_provider;
 END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION trixus_connection_migration.reconcile_duplicate_message_ids() OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.reconcile_duplicate_message_ids() FROM PUBLIC;
DROP TRIGGER IF EXISTS reconcile_duplicate_message_ids_on_connection_move ON public.messages;
CREATE TRIGGER reconcile_duplicate_message_ids_on_connection_move
 BEFORE UPDATE OF "connectionId" ON public.messages
 FOR EACH ROW EXECUTE FUNCTION trixus_connection_migration.reconcile_duplicate_message_ids();

CREATE OR REPLACE FUNCTION trixus_connection_migration.rewrite_quoted_provider_ids()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NULL; END IF;
 UPDATE public.messages quoted SET "quotedProviderMessageId" = CASE
  WHEN old_message."providerMessageId" IS NOT NULL AND quoted."quotedProviderMessageId"=old_message."providerMessageId"
   AND new_message."providerMessageId" IS DISTINCT FROM old_message."providerMessageId" THEN new_message."providerMessageId"
  WHEN old_message."externalMessageId" IS NOT NULL AND quoted."quotedProviderMessageId"=old_message."externalMessageId"
   AND new_message."externalMessageId" IS DISTINCT FROM old_message."externalMessageId" THEN new_message."externalMessageId"
  ELSE quoted."quotedProviderMessageId" END
 FROM old_rows old_message JOIN new_rows new_message ON new_message.id=old_message.id AND new_message."tenantId"=old_message."tenantId"
 WHERE old_message."connectionId" IS DISTINCT FROM new_message."connectionId"
  AND quoted."tenantId"=old_message."tenantId" AND quoted."conversationId"=old_message."conversationId"
  AND quoted."quotedProviderMessageId" IN(old_message."providerMessageId",old_message."externalMessageId")
  AND (new_message."providerMessageId" IS DISTINCT FROM old_message."providerMessageId"
   OR new_message."externalMessageId" IS DISTINCT FROM old_message."externalMessageId");
 RETURN NULL;
END $$;
ALTER FUNCTION trixus_connection_migration.rewrite_quoted_provider_ids() OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.rewrite_quoted_provider_ids() FROM PUBLIC;
DROP TRIGGER IF EXISTS rewrite_quoted_provider_ids_on_connection_move ON public.messages;
CREATE TRIGGER rewrite_quoted_provider_ids_on_connection_move
 AFTER UPDATE ON public.messages
 REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
 FOR EACH STATEMENT EXECUTE FUNCTION trixus_connection_migration.rewrite_quoted_provider_ids();
COMMIT;
