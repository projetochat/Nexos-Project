CREATE FUNCTION public.delete_tenant_with_exclusive_logins(p_tenant text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $exclusive_logins$
DECLARE root_id text; candidates text[]; removable text[]; removed text[];
BEGIN
 IF p_tenant IS NULL OR p_tenant='' THEN RAISE EXCEPTION 'TENANT_CLEANUP_INVALID_TARGET' USING ERRCODE='42501';END IF;
 SELECT value->>'tenantId' INTO root_id FROM public.platform_settings WHERE key='root_tenant_registry' FOR SHARE;
 IF root_id IS NULL OR root_id='' OR NOT EXISTS(SELECT 1 FROM public.tenants WHERE id=root_id) OR p_tenant=root_id THEN
  RAISE EXCEPTION 'TENANT_CLEANUP_ROOT_PROTECTED' USING ERRCODE='42501';
 END IF;
 PERFORM id FROM public.tenants WHERE id=p_tenant FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'TENANT_CLEANUP_NOT_FOUND';END IF;
 IF EXISTS(SELECT 1 FROM public.platform_settings WHERE key IN('tenant_control_policy:'||p_tenant,'tenant_control_migrated:'||p_tenant))THEN
  RAISE EXCEPTION 'TENANT_MANAGED_BY_CONTROL' USING ERRCODE='42501';
 END IF;
 PERFORM id FROM public.tenant_memberships WHERE "tenantId"=p_tenant ORDER BY id FOR UPDATE;
 PERFORM id FROM public.customer_portal_accesses WHERE "tenantId"=p_tenant ORDER BY id FOR UPDATE;
 SELECT coalesce(array_agg(id ORDER BY id),ARRAY[]::text[])INTO candidates FROM(
  SELECT "userId" AS id FROM public.tenant_memberships WHERE "tenantId"=p_tenant
  UNION SELECT "userId" FROM public.customer_portal_accesses WHERE "tenantId"=p_tenant AND "userId" IS NOT NULL
 )x;
 PERFORM id FROM public.users WHERE id=ANY(candidates) ORDER BY id FOR UPDATE;
 DELETE FROM public.tenants WHERE id=p_tenant;
 SELECT coalesce(array_agg(u.id ORDER BY u.id),ARRAY[]::text[])INTO removable FROM public.users u
 WHERE u.id=ANY(candidates)AND u."platformRole"='USER'
 AND NOT EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m."userId"=u.id)
 AND NOT EXISTS(SELECT 1 FROM public.customer_portal_accesses a WHERE a."userId"=u.id);
 IF EXISTS(SELECT 1 FROM public.platform_audit_logs WHERE "actorUserId"=ANY(removable)
  AND (jsonb_typeof(coalesce("metadataJson",'{}'::jsonb))<>'object' OR coalesce("metadataJson",'{}'::jsonb)?'deletedActorUserId'))THEN
  RAISE EXCEPTION 'TENANT_CLEANUP_AUDIT_METADATA_CONFLICT';
 END IF;
 UPDATE public.platform_audit_logs SET "metadataJson"=coalesce("metadataJson",'{}'::jsonb)||jsonb_build_object('deletedActorUserId',"actorUserId") WHERE "actorUserId"=ANY(removable);
 WITH deleted AS(
  DELETE FROM public.users u WHERE u.id=ANY(removable)AND u."platformRole"='USER'
  AND NOT EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m."userId"=u.id)
  AND NOT EXISTS(SELECT 1 FROM public.customer_portal_accesses a WHERE a."userId"=u.id)RETURNING u.id
 )SELECT coalesce(array_agg(id ORDER BY id),ARRAY[]::text[])INTO removed FROM deleted;
 INSERT INTO public.platform_audit_logs(id,action,"targetType","targetId","metadataJson")
 VALUES(gen_random_uuid()::text,'identity.tenant_exclusive_logins.deleted','tenant',p_tenant,jsonb_build_object('tenantId',p_tenant,'deletedUserIds',to_jsonb(removed)));
 RETURN jsonb_build_object('tenantId',p_tenant,'deletedUserIds',to_jsonb(removed));
END;
$exclusive_logins$;
ALTER FUNCTION public.delete_tenant_with_exclusive_logins(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_tenant_with_exclusive_logins(text) FROM PUBLIC;
