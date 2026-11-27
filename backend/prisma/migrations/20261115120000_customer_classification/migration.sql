-- Informational roles only: both roles and neither role are valid.
-- Existing registrations preserve their previous customer classification.
ALTER TABLE "customers"
  ADD COLUMN "isCustomer" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "isSupplier" BOOLEAN NOT NULL DEFAULT false;
