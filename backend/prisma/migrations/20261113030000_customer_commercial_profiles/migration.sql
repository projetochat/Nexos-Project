-- Expand first. Legacy tables remain quarantined until the new application is verified.
BEGIN;
LOCK TABLE platform_clients, root_customer_links, customers, tenant_subscriptions IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE root_id text;
BEGIN
  SELECT value->>'tenantId' INTO root_id FROM platform_settings WHERE key='root_tenant_registry';
  IF EXISTS(SELECT 1 FROM platform_clients) AND (root_id IS NULL OR NOT EXISTS(SELECT 1 FROM tenants WHERE id=root_id)) THEN
    RAISE EXCEPTION 'CUSTOMER_MIGRATION_ROOT_REQUIRED';
  END IF;
  IF EXISTS(SELECT 1 FROM platform_clients p LEFT JOIN root_customer_links l ON l."platformClientId"=p.id WHERE l.id IS NULL) THEN
    RAISE EXCEPTION 'CUSTOMER_MIGRATION_EXPLICIT_MAPPING_REQUIRED';
  END IF;
  IF EXISTS(SELECT 1 FROM root_customer_links l LEFT JOIN customers c ON c.id=l."customerId" AND c."tenantId"=l."tenantId" WHERE c.id IS NULL OR l."tenantId" IS DISTINCT FROM root_id) THEN
    RAISE EXCEPTION 'CUSTOMER_MIGRATION_INVALID_ROOT_LINK';
  END IF;
  IF EXISTS(SELECT 1 FROM tenant_subscriptions s LEFT JOIN platform_clients p ON p.id=s."clientId" WHERE s."clientId" IS NOT NULL AND p.id IS NULL) THEN
    RAISE EXCEPTION 'CUSTOMER_MIGRATION_ORPHAN_SUBSCRIPTION';
  END IF;
  IF EXISTS(SELECT 1 FROM root_customer_links l JOIN customers c ON c.id=l."customerId" AND c."tenantId"=l."tenantId" WHERE NULLIF(regexp_replace(coalesce(c.document,''),'[^0-9]','','g'),'') IS NOT NULL GROUP BY regexp_replace(c.document,'[^0-9]','','g') HAVING count(*)>1) THEN
    RAISE EXCEPTION 'CUSTOMER_MIGRATION_DUPLICATE_COMMERCIAL_DOCUMENT';
  END IF;
END $$;
CREATE TABLE customer_commercial_profiles (
 id text PRIMARY KEY,
 "customerTenantId" text NOT NULL,
 "customerId" text NOT NULL,
 "responsibleName" text NOT NULL,
 "responsibleEmail" text NOT NULL,
 "registeredAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status "PlatformClientStatus" NOT NULL DEFAULT 'ACTIVE',
 "tenantId" text UNIQUE,
 "legacyLinkId" text UNIQUE,
 "linkedByUserId" text NOT NULL,
 "linkedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" timestamp(3) NOT NULL,
 CONSTRAINT "customer_commercial_profiles_customerTenantId_customerId_key" UNIQUE ("customerTenantId","customerId"),
 CONSTRAINT "customer_commercial_profiles_id_customerTenantId_customerId_key" UNIQUE (id,"customerTenantId","customerId"),
 CONSTRAINT "customer_commercial_profiles_customerTenantId_customerId_fkey" FOREIGN KEY ("customerTenantId","customerId") REFERENCES customers("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "customer_commercial_profiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES tenants(id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX customer_commercial_profiles_status_idx ON customer_commercial_profiles(status);
INSERT INTO customer_commercial_profiles (id,"customerTenantId","customerId","responsibleName","responsibleEmail","registeredAt",status,"tenantId","legacyLinkId","linkedByUserId","linkedAt","createdAt","updatedAt")
SELECT p.id,l."tenantId",l."customerId",p."responsibleName",p."responsibleEmail",p."registeredAt",p.status,p."tenantId",l.id,l."createdByUserId",l."createdAt",p."createdAt",p."updatedAt"
FROM platform_clients p JOIN root_customer_links l ON l."platformClientId"=p.id;
ALTER TABLE tenant_subscriptions ADD COLUMN "customerTenantId" text, ADD COLUMN "customerId" text, ADD COLUMN "creationRequestId" text, ADD COLUMN "creationRequestHash" text;
CREATE UNIQUE INDEX "tenant_subscriptions_creationRequestId_key" ON tenant_subscriptions("creationRequestId");
ALTER TABLE tenant_subscriptions ADD CONSTRAINT "tenant_subscriptions_creation_request_complete" CHECK (("creationRequestId" IS NULL AND "creationRequestHash" IS NULL) OR ("creationRequestId" IS NOT NULL AND "creationRequestHash" IS NOT NULL AND "creationRequestHash" ~ '^[a-f0-9]{64}$'));
UPDATE tenant_subscriptions s SET "customerTenantId"=p."customerTenantId","customerId"=p."customerId" FROM customer_commercial_profiles p WHERE p.id=s."clientId";
ALTER TABLE tenant_subscriptions DROP CONSTRAINT "tenant_subscriptions_clientId_fkey";
ALTER TABLE tenant_subscriptions ADD CONSTRAINT "tenant_subscriptions_clientId_customerTenantId_customerId_fkey" FOREIGN KEY ("clientId","customerTenantId","customerId") REFERENCES customer_commercial_profiles(id,"customerTenantId","customerId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE tenant_subscriptions ADD CONSTRAINT "tenant_subscriptions_customerTenantId_customerId_fkey" FOREIGN KEY ("customerTenantId","customerId") REFERENCES customers("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE tenant_subscriptions ADD CONSTRAINT "tenant_subscriptions_customer_identity_complete" CHECK (("clientId" IS NULL AND "customerTenantId" IS NULL AND "customerId" IS NULL) OR ("clientId" IS NOT NULL AND "customerTenantId" IS NOT NULL AND "customerId" IS NOT NULL));
DO $$ BEGIN
 IF (SELECT count(*) FROM platform_clients)<>(SELECT count(*) FROM customer_commercial_profiles) THEN RAISE EXCEPTION 'CUSTOMER_MIGRATION_COUNT_MISMATCH'; END IF;
END $$;
COMMIT;
