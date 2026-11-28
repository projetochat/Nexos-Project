BEGIN;
-- Preserve existing environments: combine stage IDs and retain the latest position per conversation.
-- A separate DEV-only operation performs the reset explicitly authorized for DEV.
CREATE TEMP TABLE _shared_boards ON COMMIT DROP AS
 SELECT tenant_id, max(revision)+1 AS revision,
 jsonb_build_array(jsonb_build_object('id','qualificar','name','Qualificar','color','#64748b')) ||
 COALESCE((SELECT jsonb_agg(x.stage ORDER BY x.stage->>'name') FROM
   (SELECT DISTINCT ON(stage->>'id') stage FROM trixus_chat_workspace.boards b2,
    LATERAL jsonb_array_elements(b2.stages) stage
    WHERE b2.tenant_id=b.tenant_id AND stage->>'id'<>'qualificar'
    ORDER BY stage->>'id',b2.updated_at DESC,b2.membership_id) x),'[]'::jsonb) AS stages
 FROM trixus_chat_workspace.boards b GROUP BY tenant_id;
CREATE TEMP TABLE _shared_cards ON COMMIT DROP AS
 SELECT DISTINCT ON(tenant_id,conversation_id) tenant_id,conversation_id,stage_id,updated_at
 FROM trixus_chat_workspace.cards ORDER BY tenant_id,conversation_id,updated_at DESC,membership_id;
DELETE FROM trixus_chat_workspace.cards;
DELETE FROM trixus_chat_workspace.boards;
ALTER TABLE trixus_chat_workspace.cards DROP COLUMN membership_id CASCADE;
ALTER TABLE trixus_chat_workspace.cards ADD PRIMARY KEY(tenant_id,conversation_id);
ALTER TABLE trixus_chat_workspace.boards DROP COLUMN membership_id CASCADE;
ALTER TABLE trixus_chat_workspace.boards ADD PRIMARY KEY(tenant_id);
ALTER TABLE trixus_chat_workspace.boards ADD FOREIGN KEY(tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
INSERT INTO trixus_chat_workspace.boards(tenant_id,revision,stages) SELECT tenant_id,revision,stages FROM _shared_boards;
INSERT INTO trixus_chat_workspace.cards(tenant_id,conversation_id,stage_id,updated_at) SELECT * FROM _shared_cards;
INSERT INTO public.permissions(id,description) VALUES
 ('kanban.access','Acessar Kanban'),('kanban.configure','Configurar etapas') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.role_permissions("roleId","permissionId")
 SELECT r.id,p.id FROM public.roles r CROSS JOIN public.permissions p
 WHERE r.key='tenant_admin' AND p.id IN('kanban.access','kanban.configure') ON CONFLICT DO NOTHING;

COMMIT;
