-- Expand only: exact L07 runtime continues to understand existing business tables/jobs.
CREATE TABLE processor_ownership (
  lane text PRIMARY KEY, "ownerId" text NOT NULL, epoch bigint NOT NULL CHECK(epoch>0),
  "sqlRole" text NOT NULL, "compatibleVersions" text[] NOT NULL,
  state text NOT NULL DEFAULT 'READY' CHECK(state IN ('READY','RUNNING','DRAINING','DRAINED','BLOCKED')),
  "holderId" text, "runningVersion" text, "leaseUntil" timestamp(3), "heartbeatAt" timestamp(3),
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("holderId" IS NULL AND state IN ('READY','DRAINED')) OR ("holderId" IS NOT NULL AND state IN ('RUNNING','DRAINING','BLOCKED')))
);
CREATE TABLE processor_event_deliveries (
  id text PRIMARY KEY, "tenantId" text NOT NULL, "eventId" text NOT NULL, subscriber text NOT NULL,
  "aggregateKey" text NOT NULL, sequence bigint NOT NULL, version integer NOT NULL, checksum text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','DELIVERED','REJECTED','UNKNOWN','SKIPPED')),
  attempts integer NOT NULL DEFAULT 0, "availableAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processingToken" text, "processingUntil" timestamp(3), "lastErrorCode" text, "acknowledgedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("tenantId",subscriber,"eventId")
);
CREATE INDEX processor_event_delivery_poll ON processor_event_deliveries(subscriber,status,"availableAt");
CREATE INDEX processor_event_delivery_order ON processor_event_deliveries("tenantId",subscriber,"aggregateKey",sequence);
CREATE TABLE processor_inbox_receipts (
  "tenantId" text NOT NULL, subscriber text NOT NULL, "eventId" text NOT NULL, checksum text NOT NULL,
  "appliedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY("tenantId",subscriber,"eventId")
);
CREATE TABLE processor_aggregate_cursors (
  "tenantId" text NOT NULL, subscriber text NOT NULL, "aggregateKey" text NOT NULL, sequence bigint NOT NULL DEFAULT 0,
  PRIMARY KEY("tenantId",subscriber,"aggregateKey")
);
-- Application roles get EXECUTE only. Owner/epoch/role/version policy requires the release operator.
CREATE FUNCTION processor_claim(p_lane text,p_owner text,p_epoch bigint,p_holder text,p_version text,p_ttl integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF p_ttl NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid ownership TTL'; END IF;
 UPDATE public.processor_ownership SET state='RUNNING',"holderId"=p_holder,"runningVersion"=p_version,
 "leaseUntil"=clock_timestamp()+make_interval(secs=>p_ttl),"heartbeatAt"=clock_timestamp(),"updatedAt"=clock_timestamp()
 WHERE lane=p_lane AND "ownerId"=p_owner AND epoch=p_epoch AND "sqlRole"=session_user
 AND p_version=ANY("compatibleVersions") AND "holderId" IS NULL AND state IN ('READY','DRAINED');
 RETURN FOUND;
END $$;
CREATE FUNCTION processor_renew(p_lane text,p_epoch bigint,p_holder text,p_ttl integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF p_ttl NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid ownership TTL'; END IF;
 UPDATE public.processor_ownership SET "leaseUntil"=clock_timestamp()+make_interval(secs=>p_ttl),
 "heartbeatAt"=clock_timestamp(),"updatedAt"=clock_timestamp()
 WHERE lane=p_lane AND epoch=p_epoch AND "holderId"=p_holder AND "sqlRole"=session_user
 AND state='RUNNING' AND "leaseUntil">clock_timestamp(); RETURN FOUND;
END $$;
CREATE FUNCTION processor_drain(p_lane text,p_epoch bigint,p_holder text,p_finished boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.processor_ownership SET state=CASE WHEN p_finished THEN 'DRAINED' ELSE 'DRAINING' END,
 "holderId"=CASE WHEN p_finished THEN NULL ELSE "holderId" END,
 "leaseUntil"=CASE WHEN p_finished THEN NULL ELSE "leaseUntil" END,"updatedAt"=clock_timestamp()
 WHERE lane=p_lane AND epoch=p_epoch AND "holderId"=p_holder AND "sqlRole"=session_user;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION processor_claim(text,text,bigint,text,text,integer),processor_renew(text,bigint,text,integer),processor_drain(text,bigint,text,boolean) FROM PUBLIC;
REVOKE ALL ON processor_ownership,processor_event_deliveries,processor_inbox_receipts,processor_aggregate_cursors FROM PUBLIC;
