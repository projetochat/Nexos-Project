-- Preserve conversations, protocols, message identities and service/call audit records.
ALTER TABLE trixus_chat_workspace.history_retention
 ADD COLUMN media BOOLEAN NOT NULL DEFAULT true,
 ADD COLUMN texts BOOLEAN NOT NULL DEFAULT false,
 ADD CONSTRAINT history_retention_content_selection CHECK(media OR texts);
CREATE TABLE trixus_chat_workspace.message_content_retention (
 tenant_id TEXT NOT NULL,
 message_id TEXT NOT NULL,
 media_at TIMESTAMPTZ,
 text_at TIMESTAMPTZ,
 storage_key TEXT,
 PRIMARY KEY(tenant_id,message_id),
 FOREIGN KEY(tenant_id,message_id) REFERENCES public.messages("tenantId",id) ON DELETE CASCADE,
 CHECK(media_at IS NOT NULL OR text_at IS NOT NULL)
);
CREATE INDEX message_content_retention_storage ON trixus_chat_workspace.message_content_retention(storage_key) WHERE storage_key IS NOT NULL;
REVOKE ALL ON trixus_chat_workspace.message_content_retention FROM PUBLIC;
CREATE FUNCTION trixus_chat_workspace.preserve_message_content_retention() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE marker trixus_chat_workspace.message_content_retention%ROWTYPE;
BEGIN
 SELECT * INTO marker FROM trixus_chat_workspace.message_content_retention WHERE tenant_id=NEW."tenantId" AND message_id=NEW.id;
 IF marker.media_at IS NOT NULL THEN
  IF NEW."mediaStorageKey" IS NOT NULL AND NEW."mediaStorageKey" IS DISTINCT FROM OLD."mediaStorageKey" THEN
   IF left(NEW."mediaStorageKey",length('tenants/'||NEW."tenantId"||'/messages/'||NEW."conversationId"||'/')) <> 'tenants/'||NEW."tenantId"||'/messages/'||NEW."conversationId"||'/' THEN
    RAISE EXCEPTION 'INVALID_RETENTION_MEDIA_OWNER';
   END IF;
   INSERT INTO public.outbox_events(id,"tenantId","aggregateId",type,payload,"updatedAt")
   VALUES(gen_random_uuid()::text,NEW."tenantId",gen_random_uuid()::text,'messaging.media.cleanup.requested',
    jsonb_build_object('objectKeys',jsonb_build_array(NEW."mediaStorageKey"),'preserveSharedReferences',true),CURRENT_TIMESTAMP);
  END IF;
  NEW."mediaStorageKey"=NULL; NEW."mediaProviderUrl"=NULL; NEW."mediaMimeType"=NULL;
  NEW."mediaFileName"=NULL; NEW."mediaSize"=NULL; NEW."mediaWidth"=NULL; NEW."mediaHeight"=NULL;
  NEW."mediaDurationMs"=NULL; NEW."mediaChecksum"=NULL; NEW."mediaSha256"=NULL; NEW."mediaState"='FAILED';
 END IF;
 IF marker.text_at IS NOT NULL THEN
  NEW.content=NULL; NEW."mediaCaption"=NULL; NEW."interactiveData"=NULL; NEW."quotedContentPreview"=NULL;
 END IF;
 IF NEW."quotedMessageId" IS NOT NULL AND EXISTS(SELECT 1 FROM trixus_chat_workspace.message_content_retention WHERE tenant_id=NEW."tenantId" AND message_id=NEW."quotedMessageId" AND text_at IS NOT NULL) THEN
  NEW."quotedContentPreview"=NULL;
 END IF;
 IF NEW."mediaStorageKey" IS NOT NULL AND (TG_OP='INSERT' OR NEW."mediaStorageKey" IS DISTINCT FROM OLD."mediaStorageKey") AND EXISTS(SELECT 1 FROM trixus_chat_workspace.message_content_retention WHERE storage_key=NEW."mediaStorageKey" AND media_at IS NOT NULL) THEN
  RAISE EXCEPTION 'MEDIA_CONTENT_REMOVED_BY_RETENTION';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER preserve_message_content_retention BEFORE INSERT OR UPDATE ON public.messages
 FOR EACH ROW EXECUTE FUNCTION trixus_chat_workspace.preserve_message_content_retention();
CREATE FUNCTION trixus_chat_workspace.preserve_audio_content_retention() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM trixus_chat_workspace.message_content_retention WHERE tenant_id=NEW.tenant_id AND message_id=NEW.message_id AND text_at IS NOT NULL) THEN
  NEW.content=NULL; NEW.status='failed'; NEW.error='Conteúdo removido pela limpeza do histórico.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER preserve_audio_content_retention BEFORE INSERT OR UPDATE ON trixus_chat_workspace.audio_transcriptions
 FOR EACH ROW EXECUTE FUNCTION trixus_chat_workspace.preserve_audio_content_retention();

REVOKE ALL ON FUNCTION trixus_chat_workspace.preserve_message_content_retention() FROM PUBLIC;
REVOKE ALL ON FUNCTION trixus_chat_workspace.preserve_audio_content_retention() FROM PUBLIC;
