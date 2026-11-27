ALTER TABLE "invoices" ADD COLUMN "financialDetails" JSONB;
CREATE TABLE "invoice_financial_attachments" (
 "id" TEXT NOT NULL PRIMARY KEY, "ownerTenantId" TEXT NOT NULL, "invoiceId" TEXT NOT NULL,
 "originalName" TEXT NOT NULL, "mimeType" TEXT NOT NULL, "sizeBytes" INTEGER NOT NULL,
 "checksum" TEXT NOT NULL, "content" BYTEA NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "invoice_financial_attachments_invoice_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE,
 CONSTRAINT "invoice_financial_attachments_owner_fkey" FOREIGN KEY ("ownerTenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "invoice_financial_attachments_ownerTenantId_invoiceId_checksum_originalName_key" ON "invoice_financial_attachments"("ownerTenantId", "invoiceId", "checksum", "originalName");
CREATE INDEX "invoice_financial_attachments_ownerTenantId_invoiceId_idx" ON "invoice_financial_attachments"("ownerTenantId", "invoiceId");
CREATE TABLE "invoice_financial_history" (
 "id" TEXT NOT NULL PRIMARY KEY, "ownerTenantId" TEXT NOT NULL, "invoiceId" TEXT NOT NULL,
 "actorUserId" TEXT NOT NULL, "action" TEXT NOT NULL, "snapshot" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "invoice_financial_history_invoice_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE,
 CONSTRAINT "invoice_financial_history_owner_fkey" FOREIGN KEY ("ownerTenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT
);
CREATE INDEX "invoice_financial_history_ownerTenantId_invoiceId_createdAt_idx" ON "invoice_financial_history"("ownerTenantId", "invoiceId", "createdAt");
