CREATE TABLE trixus_chat_workspace.audio_transcriptions (
 tenant_id TEXT NOT NULL, message_id TEXT NOT NULL, status TEXT NOT NULL, attempt_id TEXT NOT NULL,
 content TEXT, error TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,message_id),
 FOREIGN KEY(tenant_id,message_id) REFERENCES public.messages("tenantId",id) ON DELETE CASCADE,
 CHECK(status IN('processing','ready','failed'))
);
REVOKE ALL ON trixus_chat_workspace.audio_transcriptions FROM PUBLIC;
