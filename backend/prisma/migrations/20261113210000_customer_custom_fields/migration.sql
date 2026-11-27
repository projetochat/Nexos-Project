-- Preserve every existing definition/value as CONTACTS; customer values are separate.
CREATE TYPE "CustomFieldTable" AS ENUM ('CONTACTS','CUSTOMERS');
ALTER TABLE "contact_custom_fields" ADD COLUMN "table" "CustomFieldTable" NOT NULL DEFAULT 'CONTACTS';
DROP INDEX "contact_custom_fields_tenantId_normalizedName_key";
DROP INDEX "contact_custom_fields_tenantId_variableKey_key";
CREATE UNIQUE INDEX "contact_custom_fields_tenantId_table_normalizedName_key" ON "contact_custom_fields"("tenantId","table","normalizedName");
CREATE UNIQUE INDEX "contact_custom_fields_tenantId_table_variableKey_key" ON "contact_custom_fields"("tenantId","table","variableKey");
CREATE UNIQUE INDEX "contact_custom_fields_tenantId_id_table_key" ON "contact_custom_fields"("tenantId","id","table");
CREATE TABLE "customer_custom_field_values" (
 "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "fieldId" TEXT NOT NULL,
 "field_table" "CustomFieldTable" NOT NULL DEFAULT 'CUSTOMERS', "value" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "customer_custom_field_values_pkey" PRIMARY KEY("id"),
 CONSTRAINT "customer_custom_field_values_customers_only" CHECK("field_table"='CUSTOMERS'),
 CONSTRAINT "customer_custom_field_values_customer_fkey" FOREIGN KEY("tenantId","customerId") REFERENCES "customers"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "customer_custom_field_values_field_fkey" FOREIGN KEY("tenantId","fieldId","field_table") REFERENCES "contact_custom_fields"("tenantId","id","table") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "customer_custom_field_values_customerId_fieldId_key" ON "customer_custom_field_values"("customerId","fieldId");
CREATE INDEX "customer_custom_field_values_tenantId_fieldId_idx" ON "customer_custom_field_values"("tenantId","fieldId");
