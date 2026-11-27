-- CreateTable
CREATE TABLE "financial_catalogs" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'Receipt',
    "nature" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_catalogs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_entries" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestFingerprint" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerNameSnapshot" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "categorySnapshot" TEXT NOT NULL,
    "costCenterId" TEXT NOT NULL,
    "costCenterSnapshot" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "paymentMethodSnapshot" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "competence" TEXT NOT NULL,
    "recurring" BOOLEAN NOT NULL DEFAULT false,
    "subtotalCents" INTEGER NOT NULL,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "interestCents" INTEGER NOT NULL DEFAULT 0,
    "fineCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_entry_history" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_entry_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_attachments" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "financial_catalogs_ownerTenantId_kind_idx" ON "financial_catalogs"("ownerTenantId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "financial_catalogs_ownerTenantId_id_key" ON "financial_catalogs"("ownerTenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_catalogs_ownerTenantId_kind_name_key" ON "financial_catalogs"("ownerTenantId", "kind", "name");

-- CreateIndex
CREATE UNIQUE INDEX "financial_entries_number_key" ON "financial_entries"("number");

-- CreateIndex
CREATE INDEX "financial_entries_ownerTenantId_issuedAt_idx" ON "financial_entries"("ownerTenantId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "financial_entries_ownerTenantId_requestId_key" ON "financial_entries"("ownerTenantId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "financial_entries_ownerTenantId_id_key" ON "financial_entries"("ownerTenantId", "id");

-- CreateIndex
CREATE INDEX "financial_entry_history_ownerTenantId_entryId_createdAt_idx" ON "financial_entry_history"("ownerTenantId", "entryId", "createdAt");

-- CreateIndex
CREATE INDEX "financial_attachments_ownerTenantId_entryId_idx" ON "financial_attachments"("ownerTenantId", "entryId");

-- CreateIndex
CREATE UNIQUE INDEX "financial_attachments_ownerTenantId_entryId_checksum_origin_key" ON "financial_attachments"("ownerTenantId", "entryId", "checksum", "originalName");

-- AddForeignKey
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_ownerTenantId_customerId_fkey" FOREIGN KEY ("ownerTenantId", "customerId") REFERENCES "customers"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_ownerTenantId_categoryId_fkey" FOREIGN KEY ("ownerTenantId", "categoryId") REFERENCES "financial_catalogs"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_ownerTenantId_costCenterId_fkey" FOREIGN KEY ("ownerTenantId", "costCenterId") REFERENCES "financial_catalogs"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_ownerTenantId_paymentMethodId_fkey" FOREIGN KEY ("ownerTenantId", "paymentMethodId") REFERENCES "financial_catalogs"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "tenant_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_entry_history" ADD CONSTRAINT "financial_entry_history_ownerTenantId_entryId_fkey" FOREIGN KEY ("ownerTenantId", "entryId") REFERENCES "financial_entries"("ownerTenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_attachments" ADD CONSTRAINT "financial_attachments_ownerTenantId_entryId_fkey" FOREIGN KEY ("ownerTenantId", "entryId") REFERENCES "financial_entries"("ownerTenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Catalog only: common profiles are not granted new financial capabilities automatically.
INSERT INTO "permissions" ("id", "description") VALUES
('platform.finance.read', 'Consultar lançamentos financeiros da Central'),
('platform.finance.update', 'Gerenciar lançamentos financeiros da Central')
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "financial_catalogs" ADD CONSTRAINT "financial_catalog_kind_check" CHECK ("kind" IN ('CATEGORY','COST_CENTER','PAYMENT_METHOD'));
ALTER TABLE "financial_catalogs" ADD CONSTRAINT "financial_catalog_nature_check" CHECK ("nature" IS NULL OR "nature" IN ('RECEIPT','EXPENSE'));
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entry_nature_check" CHECK ("nature" IN ('RECEIPT','EXPENSE'));
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entry_status_check" CHECK ("status" IN ('OPEN','PAID','VOID','RELEASED'));
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entry_amount_check" CHECK ("subtotalCents" > 0 AND "discountCents" >= 0 AND "discountCents" <= "subtotalCents" AND "interestCents" >= 0 AND "fineCents" >= 0 AND "totalCents" = "subtotalCents"::bigint - "discountCents" + "interestCents" + "fineCents");
ALTER TABLE "financial_attachments" ADD CONSTRAINT "financial_attachment_size_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 10485760 AND octet_length("content") = "sizeBytes");
