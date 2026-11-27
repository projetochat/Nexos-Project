-- CreateTable
CREATE TABLE "commercial_products" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'Package',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "items" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commercial_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_plans" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "priceCents" INTEGER NOT NULL,
    "composition" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commercial_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_plan_versions" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commercial_plan_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_contracts" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "planVersionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "amountCents" INTEGER NOT NULL,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "compositionSnapshot" JSONB NOT NULL,
    "commercialSnapshot" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commercial_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_contract_history" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commercial_contract_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_invoices" (
    "contractRevision" INTEGER NOT NULL,
    "commercialSnapshot" JSONB NOT NULL,
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "totalCents" INTEGER NOT NULL,
    "paidCents" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "referenceAt" TIMESTAMP(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commercial_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_invoice_history" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commercial_invoice_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_invoice_counters" (
    "ownerTenantId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL,

    CONSTRAINT "commercial_invoice_counters_pkey" PRIMARY KEY ("ownerTenantId","year")
);

-- CreateTable
CREATE TABLE "commercial_operations" (
    "id" TEXT NOT NULL,
    "ownerTenantId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commercial_operations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "commercial_products_ownerTenantId_archivedAt_name_idx" ON "commercial_products"("ownerTenantId", "archivedAt", "name");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_products_ownerTenantId_id_key" ON "commercial_products"("ownerTenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_products_ownerTenantId_code_key" ON "commercial_products"("ownerTenantId", "code");

-- CreateIndex
CREATE INDEX "commercial_plans_ownerTenantId_archivedAt_name_idx" ON "commercial_plans"("ownerTenantId", "archivedAt", "name");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_plans_ownerTenantId_id_key" ON "commercial_plans"("ownerTenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_plans_ownerTenantId_code_key" ON "commercial_plans"("ownerTenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_plan_versions_ownerTenantId_planId_id_key" ON "commercial_plan_versions"("ownerTenantId", "planId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_plan_versions_ownerTenantId_planId_number_key" ON "commercial_plan_versions"("ownerTenantId", "planId", "number");

-- CreateIndex
CREATE INDEX "commercial_contracts_ownerTenantId_customerId_status_idx" ON "commercial_contracts"("ownerTenantId", "customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_contracts_ownerTenantId_id_key" ON "commercial_contracts"("ownerTenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_contracts_ownerTenantId_code_key" ON "commercial_contracts"("ownerTenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_contract_history_ownerTenantId_contractId_number_key" ON "commercial_contract_history"("ownerTenantId", "contractId", "number");

-- CreateIndex
CREATE INDEX "commercial_invoices_ownerTenantId_status_dueAt_idx" ON "commercial_invoices"("ownerTenantId", "status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_invoices_ownerTenantId_id_key" ON "commercial_invoices"("ownerTenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_invoices_ownerTenantId_number_key" ON "commercial_invoices"("ownerTenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_invoice_history_ownerTenantId_invoiceId_number_key" ON "commercial_invoice_history"("ownerTenantId", "invoiceId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_operations_ownerTenantId_operation_key_key" ON "commercial_operations"("ownerTenantId", "operation", "key");

-- AddForeignKey
ALTER TABLE "commercial_products" ADD CONSTRAINT "commercial_products_ownerTenantId_fkey" FOREIGN KEY ("ownerTenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_plans" ADD CONSTRAINT "commercial_plans_ownerTenantId_fkey" FOREIGN KEY ("ownerTenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_plan_versions" ADD CONSTRAINT "commercial_plan_versions_ownerTenantId_planId_fkey" FOREIGN KEY ("ownerTenantId", "planId") REFERENCES "commercial_plans"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_contracts" ADD CONSTRAINT "commercial_contracts_ownerTenantId_customerId_fkey" FOREIGN KEY ("ownerTenantId", "customerId") REFERENCES "customers"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_contracts" ADD CONSTRAINT "commercial_contracts_ownerTenantId_planId_fkey" FOREIGN KEY ("ownerTenantId", "planId") REFERENCES "commercial_plans"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_contracts" ADD CONSTRAINT "commercial_contracts_ownerTenantId_planId_planVersionId_fkey" FOREIGN KEY ("ownerTenantId", "planId", "planVersionId") REFERENCES "commercial_plan_versions"("ownerTenantId", "planId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_contract_history" ADD CONSTRAINT "commercial_contract_history_ownerTenantId_contractId_fkey" FOREIGN KEY ("ownerTenantId", "contractId") REFERENCES "commercial_contracts"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_invoices" ADD CONSTRAINT "commercial_invoices_ownerTenantId_contractId_fkey" FOREIGN KEY ("ownerTenantId", "contractId") REFERENCES "commercial_contracts"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_invoice_history" ADD CONSTRAINT "commercial_invoice_history_ownerTenantId_invoiceId_fkey" FOREIGN KEY ("ownerTenantId", "invoiceId") REFERENCES "commercial_invoices"("ownerTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_invoice_counters" ADD CONSTRAINT "commercial_invoice_counters_ownerTenantId_fkey" FOREIGN KEY ("ownerTenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE commercial_audit_logs (
  id TEXT PRIMARY KEY,
  "ownerTenantId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  action TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  previous JSONB,
  next JSONB NOT NULL,
  reason TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX commercial_audit_logs_ownerTenantId_entityId_createdAt_idx ON commercial_audit_logs ("ownerTenantId", "entityId", "createdAt");

-- Domain constraints: operational commerce has no authority over SaaS tenants.
ALTER TABLE commercial_products ADD CONSTRAINT commercial_product_values CHECK (revision > 0 AND status IN ('ACTIVE','INACTIVE','SUSPENDED') AND jsonb_typeof(items) = 'array');
ALTER TABLE commercial_plans ADD CONSTRAINT commercial_plan_values CHECK (revision > 0 AND version > 0 AND "priceCents" >= 0 AND status IN ('ACTIVE','INACTIVE') AND currency ~ '^[A-Z]{3}$' AND jsonb_typeof(composition) = 'array');
ALTER TABLE commercial_plan_versions ADD CONSTRAINT commercial_plan_version_positive CHECK (number > 0 AND jsonb_typeof(snapshot) = 'object');
ALTER TABLE commercial_contracts ADD CONSTRAINT commercial_contract_values CHECK (revision > 0 AND "amountCents" >= 0 AND "discountCents" BETWEEN 0 AND "amountCents" AND status IN ('ACTIVE','SUSPENDED','CANCELLED') AND currency ~ '^[A-Z]{3}$' AND ("endsAt" IS NULL OR "endsAt" >= "startsAt"));
ALTER TABLE commercial_contract_history ADD CONSTRAINT commercial_contract_history_positive CHECK (number > 0);
ALTER TABLE commercial_invoices ADD CONSTRAINT commercial_invoice_values CHECK (revision > 0 AND "totalCents" >= 0 AND "paidCents" BETWEEN 0 AND "totalCents" AND status IN ('OPEN','PAID','VOID') AND currency ~ '^[A-Z]{3}$' AND (status <> 'PAID' OR "paidCents" = "totalCents"));
ALTER TABLE commercial_invoice_history ADD CONSTRAINT commercial_invoice_history_positive CHECK (number > 0);
ALTER TABLE commercial_invoice_counters ADD CONSTRAINT commercial_invoice_counter_positive CHECK (year BETWEEN 1900 AND 9999 AND "lastNumber" > 0);

CREATE FUNCTION commercial_snapshot_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Commercial snapshots and history are append-only';
END;
$$;
CREATE TRIGGER commercial_plan_versions_immutable BEFORE UPDATE OR DELETE ON commercial_plan_versions FOR EACH ROW EXECUTE FUNCTION commercial_snapshot_immutable();
CREATE TRIGGER commercial_contract_history_immutable BEFORE UPDATE OR DELETE ON commercial_contract_history FOR EACH ROW EXECUTE FUNCTION commercial_snapshot_immutable();
CREATE TRIGGER commercial_invoice_history_immutable BEFORE UPDATE OR DELETE ON commercial_invoice_history FOR EACH ROW EXECUTE FUNCTION commercial_snapshot_immutable();
CREATE TRIGGER commercial_operations_immutable BEFORE UPDATE OR DELETE ON commercial_operations FOR EACH ROW EXECUTE FUNCTION commercial_snapshot_immutable();
CREATE TRIGGER commercial_audit_logs_immutable BEFORE UPDATE OR DELETE ON commercial_audit_logs FOR EACH ROW EXECUTE FUNCTION commercial_snapshot_immutable();

CREATE FUNCTION commercial_owner_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."ownerTenantId" IS DISTINCT FROM OLD."ownerTenantId" OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Commercial ownership cannot be transferred';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER commercial_products_owner_immutable BEFORE UPDATE ON commercial_products FOR EACH ROW EXECUTE FUNCTION commercial_owner_immutable();
CREATE TRIGGER commercial_plans_owner_immutable BEFORE UPDATE ON commercial_plans FOR EACH ROW EXECUTE FUNCTION commercial_owner_immutable();
CREATE TRIGGER commercial_contracts_owner_immutable BEFORE UPDATE ON commercial_contracts FOR EACH ROW EXECUTE FUNCTION commercial_owner_immutable();
CREATE TRIGGER commercial_invoices_owner_immutable BEFORE UPDATE ON commercial_invoices FOR EACH ROW EXECUTE FUNCTION commercial_owner_immutable();


ALTER TABLE commercial_invoices ADD CONSTRAINT commercial_invoice_contract_version_fkey FOREIGN KEY ("ownerTenantId", "contractId", "contractRevision") REFERENCES commercial_contract_history("ownerTenantId", "contractId", number) ON DELETE RESTRICT;
CREATE FUNCTION commercial_invoice_origin_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."contractId" IS DISTINCT FROM OLD."contractId" OR NEW."contractRevision" IS DISTINCT FROM OLD."contractRevision" OR NEW."commercialSnapshot" IS DISTINCT FROM OLD."commercialSnapshot" OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW."totalCents" IS DISTINCT FROM OLD."totalCents" THEN
   RAISE EXCEPTION 'commercial invoice origin is immutable';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER commercial_invoice_origin_immutable BEFORE UPDATE ON commercial_invoices FOR EACH ROW EXECUTE FUNCTION commercial_invoice_origin_immutable();
