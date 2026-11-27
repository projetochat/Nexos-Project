CREATE TYPE "CatalogProductStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');
CREATE TYPE "CatalogItemKind" AS ENUM ('USERS', 'CONNECTIONS', 'TENANT_LICENSE');
CREATE TABLE "catalog_products" (
 "id" TEXT NOT NULL PRIMARY KEY, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
 "icon" TEXT NOT NULL DEFAULT 'Package', "status" "CatalogProductStatus" NOT NULL DEFAULT 'ACTIVE',
 "moduleKey" TEXT, "revision" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, "archivedAt" TIMESTAMP(3)
);
CREATE INDEX "catalog_products_status_idx" ON "catalog_products"("status");
CREATE TABLE "catalog_product_items" (
 "id" TEXT NOT NULL PRIMARY KEY, "productId" TEXT NOT NULL, "name" TEXT NOT NULL,
 "icon" TEXT NOT NULL DEFAULT 'Layers3', "kind" "CatalogItemKind" NOT NULL,
 "position" INTEGER NOT NULL DEFAULT 0, "archivedAt" TIMESTAMP(3),
 CONSTRAINT "catalog_product_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "catalog_product_items_productId_id_key" ON "catalog_product_items"("productId", "id");
CREATE INDEX "catalog_product_items_productId_archivedAt_idx" ON "catalog_product_items"("productId", "archivedAt");
