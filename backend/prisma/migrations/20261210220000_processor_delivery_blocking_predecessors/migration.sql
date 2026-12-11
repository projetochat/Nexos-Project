-- Additive performance index. No status, order, lease or authorization changes.
-- Apply only through an environment-specific reviewed migration plan.
-- Standard CREATE INDEX acquires a write-conflicting table lock: HML consumers must
-- be stopped/readmission fenced. A production online-DDL plan is separate.
CREATE INDEX processor_event_delivery_blocking_predecessor
ON processor_event_deliveries ("tenantId", subscriber, "aggregateKey", sequence)
WHERE status NOT IN ('DELIVERED', 'SKIPPED');
