-- Explicitly approved conversion: legacy menu editors now manage the General section.
BEGIN;
INSERT INTO platform_audit_logs(id,action,"targetType","targetId","tenantId","metadataJson","createdAt")
SELECT gen_random_uuid()::text,'settings.permission.consolidated','Role',r.id,r."tenantId",
 jsonb_build_object('previousPermission','menu.configure','replacementPermission','settings.manage','alreadyHadReplacement',EXISTS(SELECT 1 FROM role_permissions p WHERE p."roleId"=r.id AND p."permissionId"='settings.manage')),now()
FROM roles r JOIN role_permissions p ON p."roleId"=r.id AND p."permissionId"='menu.configure';
INSERT INTO role_permissions("roleId","permissionId") SELECT "roleId",'settings.manage' FROM role_permissions WHERE "permissionId"='menu.configure' ON CONFLICT DO NOTHING;
DELETE FROM role_permissions WHERE "permissionId"='menu.configure';
COMMIT;
