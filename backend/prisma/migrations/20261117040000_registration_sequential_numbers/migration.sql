-- Preserve UUIDs and every relation. Numbers are immutable registration identities.
-- PostgreSQL migration runs in a transaction; exclusive locks keep the backfill
-- and counter initialization consistent with concurrent registration writes.
BEGIN;
LOCK TABLE "customers", "catalog_products" IN ACCESS EXCLUSIVE MODE;

ALTER TABLE "customers" ADD COLUMN "registrationNumber" INTEGER;
ALTER TABLE "catalog_products" ADD COLUMN "registrationNumber" INTEGER;

CREATE TABLE "customer_registration_sequences" (
  "scope" TEXT NOT NULL PRIMARY KEY,
  "currentNumber" INTEGER NOT NULL CHECK ("currentNumber" > 0)
);

CREATE TABLE "product_registration_sequences" (
  "scope" TEXT NOT NULL PRIMARY KEY,
  "currentNumber" INTEGER NOT NULL CHECK ("currentNumber" > 0)
);

WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "tenantId" ORDER BY "createdAt", "id") AS number
  FROM "customers"
)
UPDATE "customers" AS target SET "registrationNumber" = ranked.number
FROM ranked WHERE target."id" = ranked."id";

WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS number
  FROM "catalog_products"
)
UPDATE "catalog_products" AS target SET "registrationNumber" = ranked.number
FROM ranked WHERE target."id" = ranked."id";

INSERT INTO "customer_registration_sequences" ("scope", "currentNumber")
SELECT 'customers:' || "tenantId", MAX("registrationNumber") FROM "customers" GROUP BY "tenantId";
INSERT INTO "product_registration_sequences" ("scope", "currentNumber")
SELECT 'products:global', MAX("registrationNumber") FROM "catalog_products" HAVING COUNT(*) > 0;

ALTER TABLE "customers" ALTER COLUMN "registrationNumber" SET NOT NULL;
ALTER TABLE "catalog_products" ALTER COLUMN "registrationNumber" SET NOT NULL;
ALTER TABLE "customers" ADD CONSTRAINT "customers_registrationNumber_positive" CHECK ("registrationNumber" > 0);
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_registrationNumber_positive" CHECK ("registrationNumber" > 0);
CREATE UNIQUE INDEX "customers_tenantId_registrationNumber_key" ON "customers" ("tenantId", "registrationNumber");
CREATE UNIQUE INDEX "catalog_products_registrationNumber_key" ON "catalog_products" ("registrationNumber");
COMMIT;
