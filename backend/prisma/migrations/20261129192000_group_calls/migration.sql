ALTER TABLE trixus_chat_workspace.call_admissions ADD COLUMN transport TEXT NOT NULL DEFAULT 'P2P' CHECK(transport IN ('P2P','SFU'));
CREATE TABLE trixus_chat_workspace.group_call_rooms (
 tenant_id TEXT NOT NULL,call_id TEXT NOT NULL,room_name TEXT NOT NULL UNIQUE,
 revision INTEGER NOT NULL DEFAULT 1,transcription_requested BOOLEAN NOT NULL DEFAULT FALSE,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,closed_at TIMESTAMP(3),
 PRIMARY KEY(tenant_id,call_id),
 FOREIGN KEY(tenant_id,call_id) REFERENCES public.native_calls("tenantId",id) ON DELETE CASCADE
);
CREATE TABLE trixus_chat_workspace.group_call_participants (
 tenant_id TEXT NOT NULL,call_id TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('HOST','GUEST')),
 token_hash TEXT,status TEXT NOT NULL CHECK(status IN ('REQUESTED','APPROVED','REFUSED','LEFT')),
 revision INTEGER NOT NULL DEFAULT 1,consent BOOLEAN NOT NULL DEFAULT FALSE,
 requested_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,decided_at TIMESTAMP(3),joined_at TIMESTAMP(3),seen_at TIMESTAMP(3),left_at TIMESTAMP(3),removed_at TIMESTAMP(3),
 PRIMARY KEY(tenant_id,call_id,id),UNIQUE(tenant_id,call_id,token_hash),
 FOREIGN KEY(tenant_id,call_id) REFERENCES trixus_chat_workspace.group_call_rooms(tenant_id,call_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX group_call_single_host ON trixus_chat_workspace.group_call_participants(tenant_id,call_id) WHERE role='HOST';
CREATE TABLE trixus_chat_workspace.group_call_transcripts (
 tenant_id TEXT NOT NULL,call_id TEXT NOT NULL,participant_id TEXT NOT NULL,sequence INTEGER NOT NULL CHECK(sequence BETWEEN 1 AND 720),
 start_ms INTEGER NOT NULL,end_ms INTEGER NOT NULL,revision INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PROCESSING','READY','FAILED','EXPIRED')),
 content TEXT,error TEXT,provider TEXT NOT NULL,model TEXT NOT NULL,updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,call_id,participant_id,sequence),
 FOREIGN KEY(tenant_id,call_id,participant_id) REFERENCES trixus_chat_workspace.group_call_participants(tenant_id,call_id,id) ON DELETE CASCADE,
 CHECK(end_ms>start_ms AND end_ms-start_ms<=15000)
);
REVOKE ALL ON trixus_chat_workspace.group_call_rooms,trixus_chat_workspace.group_call_participants,trixus_chat_workspace.group_call_transcripts FROM PUBLIC;
