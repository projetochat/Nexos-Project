CREATE TABLE trixus_chat_workspace.pins (
 tenant_id TEXT NOT NULL, membership_id TEXT NOT NULL, conversation_id TEXT NOT NULL,
 active BOOLEAN NOT NULL DEFAULT true, pinned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (tenant_id,membership_id,conversation_id),
 FOREIGN KEY (tenant_id,membership_id) REFERENCES public.tenant_memberships("tenantId",id) ON DELETE CASCADE,
 FOREIGN KEY (tenant_id,conversation_id) REFERENCES public.conversations("tenantId",id) ON DELETE CASCADE
);
REVOKE ALL ON trixus_chat_workspace.pins FROM PUBLIC;
