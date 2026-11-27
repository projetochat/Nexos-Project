BEGIN;
ALTER TABLE tenant_protocol_configurations ADD COLUMN "yearDigits" INTEGER NOT NULL DEFAULT 4;
ALTER TABLE tenant_protocol_configurations ADD CONSTRAINT protocol_year_digits_allowed CHECK ("yearDigits" IN (2,4));
COMMIT;
