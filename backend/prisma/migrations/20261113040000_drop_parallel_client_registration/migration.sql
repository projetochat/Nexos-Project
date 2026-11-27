BEGIN;
LOCK TABLE platform_clients, root_customer_links, customer_commercial_profiles, tenant_subscriptions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM platform_clients p FULL JOIN customer_commercial_profiles n ON n.id=p.id WHERE p.id IS NOT NULL AND (n.id IS NULL OR p."responsibleName" IS DISTINCT FROM n."responsibleName" OR p."responsibleEmail" IS DISTINCT FROM n."responsibleEmail" OR p.status IS DISTINCT FROM n.status OR p."tenantId" IS DISTINCT FROM n."tenantId" OR p."registeredAt" IS DISTINCT FROM n."registeredAt" OR p."createdAt" IS DISTINCT FROM n."createdAt")) THEN RAISE EXCEPTION 'LEGACY_CUSTOMER_METADATA_NOT_PRESERVED'; END IF;
 IF EXISTS(SELECT 1 FROM root_customer_links l LEFT JOIN customer_commercial_profiles n ON n.id=l."platformClientId" WHERE n.id IS NULL OR n."legacyLinkId" IS DISTINCT FROM l.id OR n."customerTenantId" IS DISTINCT FROM l."tenantId" OR n."customerId" IS DISTINCT FROM l."customerId" OR n."linkedByUserId" IS DISTINCT FROM l."createdByUserId" OR n."linkedAt" IS DISTINCT FROM l."createdAt") THEN RAISE EXCEPTION 'LEGACY_CUSTOMER_LINK_NOT_PRESERVED'; END IF;
 IF EXISTS(SELECT 1 FROM tenant_subscriptions s LEFT JOIN customer_commercial_profiles p ON p.id=s."clientId" AND p."customerTenantId"=s."customerTenantId" AND p."customerId"=s."customerId" WHERE s."clientId" IS NOT NULL AND p.id IS NULL) THEN RAISE EXCEPTION 'CANONICAL_SUBSCRIPTION_CUSTOMER_REQUIRED'; END IF;
END $$;
-- RESTRICT is intentional: any unexpected remaining dependency blocks retirement.
DROP TABLE root_customer_links;
DROP TABLE platform_clients;
COMMIT;
