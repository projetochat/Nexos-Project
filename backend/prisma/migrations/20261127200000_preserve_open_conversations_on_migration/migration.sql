BEGIN;
-- Preserve separate ongoing conversations and their statuses during instance replacement.
CREATE OR REPLACE FUNCTION trixus_connection_migration.state(t TEXT,s TEXT,d TEXT) RETURNS JSONB
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE src RECORD; dst RECORD; blocked JSONB='[]'::jsonb; counts JSONB; fingerprint TEXT;
BEGIN
 SELECT * INTO src FROM public.messaging_connections WHERE id=s AND "tenantId"=t;
 SELECT * INTO dst FROM public.messaging_connections WHERE id=d AND "tenantId"=t;
 IF src.id IS NULL OR dst.id IS NULL OR s=d THEN RAISE EXCEPTION 'Selecione duas instâncias diferentes da mesma empresa.'; END IF;
 -- Source admission is atomically disabled by apply under both connection locks.
 IF dst."archivedAt" IS NOT NULL OR dst.status='REMOVED' THEN blocked=blocked||jsonb_build_array('A instância de destino foi removida.'); END IF;
 IF src."providerType"<>dst."providerType" THEN blocked=blocked||jsonb_build_array('As instâncias devem usar o mesmo provedor.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messages x JOIN public.messages y ON y."tenantId"=t AND y."connectionId"=d AND ((x."externalMessageId" IS NOT NULL AND x."externalMessageId"=y."externalMessageId") OR (x."providerMessageId" IS NOT NULL AND x."providerMessageId"=y."providerMessageId")) WHERE x."tenantId"=t AND x."connectionId"=s) THEN blocked=blocked||jsonb_build_array('Há identificadores de mensagens repetidos no destino. Nenhuma mensagem será apagada ou mesclada.'); END IF;
 IF EXISTS(SELECT 1 FROM public.conversations x JOIN public.conversations y ON y."tenantId"=t AND y."connectionId"=d AND y."externalChatId"=x."externalChatId" AND y."conversationType"='GROUP' AND y."archivedAt" IS NULL WHERE x."tenantId"=t AND x."connectionId"=s AND x."conversationType"='GROUP' AND x."archivedAt" IS NULL AND x."externalChatId" IS NOT NULL) THEN blocked=blocked||jsonb_build_array('Há conversas do mesmo grupo nas duas instâncias. Revise os vínculos antes de migrar para preservar o destino das próximas mensagens.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messaging_history_imports x JOIN public.messaging_history_imports y ON y."connectionId"=d AND y.kind=x.kind WHERE x."connectionId"=s AND x."tenantId"=t) THEN blocked=blocked||jsonb_build_array('As duas instâncias possuem controles de importação do mesmo tipo. Revise-os antes de migrar.'); END IF;

 counts=jsonb_build_object(
 'conversations',(SELECT count(*) FROM public.conversations WHERE "tenantId"=t AND "connectionId"=s),
 'messages',(SELECT count(*) FROM public.messages WHERE "tenantId"=t AND "connectionId"=s),
 'departments',(SELECT count(*) FROM public.membership_chat_department_preferences WHERE "tenantId"=t AND "connectionId"=s),
 'contacts',(SELECT count(*) FROM public.contacts WHERE "tenantId"=t AND (instance IN(s,src."externalReference") OR "instanceIds" && ARRAY[s,src."externalReference"])),
 'accessProfiles',(SELECT count(*) FROM public.roles WHERE "tenantId"=t AND (metadata->'connectionIds' ? s OR metadata->'chatScopes' @> jsonb_build_array(jsonb_build_object('connectionId',s)))),
 'campaigns',(SELECT count(*) FROM public.campaigns WHERE "tenantId"=t AND "connectionId"=s),
 'schedules',(SELECT count(*) FROM public.schedules WHERE "tenantId"=t AND "connectionId"=s),
 'tasks',(SELECT count(*) FROM public.task_definitions WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload));
 fingerprint=md5(jsonb_build_object('source',to_jsonb(src),'destination',to_jsonb(dst),'counts',counts,
 'conversations',(SELECT md5(coalesce(string_agg(id||"updatedAt"::text,'' ORDER BY id),'')) FROM public.conversations WHERE "tenantId"=t AND "connectionId" IN(s,d)),
 'messages',(SELECT md5(coalesce(string_agg(id||"updatedAt"::text,'' ORDER BY id),'')) FROM public.messages WHERE "tenantId"=t AND "connectionId" IN(s,d)),
 'roles',(SELECT md5(coalesce(string_agg(id||coalesce(metadata::text,''),'' ORDER BY id),'')) FROM public.roles WHERE "tenantId"=t),
 'tasks',(SELECT md5(coalesce(string_agg(id||version::text,'' ORDER BY id),'')) FROM public.task_definitions WHERE "tenantId"=t AND payload#>>'{input,channels,whatsapp,connectionId}' IN(s,d)))::text);
 fingerprint=md5(fingerprint||jsonb_build_object('contacts',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.contacts r WHERE r."tenantId"=t AND (instance IN(s,src."externalReference") OR "instanceIds" && ARRAY[s,src."externalReference"])),'membership_chat_department_preferences',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.membership_chat_department_preferences r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'product_connection_access',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.product_connection_access r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'messaging_history_imports',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.messaging_history_imports r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'campaigns',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.campaigns r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'schedules',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.schedules r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'notifications',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.notifications r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'task_definitions',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_definitions r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload)),'task_deliveries',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_deliveries r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload)),'task_occurrences',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_occurrences r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(snapshot,s,d) IS DISTINCT FROM snapshot OR trixus_connection_migration.payload(snapshot,d,s) IS DISTINCT FROM snapshot)),'bot',(SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY connection_id),''))FROM trixus_chat_bot.bindings r WHERE tenant_id=t AND connection_id IN(s,d)))::text);
 fingerprint=md5(fingerprint||coalesce((SELECT string_agg(md5(to_jsonb(q)::text),'' ORDER BY q.message_id) FROM trixus_meta_cloud.template_requests q WHERE tenant_id=t AND connection_id IN(s,d)),''));
 RETURN jsonb_build_object('counts',counts,'blockedReasons',blocked,'fingerprint',fingerprint,'sourceName',src.name,'destinationName',dst.name);
END $$;
ALTER FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) FROM PUBLIC;
COMMIT;
