CREATE TABLE trixus_chat_workspace.call_transcription_settings (
 tenant_id TEXT PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
 enabled BOOLEAN NOT NULL DEFAULT false,
 provider TEXT NOT NULL DEFAULT 'NATIVE' CHECK(provider IN ('NATIVE')),
 language TEXT NOT NULL DEFAULT 'pt' CHECK(language IN ('pt','en','es','auto')),
 automatic BOOLEAN NOT NULL DEFAULT false,
 retention_days INTEGER NOT NULL DEFAULT 30 CHECK(retention_days BETWEEN 1 AND 365),
 updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE trixus_chat_workspace.call_transcription_states (
 tenant_id TEXT NOT NULL, call_id TEXT NOT NULL, requested BOOLEAN NOT NULL DEFAULT false,
 host_consent BOOLEAN NOT NULL DEFAULT false, guest_consent BOOLEAN NOT NULL DEFAULT false,
 revision INTEGER NOT NULL DEFAULT 1, updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,call_id),
 FOREIGN KEY(tenant_id,call_id) REFERENCES public.native_calls("tenantId",id) ON DELETE CASCADE
);
CREATE TABLE trixus_chat_workspace.call_transcription_chunks (
 tenant_id TEXT NOT NULL, call_id TEXT NOT NULL, speaker TEXT NOT NULL CHECK(speaker IN ('HOST','GUEST')),
 sequence INTEGER NOT NULL CHECK(sequence BETWEEN 1 AND 720),
 start_ms INTEGER NOT NULL CHECK(start_ms BETWEEN 0 AND 3600000),
 end_ms INTEGER NOT NULL CHECK(end_ms BETWEEN 0 AND 3615000 AND end_ms>start_ms AND end_ms-start_ms<=15000),
 revision INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('PROCESSING','READY','FAILED','EXPIRED')),
 content TEXT, error TEXT, provider TEXT NOT NULL DEFAULT 'NATIVE', model TEXT NOT NULL DEFAULT 'whisper-tiny',
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,call_id,speaker,sequence),
 FOREIGN KEY(tenant_id,call_id) REFERENCES public.native_calls("tenantId",id) ON DELETE CASCADE
);
CREATE INDEX call_transcription_chunks_retention ON trixus_chat_workspace.call_transcription_chunks(created_at);

REVOKE ALL ON trixus_chat_workspace.call_transcription_settings,trixus_chat_workspace.call_transcription_states,trixus_chat_workspace.call_transcription_chunks FROM PUBLIC;
