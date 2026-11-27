CREATE TABLE "tenant_menu_configurations" (
 "tenantId" TEXT NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT 1,
 "configuration" JSONB,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "tenant_menu_configurations_pkey" PRIMARY KEY ("tenantId"),
 CONSTRAINT "tenant_menu_configurations_revision_check" CHECK ("revision" >= 1),
 CONSTRAINT "tenant_menu_configurations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
