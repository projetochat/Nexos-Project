-- Identity may claim exactly one existing administrator, never choose by email/date or overwrite.
CREATE FUNCTION public.claim_original_tenant_administrator(p_tenant text,p_membership text,p_user text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $original_admin$
DECLARE marker jsonb; total bigint; actor_role public."PlatformRole";
BEGIN
 IF p_tenant IS NULL OR p_membership IS NULL OR p_user IS NULL OR p_tenant='' OR p_membership='' OR p_user='' THEN
  RAISE EXCEPTION 'ORIGINAL_ADMIN_INVALID_ACTOR' USING ERRCODE='42501';
 END IF;
 PERFORM id FROM public.tenants WHERE id=p_tenant AND status IN ('ACTIVE','TRIAL') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORIGINAL_ADMIN_TENANT_INACTIVE' USING ERRCODE='42501'; END IF;
 SELECT u."platformRole" INTO actor_role FROM public.tenant_memberships m
 JOIN public.roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId"
 JOIN public.users u ON u.id=m."userId"
 WHERE m.id=p_membership AND m."tenantId"=p_tenant AND m."userId"=p_user
 AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.key='tenant_admin' AND r.active;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORIGINAL_ADMIN_ACTOR_INACTIVE' USING ERRCODE='42501'; END IF;
 SELECT value INTO marker FROM public.platform_settings WHERE key='original_tenant_administrator:'||p_tenant;
 IF FOUND THEN
  IF jsonb_typeof(marker)<>'object' OR marker<>jsonb_build_object('version',1,'tenantId',p_tenant,'membershipId',p_membership,'userId',p_user) THEN
   RAISE EXCEPTION 'ORIGINAL_ADMIN_MARKER_MISMATCH' USING ERRCODE='42501';
  END IF;
  RETURN marker;
 END IF;
 SELECT count(*) INTO total FROM public.tenant_memberships m
 JOIN public.roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId"
 WHERE m."tenantId"=p_tenant AND r.key='tenant_admin';
 IF total<>1 THEN RAISE EXCEPTION 'ORIGINAL_ADMIN_UNRESOLVED' USING ERRCODE='42501'; END IF;
 marker=jsonb_build_object('version',1,'tenantId',p_tenant,'membershipId',p_membership,'userId',p_user);
 INSERT INTO public.platform_settings(key,value,"updatedByUserId","updatedAt")
 VALUES('original_tenant_administrator:'||p_tenant,marker,p_user,CURRENT_TIMESTAMP);
 INSERT INTO public.platform_audit_logs(id,"actorUserId","actorPlatformRole",action,"targetType","targetId","tenantId","metadataJson")
 VALUES(gen_random_uuid()::text,p_user,actor_role,'tenant.original_administrator.claimed','TenantMembership',p_membership,p_tenant,marker);
 RETURN marker;
END;
$original_admin$;
ALTER FUNCTION public.claim_original_tenant_administrator(text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_original_tenant_administrator(text,text,text) FROM PUBLIC;
