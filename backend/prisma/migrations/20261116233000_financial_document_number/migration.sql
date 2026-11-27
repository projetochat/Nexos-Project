-- Separate user-entered business document from immutable technical number.
-- Nullable preserves existing entries; new/edited entries require it in the API.
ALTER TABLE "financial_entries" ADD COLUMN "documentNumber" TEXT;
