ALTER TABLE trixus_chat_workspace.call_transcription_settings DROP CONSTRAINT call_transcription_settings_provider_check;
ALTER TABLE trixus_chat_workspace.call_transcription_settings ADD CONSTRAINT call_transcription_settings_provider_check CHECK(provider IN ('NATIVE','OPENAI'));
ALTER TABLE trixus_chat_workspace.call_transcription_settings ADD COLUMN connection_id TEXT, ADD COLUMN model TEXT;
ALTER TABLE trixus_chat_workspace.call_transcription_settings ADD CONSTRAINT call_transcription_connection_fk FOREIGN KEY(tenant_id,connection_id) REFERENCES public.ai_connections("tenantId",id);
ALTER TABLE trixus_chat_workspace.call_transcription_settings ADD CONSTRAINT call_transcription_provider_required CHECK(NOT enabled OR provider='NATIVE' OR (connection_id IS NOT NULL AND model IS NOT NULL));
