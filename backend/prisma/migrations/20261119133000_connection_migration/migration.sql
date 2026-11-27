BEGIN;
-- Explicit, narrowly callable cross-domain migration participant. No runtime table grants.
CREATE ROLE trixus_connection_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA trixus_connection_migration AUTHORIZATION trixus_connection_migrator;
REVOKE ALL ON SCHEMA trixus_connection_migration FROM PUBLIC;
CREATE TABLE trixus_connection_migration.receipts (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, actor_membership_id TEXT NOT NULL,
 source_id TEXT NOT NULL, destination_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL, completed_at TIMESTAMPTZ, result JSONB, snapshot JSONB,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE trixus_connection_migration.receipts OWNER TO trixus_connection_migrator;
GRANT USAGE ON SCHEMA public,trixus_chat_bot TO trixus_connection_migrator;
GRANT SELECT (id,status) ON public.tenants TO trixus_connection_migrator;
GRANT SELECT (id,status) ON public.users TO trixus_connection_migrator;
GRANT SELECT (id,"userId","roleId","tenantId",status) ON public.tenant_memberships TO trixus_connection_migrator;
GRANT SELECT (id,"tenantId",key,metadata,active,"updatedAt") ON public.roles TO trixus_connection_migrator;
GRANT SELECT ("roleId","permissionId") ON public.role_permissions TO trixus_connection_migrator;
-- PostgreSQL requires an UPDATE column capability for row-level admission locks.
-- These functions never update identities/memberships/tenants.
GRANT UPDATE ("updatedAt") ON public.tenants,public.users,public.tenant_memberships TO trixus_connection_migrator;
GRANT SELECT ON public.messaging_connections,public.conversations,public.messages,public.contacts,
 public.department_messaging_connections,public.product_connection_access,public.messaging_history_imports,
 public.campaigns,public.campaign_recipients,public.notifications,public.schedules,public.outbox_events,
 public.task_definitions,public.task_occurrences,public.task_deliveries,
 trixus_chat_bot.bindings,trixus_chat_bot.runs,trixus_chat_bot.events TO trixus_connection_migrator;
GRANT UPDATE ("serviceEnabled","updatedAt") ON public.messaging_connections TO trixus_connection_migrator;
GRANT UPDATE ("connectionId") ON public.conversations,public.messages,public.campaigns,public.notifications,public.messaging_history_imports TO trixus_connection_migrator;
GRANT UPDATE ("connectionId",payload) ON public.schedules TO trixus_connection_migrator;
GRANT UPDATE (instance,"instanceIds") ON public.contacts TO trixus_connection_migrator;
GRANT UPDATE (metadata,"updatedAt") ON public.roles TO trixus_connection_migrator;
GRANT UPDATE (payload,version,"updatedAt") ON public.task_definitions TO trixus_connection_migrator;
GRANT UPDATE (payload) ON public.task_deliveries TO trixus_connection_migrator;
GRANT UPDATE (snapshot) ON public.task_occurrences TO trixus_connection_migrator;
GRANT INSERT,DELETE ON public.department_messaging_connections,public.product_connection_access,trixus_chat_bot.bindings TO trixus_connection_migrator;
GRANT UPDATE ("createdAt") ON public.department_messaging_connections TO trixus_connection_migrator;
GRANT UPDATE (updated_at) ON trixus_chat_bot.bindings TO trixus_connection_migrator;
GRANT UPDATE (active,"updatedAt") ON public.product_connection_access TO trixus_connection_migrator;
GRANT INSERT (id,"actorUserId","actorPlatformRole",action,"targetType","targetId","tenantId","metadataJson","createdAt") ON public.platform_audit_logs TO trixus_connection_migrator;

CREATE FUNCTION trixus_connection_migration.assert_actor(t TEXT,a TEXT,s TEXT,d TEXT) RETURNS TEXT
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE member RECORD; scope_id TEXT;
BEGIN
 SELECT m."userId",m."roleId",r.key,r.metadata INTO member FROM public.tenant_memberships m
 JOIN public.users u ON u.id=m."userId" JOIN public.roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId"
 WHERE m.id=a AND m."tenantId"=t AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active AND EXISTS(SELECT 1 FROM public.tenants tenant WHERE tenant.id=t AND tenant.status::text IN('ACTIVE','TRIAL'));
 IF NOT FOUND THEN RAISE EXCEPTION 'Vínculo de usuário não disponível.' USING ERRCODE='42501'; END IF;
 IF member.key <> 'tenant_admin' THEN
  IF NOT EXISTS(SELECT 1 FROM public.role_permissions WHERE "roleId"=member."roleId" AND "permissionId"='connections.update') THEN
   RAISE EXCEPTION 'Sem acesso para editar instâncias.' USING ERRCODE='42501';
  END IF;
  FOREACH scope_id IN ARRAY ARRAY[s,d] LOOP
   IF NOT (CASE WHEN jsonb_typeof(member.metadata->'chatScopes')='array' THEN EXISTS(SELECT 1 FROM jsonb_array_elements(member.metadata->'chatScopes') v WHERE jsonb_typeof(v->'connectionId')='string' AND jsonb_typeof(v->'departmentIds')='array' AND v->>'connectionId'=scope_id) ELSE COALESCE(jsonb_typeof(member.metadata->'connectionIds')='array' AND (member.metadata->'connectionIds') ? scope_id,false) END) THEN
    RAISE EXCEPTION 'As duas instâncias devem pertencer ao seu escopo.' USING ERRCODE='42501';
   END IF;
  END LOOP;
 END IF;
 RETURN member."userId";
END $$;
ALTER FUNCTION trixus_connection_migration.assert_actor(TEXT,TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.assert_actor(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE FUNCTION trixus_connection_migration.payload(value JSONB,s TEXT,d TEXT) RETURNS JSONB
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE mapped_payload JSONB=value; target TEXT[];
BEGIN
 IF value IS NULL OR jsonb_typeof(value)<>'object' THEN RETURN value; END IF;
 FOREACH target SLICE 1 IN ARRAY ARRAY[ARRAY['input','channels','whatsapp','connectionId'],ARRAY['recipient','connectionId',NULL,NULL],ARRAY['input','recipient','connectionId',NULL],ARRAY['connectionId',NULL,NULL,NULL]] LOOP
  target=array_remove(target,NULL);
  IF mapped_payload#>>target=s THEN mapped_payload=jsonb_set(mapped_payload,target,to_jsonb(d)); END IF;
 END LOOP;
 IF jsonb_typeof(mapped_payload#>'{creatorScope,connections}')='array' AND mapped_payload#>'{creatorScope,connections}' ? s THEN
  mapped_payload=jsonb_set(mapped_payload,'{creatorScope,connections}',(SELECT coalesce(jsonb_agg(DISTINCT CASE WHEN v=to_jsonb(s) THEN to_jsonb(d) ELSE v END),'[]')FROM jsonb_array_elements(mapped_payload#>'{creatorScope,connections}')v));
 END IF;
 RETURN mapped_payload;
END $$;
ALTER FUNCTION trixus_connection_migration.payload(JSONB,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.payload(JSONB,TEXT,TEXT) FROM PUBLIC;

CREATE FUNCTION trixus_connection_migration.state(t TEXT,s TEXT,d TEXT) RETURNS JSONB
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE src RECORD; dst RECORD; blocked JSONB='[]'::jsonb; counts JSONB; fingerprint TEXT;
BEGIN
 SELECT * INTO src FROM public.messaging_connections WHERE id=s AND "tenantId"=t;
 SELECT * INTO dst FROM public.messaging_connections WHERE id=d AND "tenantId"=t;
 IF src.id IS NULL OR dst.id IS NULL OR s=d THEN RAISE EXCEPTION 'Selecione duas instâncias diferentes da mesma empresa.'; END IF;
 IF src."serviceEnabled" OR src.status='CONNECTED' THEN blocked=blocked||jsonb_build_array('A origem precisa estar com o atendimento desativado e não pode estar conectada.'); END IF;
 IF dst."archivedAt" IS NOT NULL OR dst.status='REMOVED' THEN blocked=blocked||jsonb_build_array('A instância de destino não está disponível.'); END IF;
 IF src."providerType"<>dst."providerType" THEN blocked=blocked||jsonb_build_array('As instâncias devem usar o mesmo provedor.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messages x JOIN public.messages y ON y."tenantId"=t AND y."connectionId"=d AND ((x."externalMessageId" IS NOT NULL AND x."externalMessageId"=y."externalMessageId") OR (x."providerMessageId" IS NOT NULL AND x."providerMessageId"=y."providerMessageId")) WHERE x."tenantId"=t AND x."connectionId"=s) THEN blocked=blocked||jsonb_build_array('Há identificadores de mensagens repetidos no destino. Nenhuma mensagem será apagada ou mesclada.'); END IF;
 IF EXISTS(SELECT 1 FROM public.conversations x JOIN public.conversations y ON y."tenantId"=t AND y."connectionId"=d AND y."contactId"=x."contactId" AND y.status<>'FECHADA' AND y."archivedAt" IS NULL WHERE x."tenantId"=t AND x."connectionId"=s AND x.status<>'FECHADA' AND x."archivedAt" IS NULL) THEN blocked=blocked||jsonb_build_array('Há atendimentos ativos do mesmo contato nas duas instâncias. Encerre um deles antes de migrar; os históricos serão preservados separados.'); END IF;
 IF EXISTS(SELECT 1 FROM public.conversations x JOIN public.conversations y ON y."tenantId"=t AND y."connectionId"=d AND y."externalChatId"=x."externalChatId" AND y."conversationType"='GROUP' AND y."archivedAt" IS NULL WHERE x."tenantId"=t AND x."connectionId"=s AND x."conversationType"='GROUP' AND x."archivedAt" IS NULL AND x."externalChatId" IS NOT NULL) THEN blocked=blocked||jsonb_build_array('Há conversas do mesmo grupo nas duas instâncias. Revise os vínculos antes de migrar para preservar o destino das próximas mensagens.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messaging_history_imports x JOIN public.messaging_history_imports y ON y."connectionId"=d AND y.kind=x.kind WHERE x."connectionId"=s AND x."tenantId"=t) THEN blocked=blocked||jsonb_build_array('As duas instâncias possuem controles de importação do mesmo tipo. Revise-os antes de migrar.'); END IF;
 IF EXISTS(SELECT 1 FROM trixus_chat_bot.bindings x JOIN trixus_chat_bot.bindings y ON y.tenant_id=t AND y.connection_id=d WHERE x.tenant_id=t AND x.connection_id=s AND x.release_id<>y.release_id) THEN blocked=blocked||jsonb_build_array('As instâncias possuem configurações de Bot diferentes. Desvincule uma delas antes de migrar.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messaging_history_imports WHERE "tenantId"=t AND "connectionId" IN(s,d) AND status IN('PENDING','RUNNING')) OR EXISTS(SELECT 1 FROM public.schedules WHERE "tenantId"=t AND "connectionId" IN(s,d) AND "executionStatus" IN('CLAIMED','QUEUED')) OR EXISTS(SELECT 1 FROM public.campaigns WHERE "tenantId"=t AND "connectionId" IN(s,d) AND status::text IN('RUNNING','SENDING','QUEUED')) OR EXISTS(SELECT 1 FROM public.campaign_recipients cr JOIN public.campaigns cp ON cp.id=cr."campaignId" AND cp."tenantId"=cr."tenantId" WHERE cr."tenantId"=t AND cp."connectionId" IN(s,d) AND cr.status::text IN('PROCESSING','SENDING')) THEN blocked=blocked||jsonb_build_array('Há importações, campanhas ou agendamentos em processamento. Aguarde a conclusão.'); END IF;
 IF EXISTS(SELECT 1 FROM public.messages WHERE "tenantId"=t AND "connectionId" IN(s,d) AND direction='OUTBOUND' AND (status::text IN('PENDING','CREATED','QUEUED','SENDING') OR "providerErrorCode"='OUTBOUND_PROVIDER_OUTCOME_UNKNOWN')) THEN blocked=blocked||jsonb_build_array('Há mensagens aguardando envio ou com resultado de envio indefinido. Resolva os envios antes de migrar.'); END IF;
 IF EXISTS(SELECT 1 FROM public.outbox_events e WHERE e."tenantId"=t AND e.status::text IN('PENDING','PROCESSING','FAILED') AND (e.payload->>'connectionId' IN(s,d) OR e.payload#>>'{event,connectionId}' IN(s,d) OR e."aggregateId" IN(s,d) OR e."aggregateId" IN(SELECT id FROM public.messages WHERE "tenantId"=t AND "connectionId" IN(s,d)))) THEN blocked=blocked||jsonb_build_array('Há eventos de envio/recebimento ainda pendentes. Aguarde ou resolva os eventos antes de migrar.'); END IF;
 IF EXISTS(SELECT 1 FROM public.task_deliveries WHERE "tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload) AND status IN('processing','ambiguous')) OR EXISTS(SELECT 1 FROM public.task_occurrences WHERE "tenantId"=t AND snapshot#>>'{input,channels,whatsapp,connectionId}' IN(s,d) AND status='processing') OR EXISTS(SELECT 1 FROM trixus_chat_bot.runs r JOIN public.conversations c ON c.id=r.conversation_id AND c."tenantId"=r.tenant_id WHERE r.tenant_id=t AND c."connectionId" IN(s,d) AND r.status IN('READY','WAITING')) THEN blocked=blocked||jsonb_build_array('Há tarefas ou fluxos de Bot em execução. Pause/conclua essas execuções antes de migrar.'); END IF;
 counts=jsonb_build_object(
 'conversations',(SELECT count(*) FROM public.conversations WHERE "tenantId"=t AND "connectionId"=s),
 'messages',(SELECT count(*) FROM public.messages WHERE "tenantId"=t AND "connectionId"=s),
 'departments',(SELECT count(*) FROM public.department_messaging_connections WHERE "tenantId"=t AND "connectionId"=s),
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
 fingerprint=md5(fingerprint||jsonb_build_object('contacts',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.contacts r WHERE r."tenantId"=t AND (instance IN(s,src."externalReference") OR "instanceIds" && ARRAY[s,src."externalReference"])),'department_messaging_connections',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.department_messaging_connections r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'product_connection_access',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.product_connection_access r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'messaging_history_imports',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.messaging_history_imports r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'campaigns',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.campaigns r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'schedules',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.schedules r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'notifications',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.notifications r WHERE r."tenantId"=t AND r."connectionId" IN(s,d)),'task_definitions',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_definitions r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload)),'task_deliveries',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_deliveries r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,s,d) IS DISTINCT FROM payload OR trixus_connection_migration.payload(payload,d,s) IS DISTINCT FROM payload)),'task_occurrences',(SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY to_jsonb(r)::text),''))FROM public.task_occurrences r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(snapshot,s,d) IS DISTINCT FROM snapshot OR trixus_connection_migration.payload(snapshot,d,s) IS DISTINCT FROM snapshot)),'bot',(SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY connection_id),''))FROM trixus_chat_bot.bindings r WHERE tenant_id=t AND connection_id IN(s,d)))::text);
 RETURN jsonb_build_object('counts',counts,'blockedReasons',blocked,'fingerprint',fingerprint,'sourceName',src.name,'destinationName',dst.name);
END $$;
ALTER FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE FUNCTION public.plan_connection_migration(t TEXT,a TEXT,s TEXT,d TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE state JSONB; token TEXT=gen_random_uuid()::text; expires TIMESTAMPTZ=clock_timestamp()+interval '10 minutes';
BEGIN
 IF current_setting('transaction_isolation')<>'serializable' THEN RAISE EXCEPTION 'A migração exige uma transação serializável.'; END IF;
 PERFORM trixus_connection_migration.assert_actor(t,a,s,d);
 state=trixus_connection_migration.state(t,s,d);
 INSERT INTO trixus_connection_migration.receipts(id,tenant_id,actor_membership_id,source_id,destination_id,fingerprint,expires_at) VALUES(token,t,a,s,d,state->>'fingerprint',expires);
 RETURN (state-'fingerprint')||jsonb_build_object('token',token,'expiresAt',expires);
END $$;
ALTER FUNCTION public.plan_connection_migration(TEXT,TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION public.plan_connection_migration(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE FUNCTION public.apply_connection_migration(t TEXT,a TEXT,source_expected TEXT,token TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE receipt RECORD; src RECORD; dst RECORD; state JSONB; actor_id TEXT; role_row RECORD;
 next_metadata JSONB; scopes JSONB; combined JSONB; item JSONB; migration_result JSONB; recovery_snapshot JSONB; ids JSONB;
BEGIN
 IF current_setting('transaction_isolation')<>'serializable' THEN RAISE EXCEPTION 'A migração exige uma transação serializável.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('connection-migration:'||t,0));
 SELECT * INTO receipt FROM trixus_connection_migration.receipts WHERE id=token AND tenant_id=t AND actor_membership_id=a AND source_id=source_expected FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conferência não encontrada. Selecione o destino novamente.'; END IF;
 IF receipt.completed_at IS NOT NULL THEN PERFORM trixus_connection_migration.assert_actor(t,a,receipt.destination_id,receipt.destination_id); RETURN receipt.result; END IF;
 actor_id=trixus_connection_migration.assert_actor(t,a,receipt.source_id,receipt.destination_id);
 IF receipt.expires_at<clock_timestamp() THEN RAISE EXCEPTION 'A conferência expirou. Confira novamente antes de migrar.'; END IF;
 PERFORM id FROM public.tenants WHERE id=t FOR SHARE;
 PERFORM u.id FROM public.users u JOIN public.tenant_memberships m ON m."userId"=u.id WHERE m.id=a AND m."tenantId"=t FOR SHARE OF u,m;
 -- Fixed ordering matches the service's connection admission locks. No provider calls occur here.
 PERFORM id FROM public.messaging_connections WHERE "tenantId"=t AND id IN(receipt.source_id,receipt.destination_id) ORDER BY id FOR UPDATE;
 SELECT * INTO src FROM public.messaging_connections WHERE "tenantId"=t AND id=receipt.source_id;
 SELECT * INTO dst FROM public.messaging_connections WHERE "tenantId"=t AND id=receipt.destination_id;
 PERFORM id FROM public.conversations WHERE "tenantId"=t AND "connectionId" IN(src.id,dst.id) ORDER BY id FOR UPDATE;
 PERFORM id FROM public.messages WHERE "tenantId"=t AND "connectionId" IN(src.id,dst.id) ORDER BY id FOR UPDATE;
 PERFORM id FROM public.task_definitions WHERE "tenantId"=t AND payload#>>'{input,channels,whatsapp,connectionId}' IN(src.id,dst.id) ORDER BY id FOR UPDATE;
 PERFORM id FROM public.task_deliveries WHERE "tenantId"=t AND payload#>>'{input,channels,whatsapp,connectionId}' IN(src.id,dst.id) ORDER BY id FOR UPDATE;
 PERFORM id FROM public.roles WHERE "tenantId"=t ORDER BY id FOR UPDATE;
 PERFORM r.id FROM public.contacts r WHERE r."tenantId"=t AND (instance IN(src.id,src."externalReference") OR "instanceIds" && ARRAY[src.id,src."externalReference"]) ORDER BY r.id FOR UPDATE;
 PERFORM r."connectionId" FROM public.department_messaging_connections r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r."connectionId" FOR UPDATE;
 PERFORM r."connectionId" FROM public.product_connection_access r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r."connectionId" FOR UPDATE;
 PERFORM r.id FROM public.messaging_history_imports r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r.id FOR UPDATE;
 PERFORM r.id FROM public.campaigns r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r.id FOR UPDATE;
 PERFORM r.id FROM public.schedules r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r.id FOR UPDATE;
 PERFORM r.id FROM public.notifications r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r.id FOR UPDATE;
 PERFORM r.id FROM public.task_definitions r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(r.payload,src.id,dst.id) IS DISTINCT FROM r.payload OR trixus_connection_migration.payload(r.payload,dst.id,src.id) IS DISTINCT FROM r.payload) ORDER BY r.id FOR UPDATE;
 PERFORM r.id FROM public.task_deliveries r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(r.payload,src.id,dst.id) IS DISTINCT FROM r.payload OR trixus_connection_migration.payload(r.payload,dst.id,src.id) IS DISTINCT FROM r.payload) ORDER BY r.id FOR UPDATE;
 PERFORM r.id FROM public.task_occurrences r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(r.snapshot,src.id,dst.id) IS DISTINCT FROM r.snapshot OR trixus_connection_migration.payload(r.snapshot,dst.id,src.id) IS DISTINCT FROM r.snapshot) ORDER BY r.id FOR UPDATE;
 PERFORM connection_id FROM trixus_chat_bot.bindings WHERE tenant_id=t AND connection_id IN(src.id,dst.id) ORDER BY connection_id FOR UPDATE;
 actor_id=trixus_connection_migration.assert_actor(t,a,src.id,dst.id);
 state=trixus_connection_migration.state(t,src.id,dst.id);
 IF jsonb_array_length(state->'blockedReasons')>0 THEN RAISE EXCEPTION '%',state->'blockedReasons'; END IF;
 IF state->>'fingerprint'<>receipt.fingerprint THEN RAISE EXCEPTION 'Os vínculos mudaram após a conferência. Confira novamente antes de migrar.'; END IF;
 -- Recovery metadata contains reference values, never another copy of message contents or credentials.
 recovery_snapshot=jsonb_build_object('source',to_jsonb(src),'destination',to_jsonb(dst),
 'conversationIds',(SELECT coalesce(jsonb_agg(id),'[]')FROM public.conversations WHERE "tenantId"=t AND "connectionId"=src.id),
 'messageIds',(SELECT coalesce(jsonb_agg(id),'[]')FROM public.messages WHERE "tenantId"=t AND "connectionId"=src.id),
 'contacts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'instance',instance,'instanceIds',"instanceIds")),'[]')FROM public.contacts WHERE "tenantId"=t AND (instance IN(src.id,src."externalReference") OR "instanceIds" && ARRAY[src.id,src."externalReference"])),
 'roles',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'metadata',metadata)),'[]')FROM public.roles WHERE "tenantId"=t),
 'departments',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]')FROM public.department_messaging_connections x WHERE "tenantId"=t AND "connectionId" IN(src.id,dst.id)),
 'licenses',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]')FROM public.product_connection_access x WHERE "tenantId"=t AND "connectionId" IN(src.id,dst.id)),
 'botBindings',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]')FROM trixus_chat_bot.bindings x WHERE tenant_id=t AND connection_id IN(src.id,dst.id)));
 recovery_snapshot=recovery_snapshot||jsonb_build_object('messaging_history_imports',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connectionId',"connectionId")),'[]')FROM public.messaging_history_imports r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'campaigns',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connectionId',"connectionId")),'[]')FROM public.campaigns r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'schedules',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.schedules r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'notifications',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connectionId',"connectionId")),'[]')FROM public.notifications r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'task_definitions',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.task_definitions r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM r.payload OR trixus_connection_migration.payload(r.payload,dst.id,src.id) IS DISTINCT FROM r.payload)),'task_deliveries',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.task_deliveries r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM r.payload OR trixus_connection_migration.payload(r.payload,dst.id,src.id) IS DISTINCT FROM r.payload)),'task_occurrences',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.task_occurrences r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(r.snapshot,src.id,dst.id) IS DISTINCT FROM r.snapshot OR trixus_connection_migration.payload(r.snapshot,dst.id,src.id) IS DISTINCT FROM r.snapshot)));
 UPDATE public.messaging_connections SET "serviceEnabled"=false WHERE "tenantId"=t AND id IN(src.id,dst.id);
 UPDATE public.conversations SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.messages SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 INSERT INTO public.department_messaging_connections("tenantId","departmentId","connectionId","createdAt") SELECT "tenantId","departmentId",dst.id,"createdAt" FROM public.department_messaging_connections WHERE "tenantId"=t AND "connectionId"=src.id ON CONFLICT DO NOTHING;
 DELETE FROM public.department_messaging_connections WHERE "tenantId"=t AND "connectionId"=src.id;
 INSERT INTO public.product_connection_access("tenantId","productId","connectionId",active,"createdByUserId","createdAt","updatedAt") SELECT "tenantId","productId",dst.id,active,"createdByUserId","createdAt","updatedAt" FROM public.product_connection_access WHERE "tenantId"=t AND "connectionId"=src.id ON CONFLICT("tenantId","productId","connectionId") DO UPDATE SET active=public.product_connection_access.active OR EXCLUDED.active,"updatedAt"=clock_timestamp();
 DELETE FROM public.product_connection_access WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.contacts SET instance=CASE WHEN instance IN(src.id,src."externalReference") THEN dst.id ELSE instance END,
 "instanceIds"=ARRAY(SELECT DISTINCT CASE WHEN v IN(src.id,src."externalReference") THEN dst.id ELSE v END FROM unnest("instanceIds")v)
 WHERE "tenantId"=t AND (instance IN(src.id,src."externalReference") OR "instanceIds" && ARRAY[src.id,src."externalReference"]);
 FOR role_row IN SELECT id,metadata FROM public.roles WHERE "tenantId"=t AND jsonb_typeof(metadata)='object' LOOP
  next_metadata=role_row.metadata;
  IF jsonb_typeof(next_metadata->'connectionIds')='array' AND next_metadata->'connectionIds' ? src.id THEN
   next_metadata=jsonb_set(next_metadata,'{connectionIds}',(SELECT coalesce(jsonb_agg(DISTINCT CASE WHEN v=to_jsonb(src.id) THEN to_jsonb(dst.id) ELSE v END),'[]')FROM jsonb_array_elements(next_metadata->'connectionIds')v));
  END IF;
  IF jsonb_typeof(next_metadata->'chatScopes')='array' AND next_metadata->'chatScopes' @> jsonb_build_array(jsonb_build_object('connectionId',src.id)) THEN
   SELECT coalesce(jsonb_agg(v),'[]') INTO scopes FROM jsonb_array_elements(next_metadata->'chatScopes')v WHERE v->>'connectionId' NOT IN(src.id,dst.id);
   SELECT v INTO combined FROM jsonb_array_elements(next_metadata->'chatScopes')v WHERE v->>'connectionId'=dst.id LIMIT 1;
   SELECT v INTO item FROM jsonb_array_elements(next_metadata->'chatScopes')v WHERE v->>'connectionId'=src.id LIMIT 1;
   combined=coalesce(combined,item)||jsonb_build_object('connectionId',dst.id,'departmentIds',(SELECT coalesce(jsonb_agg(DISTINCT department),'[]') FROM jsonb_array_elements(next_metadata->'chatScopes')v CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v->'departmentIds')='array' THEN v->'departmentIds' ELSE '[]'::jsonb END)department WHERE v->>'connectionId' IN(src.id,dst.id)));
   next_metadata=jsonb_set(next_metadata,'{chatScopes}',scopes||jsonb_build_array(combined));
  END IF;
  IF next_metadata IS DISTINCT FROM role_row.metadata THEN UPDATE public.roles SET metadata=next_metadata,"updatedAt"=clock_timestamp() WHERE id=role_row.id AND "tenantId"=t; END IF;
 END LOOP;
 UPDATE public.messaging_history_imports SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.campaigns SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.notifications SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.schedules SET "connectionId"=dst.id,payload=trixus_connection_migration.payload(payload,src.id,dst.id) WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.task_definitions SET payload=trixus_connection_migration.payload(payload,src.id,dst.id),version=version+1,"updatedAt"=clock_timestamp() WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM payload;
 UPDATE public.task_deliveries SET payload=trixus_connection_migration.payload(payload,src.id,dst.id) WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM payload AND status IN('pending','failed');
 UPDATE public.task_occurrences AS occurrence SET snapshot=trixus_connection_migration.payload(occurrence.snapshot,src.id,dst.id) WHERE "tenantId"=t AND trixus_connection_migration.payload(occurrence.snapshot,src.id,dst.id) IS DISTINCT FROM occurrence.snapshot AND status IN('pending','failed');
 INSERT INTO trixus_chat_bot.bindings(tenant_id,connection_id,release_id,active,updated_at) SELECT tenant_id,dst.id,release_id,active,updated_at FROM trixus_chat_bot.bindings WHERE tenant_id=t AND connection_id=src.id ON CONFLICT DO NOTHING;
 DELETE FROM trixus_chat_bot.bindings WHERE tenant_id=t AND connection_id=src.id;
 UPDATE public.messaging_connections SET "serviceEnabled"=dst."serviceEnabled","updatedAt"=clock_timestamp() WHERE "tenantId"=t AND id=dst.id;
 UPDATE public.messaging_connections SET "updatedAt"=clock_timestamp() WHERE "tenantId"=t AND id=src.id;
 migration_result=jsonb_build_object('migrated',true,'counts',state->'counts','sourceName',src.name,'destinationName',dst.name);
 INSERT INTO public.platform_audit_logs(id,"actorUserId",action,"targetType","targetId","tenantId","metadataJson","createdAt") VALUES(gen_random_uuid()::text,actor_id,'connection.migrated','messaging_connection',src.id,t,jsonb_build_object('destinationId',dst.id,'receiptId',token,'counts',state->'counts'),clock_timestamp());
 UPDATE trixus_connection_migration.receipts SET completed_at=clock_timestamp(),result=migration_result,snapshot=recovery_snapshot WHERE id=token;
 RETURN migration_result;
END $$;
ALTER FUNCTION public.apply_connection_migration(TEXT,TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION public.apply_connection_migration(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

COMMIT;
