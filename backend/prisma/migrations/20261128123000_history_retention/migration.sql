CREATE TABLE trixus_chat_workspace.history_retention (
 tenant_id TEXT PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
 enabled BOOLEAN NOT NULL DEFAULT false,
 days INTEGER NOT NULL DEFAULT 30 CHECK(days BETWEEN 1 AND 36500),
 revision INTEGER NOT NULL DEFAULT 0,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
REVOKE ALL ON trixus_chat_workspace.history_retention FROM PUBLIC;
INSERT INTO public.permissions(id,description) VALUES ('conversations.history.configure','Configurar armazenamento e limpeza do histórico') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.role_permissions("roleId","permissionId") SELECT id,'conversations.history.configure' FROM public.roles WHERE key='tenant_admin' ON CONFLICT DO NOTHING;
