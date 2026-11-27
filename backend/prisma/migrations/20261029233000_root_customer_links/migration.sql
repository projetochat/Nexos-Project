CREATE TABLE "root_customer_links" (
 "id" TEXT NOT NULL PRIMARY KEY, "platformClientId" TEXT NOT NULL,
 "tenantId" TEXT NOT NULL, "customerId" TEXT NOT NULL,
 "createdByUserId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "root_customer_links_platformClientId_fkey" FOREIGN KEY ("platformClientId") REFERENCES "platform_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "root_customer_links_tenantId_customerId_fkey" FOREIGN KEY ("tenantId","customerId") REFERENCES "customers"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "root_customer_links_platformClientId_key" ON "root_customer_links"("platformClientId");
CREATE UNIQUE INDEX "root_customer_links_tenantId_customerId_key" ON "root_customer_links"("tenantId","customerId");
