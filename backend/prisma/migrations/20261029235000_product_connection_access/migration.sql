CREATE TABLE "product_connection_access" (
 "tenantId" TEXT NOT NULL, "productId" TEXT NOT NULL, "connectionId" TEXT NOT NULL,
 "active" BOOLEAN NOT NULL DEFAULT true, "createdByUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "product_connection_access_pkey" PRIMARY KEY ("tenantId", "productId", "connectionId"),
 CONSTRAINT "product_connection_access_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "product_connection_access_product_fkey" FOREIGN KEY ("productId") REFERENCES "catalog_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "product_connection_access_connection_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "messaging_connections"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "product_connection_access_tenantId_productId_active_idx" ON "product_connection_access"("tenantId", "productId", "active");
