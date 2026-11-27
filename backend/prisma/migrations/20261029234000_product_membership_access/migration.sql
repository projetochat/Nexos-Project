CREATE TABLE "product_membership_access" (
 "tenantId" TEXT NOT NULL, "productId" TEXT NOT NULL, "membershipId" TEXT NOT NULL,
 "active" BOOLEAN NOT NULL DEFAULT true, "createdByUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "product_membership_access_pkey" PRIMARY KEY ("tenantId", "productId", "membershipId"),
 CONSTRAINT "product_membership_access_product_fkey" FOREIGN KEY ("productId") REFERENCES "catalog_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "product_membership_access_membership_fkey" FOREIGN KEY ("tenantId", "membershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "product_membership_access_tenantId_productId_active_idx" ON "product_membership_access"("tenantId", "productId", "active");
