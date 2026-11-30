-- Explicit grants only: common profiles remain disabled until configured.
INSERT INTO public.permissions(id,description)
VALUES ('chat.calls.create','Fazer chamada de vídeo') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.role_permissions("roleId","permissionId")
SELECT id,'chat.calls.create' FROM public.roles WHERE key='tenant_admin'
ON CONFLICT DO NOTHING;
