BEGIN;
ALTER TABLE public.messages ADD COLUMN "externalIdentityOrigin" TEXT;
ALTER TABLE public.messaging_history_imports ADD COLUMN "isCurrent" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE public.message_external_origins (
 "tenantId" TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 "originId" TEXT NOT NULL,"currentConnectionId" TEXT NOT NULL,
 "providerType" public."MessagingProviderType" NOT NULL,"externalReference" TEXT,
 "ownerPhoneNormalized" TEXT,"ownerExternalId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY("tenantId","originId")
);
CREATE INDEX message_origins_current_idx ON public.message_external_origins("tenantId","currentConnectionId");
CREATE INDEX message_origins_provider_idx ON public.message_external_origins("providerType","externalReference");
INSERT INTO public.message_external_origins("tenantId","originId","currentConnectionId","providerType","externalReference","ownerPhoneNormalized","ownerExternalId")
 SELECT "tenantId",id,id,"providerType","externalReference","ownerPhoneNormalized","ownerExternalId" FROM public.messaging_connections;
INSERT INTO public.message_external_origins("tenantId","originId","currentConnectionId","providerType","externalReference","ownerPhoneNormalized","ownerExternalId")
 SELECT "tenantId",'legacy:'||id,id,"providerType","externalReference","ownerPhoneNormalized","ownerExternalId" FROM public.messaging_connections;
-- This labels the preserved baseline; it is not a claim of historic provider provenance.
UPDATE public.messages SET "externalIdentityOrigin"=CASE WHEN "connectionId" IS NULL THEN 'legacy-orphan:'||id ELSE 'legacy:'||"connectionId" END
 WHERE "externalMessageId" IS NOT NULL OR "providerMessageId" IS NOT NULL;
CREATE UNIQUE INDEX messages_origin_external_key ON public.messages("tenantId","externalIdentityOrigin","externalMessageId");
CREATE UNIQUE INDEX messages_origin_provider_key ON public.messages("tenantId","externalIdentityOrigin","providerMessageId");
CREATE UNIQUE INDEX messaging_history_current_kind_key ON public.messaging_history_imports("connectionId",kind) WHERE "isCurrent";
CREATE INDEX messaging_history_current_lookup_idx ON public.messaging_history_imports("connectionId",kind,"isCurrent");
GRANT SELECT,INSERT,UPDATE ON public.message_external_origins TO trixus_connection_migrator;
GRANT SELECT("externalIdentityOrigin") ON public.messages TO trixus_connection_migrator;
GRANT SELECT("isCurrent"),UPDATE("isCurrent") ON public.messaging_history_imports TO trixus_connection_migrator;
GRANT INSERT(id,"tenantId","connectionId",kind,status,"startDate","chatsProcessed","messagesImported","messagesSkipped","isCurrent","createdAt","updatedAt") ON public.messaging_history_imports TO trixus_connection_migrator;
CREATE OR REPLACE FUNCTION trixus_connection_migration.message_origin_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c RECORD; mapped TEXT;
BEGIN
 IF TG_OP='UPDATE' AND OLD."externalIdentityOrigin" IS NOT NULL AND NEW."externalIdentityOrigin" IS DISTINCT FROM OLD."externalIdentityOrigin" THEN
  RAISE EXCEPTION 'IMMUTABLE_PROVIDER_ORIGIN';
 END IF;
 IF NEW."externalMessageId" IS NULL AND NEW."providerMessageId" IS NULL THEN RETURN NEW; END IF;
 IF NEW."connectionId" IS NULL THEN
  IF TG_OP='UPDATE' AND NEW."externalIdentityOrigin" LIKE 'legacy-orphan:%' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'PROVIDER_ORIGIN_CONNECTION_REQUIRED';
 END IF;
 IF NEW."externalIdentityOrigin" IS NULL THEN NEW."externalIdentityOrigin"=NEW."connectionId"; END IF;
 IF NEW."externalIdentityOrigin"=NEW."connectionId" THEN
  SELECT * INTO c FROM public.messaging_connections WHERE id=NEW."connectionId" AND "tenantId"=NEW."tenantId";
  IF NOT FOUND THEN RAISE EXCEPTION 'PROVIDER_ORIGIN_TENANT_MISMATCH'; END IF;
  INSERT INTO public.message_external_origins("tenantId","originId","currentConnectionId","providerType","externalReference","ownerPhoneNormalized","ownerExternalId")
   VALUES(c."tenantId",c.id,c.id,c."providerType",c."externalReference",c."ownerPhoneNormalized",c."ownerExternalId")
  ON CONFLICT("tenantId","originId") DO UPDATE SET
   "ownerPhoneNormalized"=coalesce(public.message_external_origins."ownerPhoneNormalized",EXCLUDED."ownerPhoneNormalized"),
   "ownerExternalId"=coalesce(public.message_external_origins."ownerExternalId",EXCLUDED."ownerExternalId");
 END IF;
 SELECT "currentConnectionId" INTO mapped FROM public.message_external_origins WHERE "tenantId"=NEW."tenantId" AND "originId"=NEW."externalIdentityOrigin";
 IF mapped IS DISTINCT FROM NEW."connectionId" THEN RAISE EXCEPTION 'PROVIDER_ORIGIN_ROUTING_MISMATCH'; END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION trixus_connection_migration.message_origin_stamp() OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.message_origin_stamp() FROM PUBLIC;
CREATE TRIGGER message_provider_origin BEFORE INSERT OR UPDATE OF "externalMessageId","providerMessageId","externalIdentityOrigin","connectionId" ON public.messages
 FOR EACH ROW EXECUTE FUNCTION trixus_connection_migration.message_origin_stamp();
CREATE OR REPLACE FUNCTION trixus_connection_migration.state(t TEXT,s TEXT,d TEXT) RETURNS JSONB
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE src RECORD; dst RECORD; blocked JSONB='[]'::jsonb; counts JSONB; fingerprint TEXT;
BEGIN
 SELECT * INTO src FROM public.messaging_connections WHERE id=s AND "tenantId"=t;
 SELECT * INTO dst FROM public.messaging_connections WHERE id=d AND "tenantId"=t;
 IF src.id IS NULL OR dst.id IS NULL OR s=d THEN RAISE EXCEPTION 'Selecione duas instâncias diferentes da mesma empresa.'; END IF;
 -- Source admission is atomically disabled by apply under both connection locks.
 IF dst."archivedAt" IS NOT NULL OR dst.status='REMOVED' THEN blocked=blocked||jsonb_build_array('A instância de destino foi removida.'); END IF;
 IF pg_catalog.to_regclass('public.messages_tenantId_connectionId_providerMessageId_key') IS NOT NULL AND src."providerType"<>dst."providerType" THEN blocked=blocked||jsonb_build_array('As instâncias devem usar o mesmo provedor.'); END IF;
 IF pg_catalog.to_regclass('public.messages_tenantId_connectionId_providerMessageId_key') IS NOT NULL AND EXISTS(SELECT 1 FROM public.messages x JOIN public.messages y ON y."tenantId"=t AND y."connectionId"=d AND ((x."externalMessageId" IS NOT NULL AND x."externalMessageId"=y."externalMessageId") OR (x."providerMessageId" IS NOT NULL AND x."providerMessageId"=y."providerMessageId")) WHERE x."tenantId"=t AND x."connectionId"=s) THEN blocked=blocked||jsonb_build_array('Há identificadores de mensagens repetidos no destino. Nenhuma mensagem será apagada ou mesclada.'); END IF;
 IF pg_catalog.to_regclass('public.messaging_history_imports_connectionId_kind_key') IS NOT NULL AND EXISTS(SELECT 1 FROM public.messaging_history_imports x JOIN public.messaging_history_imports y ON y."connectionId"=d AND y.kind=x.kind WHERE x."connectionId"=s AND x."tenantId"=t) THEN blocked=blocked||jsonb_build_array('As duas instâncias possuem controles de importação do mesmo tipo. Revise-os antes de migrar.'); END IF;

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
 fingerprint=md5(fingerprint||coalesce((SELECT string_agg(to_jsonb(o)::text,'' ORDER BY o."originId") FROM public.message_external_origins o WHERE o."tenantId"=t AND o."currentConnectionId" IN(s,d)),''));
 RETURN jsonb_build_object('counts',counts,'blockedReasons',blocked,'fingerprint',fingerprint,'sourceName',src.name,'destinationName',dst.name);
END $$;
ALTER FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION trixus_connection_migration.state(TEXT,TEXT,TEXT) FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.apply_connection_migration(t TEXT,a TEXT,source_expected TEXT,token TEXT) RETURNS JSONB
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
 PERFORM r."connectionId" FROM public.membership_chat_department_preferences r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id) ORDER BY r."membershipId",r."connectionId" FOR UPDATE;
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
 'departments',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]')FROM public.membership_chat_department_preferences x WHERE "tenantId"=t AND "connectionId" IN(src.id,dst.id)),
 'licenses',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]')FROM public.product_connection_access x WHERE "tenantId"=t AND "connectionId" IN(src.id,dst.id)),
 'botBindings',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]')FROM trixus_chat_bot.bindings x WHERE tenant_id=t AND connection_id IN(src.id,dst.id)));
 recovery_snapshot=recovery_snapshot||jsonb_build_object('messaging_history_imports',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connectionId',"connectionId")),'[]')FROM public.messaging_history_imports r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'campaigns',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connectionId',"connectionId")),'[]')FROM public.campaigns r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'schedules',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.schedules r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'notifications',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connectionId',"connectionId")),'[]')FROM public.notifications r WHERE r."tenantId"=t AND r."connectionId" IN(src.id,dst.id)),'task_definitions',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.task_definitions r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM r.payload OR trixus_connection_migration.payload(r.payload,dst.id,src.id) IS DISTINCT FROM r.payload)),'task_deliveries',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.task_deliveries r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM r.payload OR trixus_connection_migration.payload(r.payload,dst.id,src.id) IS DISTINCT FROM r.payload)),'task_occurrences',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]')FROM public.task_occurrences r WHERE r."tenantId"=t AND (trixus_connection_migration.payload(r.snapshot,src.id,dst.id) IS DISTINCT FROM r.snapshot OR trixus_connection_migration.payload(r.snapshot,dst.id,src.id) IS DISTINCT FROM r.snapshot)));
 recovery_snapshot=recovery_snapshot||jsonb_build_object('metaTemplateRequests',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM trixus_meta_cloud.template_requests q WHERE tenant_id=t AND connection_id=src.id),'metaOAuthStates',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM trixus_meta_cloud.oauth_states q WHERE tenant_id=t AND connection_id=src.id));
 -- Keep deferred receipts and message states intact; transfer only routing references.
 -- Lock rows after connection admission locks, as replay does, before taking recovery references.
 PERFORM e.id FROM public.outbox_events e WHERE e."tenantId"=t
  AND e.type='messaging.service.deferred' AND e.status::text IN('PENDING','PROCESSING','FAILED')
  AND e.payload#>>'{event,tenantId}'=t AND e.payload#>>'{event,connectionId}'=src.id
  ORDER BY e.id FOR UPDATE;
 recovery_snapshot=recovery_snapshot||jsonb_build_object('deferredEvents',(
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'aggregateId',e."aggregateId",
   'migrationMediaSourceId',e.payload->'migrationMediaSourceId')),'[]') FROM public.outbox_events e
  WHERE e."tenantId"=t AND e.type='messaging.service.deferred' AND e.status::text IN('PENDING','PROCESSING','FAILED')
   AND e.payload#>>'{event,tenantId}'=t AND e.payload#>>'{event,connectionId}'=src.id));
 UPDATE public.outbox_events e SET
  payload=jsonb_set(e.payload,'{event}',(e.payload->'event')||jsonb_build_object('connectionId',dst.id,'providerOriginConnectionId',coalesce(e.payload#>>'{event,providerOriginConnectionId}',src.id)))||
   jsonb_build_object('migrationMediaSourceId',coalesce(e.payload->'migrationMediaSourceId',to_jsonb(src.id))),
  "aggregateId"=dst.id||':migration:'||e.id
 WHERE e."tenantId"=t AND e.type='messaging.service.deferred' AND e.status::text IN('PENDING','PROCESSING','FAILED')
  AND e.payload#>>'{event,tenantId}'=t AND e.payload#>>'{event,connectionId}'=src.id;
 PERFORM e.id FROM public.outbox_events e WHERE e."tenantId"=t AND e.type='messaging.status.pending.v1' AND e.status::text IN('PENDING','PROCESSING','FAILED') AND e.payload#>>'{event,tenantId}'=t AND e.payload#>>'{event,connectionId}'=src.id ORDER BY e.id FOR UPDATE;
 recovery_snapshot=recovery_snapshot||jsonb_build_object('pendingStatusEvents',(SELECT coalesce(jsonb_agg(to_jsonb(e)),'[]') FROM public.outbox_events e WHERE e."tenantId"=t AND e.type='messaging.status.pending.v1' AND e.status::text IN('PENDING','PROCESSING','FAILED') AND e.payload#>>'{event,tenantId}'=t AND e.payload#>>'{event,connectionId}'=src.id));
 UPDATE public.outbox_events e SET payload=jsonb_set(e.payload,'{event}',(e.payload->'event')||jsonb_build_object('connectionId',dst.id,'providerOriginConnectionId',coalesce(e.payload#>>'{event,providerOriginConnectionId}',src.id))) WHERE e."tenantId"=t AND e.type='messaging.status.pending.v1' AND e.status::text IN('PENDING','PROCESSING','FAILED') AND e.payload#>>'{event,tenantId}'=t AND e.payload#>>'{event,connectionId}'=src.id;
 UPDATE public.messaging_connections SET "serviceEnabled"=false WHERE "tenantId"=t AND id IN(src.id,dst.id);
 UPDATE public.conversations SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 INSERT INTO public.message_external_origins("tenantId","originId","currentConnectionId","providerType","externalReference","ownerPhoneNormalized","ownerExternalId")
 SELECT "tenantId",id,id,"providerType","externalReference","ownerPhoneNormalized","ownerExternalId" FROM public.messaging_connections WHERE "tenantId"=t AND id IN(src.id,dst.id)
 ON CONFLICT("tenantId","originId") DO NOTHING;
 recovery_snapshot=recovery_snapshot||jsonb_build_object('externalOrigins',(SELECT coalesce(jsonb_agg(to_jsonb(o)),'[]') FROM public.message_external_origins o WHERE o."tenantId"=t AND o."currentConnectionId" IN(src.id,dst.id)));
 UPDATE public.message_external_origins SET "currentConnectionId"=dst.id,"updatedAt"=clock_timestamp() WHERE "tenantId"=t AND "currentConnectionId"=src.id;
 UPDATE public.messages SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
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
 -- Explicit replacement: source preference wins when valid under the effective destination scope.
 INSERT INTO public.membership_chat_department_preferences("tenantId","membershipId","connectionId","departmentId","updatedAt")
 SELECT p."tenantId",p."membershipId",dst.id,p."departmentId",clock_timestamp()
 FROM public.membership_chat_department_preferences p
 JOIN public.tenant_memberships m ON m."tenantId"=p."tenantId" AND m.id=p."membershipId"
 JOIN public.roles r ON r."tenantId"=m."tenantId" AND r.id=m."roleId"
 JOIN public.departments dep ON dep."tenantId"=p."tenantId" AND dep.id=p."departmentId" AND dep.active
 WHERE p."tenantId"=t AND p."connectionId"=src.id AND (
 r.key='tenant_admin' OR (
 CASE WHEN jsonb_typeof(r.metadata->'chatScopes')='array' THEN r.metadata->'chatScopes' @> jsonb_build_array(jsonb_build_object('connectionId',dst.id)) ELSE coalesce(r.metadata->'connectionIds','[]') ? dst.id END
 AND CASE WHEN coalesce((r.metadata->>'controlDepartmentsByInstance')::boolean,false) THEN
 EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(r.metadata->'chatScopes','[]')) x WHERE x->>'connectionId'=dst.id AND x->'departmentIds' ? p."departmentId")
 ELSE true END))
 ON CONFLICT("tenantId","membershipId","connectionId") DO UPDATE SET "departmentId"=EXCLUDED."departmentId","updatedAt"=EXCLUDED."updatedAt";
 DELETE FROM public.membership_chat_department_preferences WHERE "tenantId"=t AND "connectionId"=src.id;
 recovery_snapshot=recovery_snapshot||jsonb_build_object('importControlRows',(SELECT coalesce(jsonb_agg(to_jsonb(j)),'[]') FROM public.messaging_history_imports j WHERE j."tenantId"=t AND j."connectionId" IN(src.id,dst.id)));
 IF pg_catalog.to_regclass('public.messaging_history_imports_connectionId_kind_key') IS NULL THEN
  UPDATE public.messaging_history_imports d SET "isCurrent"=false WHERE d."tenantId"=t AND d."connectionId"=dst.id AND d."isCurrent" AND EXISTS(SELECT 1 FROM public.messaging_history_imports s WHERE s."tenantId"=t AND s."connectionId"=src.id AND s.kind=d.kind AND s."isCurrent");
  WITH running AS (SELECT * FROM public.messaging_history_imports WHERE "tenantId"=t AND "connectionId"=src.id AND "isCurrent" AND status='RUNNING'),
  retired AS (UPDATE public.messaging_history_imports j SET "isCurrent"=false FROM running r WHERE j.id=r.id RETURNING r.*),
  created AS (INSERT INTO public.messaging_history_imports(id,"tenantId","connectionId",kind,status,"startDate","chatsProcessed","messagesImported","messagesSkipped","isCurrent","createdAt","updatedAt") SELECT pg_catalog.gen_random_uuid()::text,t,dst.id,kind,'PENDING',"startDate",0,0,0,true,clock_timestamp(),clock_timestamp() FROM retired RETURNING id)
  SELECT coalesce(jsonb_agg(id),'[]') INTO ids FROM created;
  recovery_snapshot=recovery_snapshot||jsonb_build_object('createdImportRequests',ids);
 END IF;
 UPDATE public.messaging_history_imports SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.campaigns SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.notifications SET "connectionId"=dst.id WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.schedules SET "connectionId"=dst.id,payload=trixus_connection_migration.payload(payload,src.id,dst.id) WHERE "tenantId"=t AND "connectionId"=src.id;
 UPDATE public.task_definitions SET payload=trixus_connection_migration.payload(payload,src.id,dst.id),version=version+1,"updatedAt"=clock_timestamp() WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM payload;
 UPDATE public.task_deliveries SET payload=trixus_connection_migration.payload(payload,src.id,dst.id) WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,src.id,dst.id) IS DISTINCT FROM payload;
 UPDATE public.task_occurrences AS occurrence SET snapshot=trixus_connection_migration.payload(occurrence.snapshot,src.id,dst.id) WHERE "tenantId"=t AND trixus_connection_migration.payload(occurrence.snapshot,src.id,dst.id) IS DISTINCT FROM occurrence.snapshot;
 recovery_snapshot=recovery_snapshot||jsonb_build_object('replacedBotRuns',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM trixus_chat_bot.runs r JOIN public.conversations c ON c.id=r.conversation_id AND c."tenantId"=r.tenant_id WHERE r.tenant_id=t AND c."connectionId"=dst.id));
 UPDATE trixus_chat_bot.runs r SET status='STOPPED',updated_at=clock_timestamp() FROM public.conversations c,trixus_chat_bot.bindings source_binding,trixus_chat_bot.releases source_release,trixus_chat_bot.releases run_release WHERE r.tenant_id=t AND c."tenantId"=t AND c.id=r.conversation_id AND c."connectionId"=dst.id AND r.status IN('READY','WAITING') AND source_binding.tenant_id=t AND source_binding.connection_id=src.id AND source_release.tenant_id=t AND source_release.id=source_binding.release_id AND run_release.tenant_id=t AND run_release.id=r.release_id AND (NOT source_binding.active OR source_release.flow_id<>run_release.flow_id);
 INSERT INTO trixus_chat_bot.bindings(tenant_id,connection_id,release_id,active,updated_at) SELECT tenant_id,dst.id,release_id,active,updated_at FROM trixus_chat_bot.bindings WHERE tenant_id=t AND connection_id=src.id ON CONFLICT(tenant_id,connection_id) DO UPDATE SET release_id=EXCLUDED.release_id,active=EXCLUDED.active,updated_at=clock_timestamp();
 DELETE FROM trixus_chat_bot.bindings WHERE tenant_id=t AND connection_id=src.id;
 UPDATE trixus_meta_cloud.template_requests SET connection_id=dst.id WHERE tenant_id=t AND connection_id=src.id;
 DELETE FROM trixus_meta_cloud.oauth_states WHERE tenant_id=t AND connection_id=src.id;
 UPDATE public.messaging_connections SET "serviceHours"=src."serviceHours","timezone"=src."timezone","welcomeEnabled"=src."welcomeEnabled","welcomeNewMessage"=src."welcomeNewMessage","welcomeExistingMessage"=src."welcomeExistingMessage","welcomeNewAttachment"=src."welcomeNewAttachment","welcomeExistingAttachment"=src."welcomeExistingAttachment","absenceEnabled"=src."absenceEnabled","absenceMessage"=src."absenceMessage","absenceAttachment"=src."absenceAttachment","notes"=src."notes","importHistoryEnabled"=src."importHistoryEnabled","importHistoryStartDate"=src."importHistoryStartDate","importGroupsEnabled"=src."importGroupsEnabled","importGroupsStartDate"=src."importGroupsStartDate" WHERE "tenantId"=t AND id=dst.id;
 UPDATE public.messaging_connections SET "serviceEnabled"=dst."serviceEnabled","updatedAt"=clock_timestamp() WHERE "tenantId"=t AND id=dst.id;
 UPDATE public.messaging_connections SET "updatedAt"=clock_timestamp() WHERE "tenantId"=t AND id=src.id;
 migration_result=jsonb_build_object('migrated',true,'counts',state->'counts','sourceName',src.name,'destinationName',dst.name);
 INSERT INTO public.platform_audit_logs(id,"actorUserId",action,"targetType","targetId","tenantId","metadataJson","createdAt") VALUES(gen_random_uuid()::text,actor_id,'connection.migrated','messaging_connection',src.id,t,jsonb_build_object('destinationId',dst.id,'receiptId',token,'counts',state->'counts'),clock_timestamp());
 UPDATE trixus_connection_migration.receipts SET completed_at=clock_timestamp(),result=migration_result,snapshot=recovery_snapshot WHERE id=token;
 RETURN migration_result;
END $$;
ALTER FUNCTION public.apply_connection_migration(TEXT,TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION public.apply_connection_migration(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;


CREATE OR REPLACE FUNCTION public.connection_migration_remaining(t TEXT,a TEXT,s TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target TEXT; ids JSONB;
BEGIN
 SELECT destination_id INTO target FROM trixus_connection_migration.receipts WHERE tenant_id=t AND source_id=s AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 1;
 IF target IS NULL THEN PERFORM trixus_connection_migration.assert_actor(t,a,s,s);
 ELSE PERFORM trixus_connection_migration.assert_actor(t,a,target,target); END IF;
 SELECT coalesce(jsonb_agg(DISTINCT v),'[]') INTO ids FROM trixus_connection_migration.receipts r CROSS JOIN LATERAL jsonb_array_elements(coalesce(r.snapshot->'messageIds','[]'))v WHERE r.tenant_id=t AND r.source_id=s AND r.completed_at IS NOT NULL;
 RETURN jsonb_build_object('destinationId',target,'messageIds',ids,'remaining',jsonb_build_object(
 'contacts',(SELECT count(*)FROM public.contacts c JOIN public.messaging_connections x ON x.id=s AND x."tenantId"=t WHERE c."tenantId"=t AND (c.instance IN(s,x."externalReference") OR c."instanceIds" && ARRAY[s,x."externalReference"])),
 'providerOrigins',(SELECT count(*)FROM public.message_external_origins WHERE "tenantId"=t AND "currentConnectionId"=s),
 'preferences',(SELECT count(*)FROM public.membership_chat_department_preferences WHERE "tenantId"=t AND "connectionId"=s),
 'products',(SELECT count(*)FROM public.product_connection_access WHERE "tenantId"=t AND "connectionId"=s),
 'bots',(SELECT count(*)FROM trixus_chat_bot.bindings WHERE tenant_id=t AND connection_id=s),
 'metaTemplates',(SELECT count(*)FROM trixus_meta_cloud.template_requests WHERE tenant_id=t AND connection_id=s),
 'tasks',(SELECT count(*)FROM public.task_definitions WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,s,'__replacement_check__') IS DISTINCT FROM payload),
 'deliveries',(SELECT count(*)FROM public.task_deliveries WHERE "tenantId"=t AND trixus_connection_migration.payload(payload,s,'__replacement_check__') IS DISTINCT FROM payload),
 'occurrences',(SELECT count(*)FROM public.task_occurrences WHERE "tenantId"=t AND trixus_connection_migration.payload(snapshot,s,'__replacement_check__') IS DISTINCT FROM snapshot),
 'deferred',(SELECT count(*)FROM public.outbox_events WHERE "tenantId"=t AND type IN('messaging.service.deferred','messaging.status.pending.v1') AND status::text IN('PENDING','PROCESSING','FAILED') AND payload#>>'{event,connectionId}'=s)));
END $$;
ALTER FUNCTION public.connection_migration_remaining(TEXT,TEXT,TEXT) OWNER TO trixus_connection_migrator;
REVOKE ALL ON FUNCTION public.connection_migration_remaining(TEXT,TEXT,TEXT) FROM PUBLIC;
COMMIT;
