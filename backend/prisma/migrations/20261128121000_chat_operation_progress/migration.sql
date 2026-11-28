CREATE TABLE trixus_chat_workspace.connection_operations (
 tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 id TEXT NOT NULL, membership_id TEXT NOT NULL, source_id TEXT NOT NULL, intent_hash TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'running', percent INTEGER NOT NULL DEFAULT 0 CHECK(percent BETWEEN 0 AND 100),
 phase TEXT NOT NULL, error TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,membership_id) REFERENCES public.tenant_memberships("tenantId",id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX connection_operations_one_active ON trixus_chat_workspace.connection_operations(tenant_id,source_id) WHERE status='running';
REVOKE ALL ON trixus_chat_workspace.connection_operations FROM PUBLIC;
