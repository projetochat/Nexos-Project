BEGIN;
CREATE SCHEMA trixus_telemetry;
REVOKE ALL ON SCHEMA trixus_telemetry FROM PUBLIC;
CREATE TABLE trixus_telemetry.integrations (
 tenant_id text NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
 id text NOT NULL,data jsonb NOT NULL,
 PRIMARY KEY(tenant_id,id),
 CHECK ((data->>'tenantId'=tenant_id) IS TRUE),CHECK ((data->>'id'=id) IS TRUE),
 CHECK ((data->>'connectionStatus'='not_implemented') IS TRUE),CHECK ((data->>'credentialConfigured'='false') IS TRUE)
);
CREATE TABLE trixus_telemetry.events (
 tenant_id text NOT NULL, event_key text NOT NULL, integration_id text NOT NULL,
 event_data jsonb NOT NULL, quarantine_reason text,
 FOREIGN KEY(tenant_id,integration_id) REFERENCES trixus_telemetry.integrations(tenant_id,id) ON DELETE RESTRICT,
 PRIMARY KEY (tenant_id,event_key),
 CHECK ((event_data->>'tenantId'=tenant_id) IS TRUE), CHECK((event_data->>'integrationId'=integration_id) IS TRUE)
);
CREATE TABLE trixus_telemetry.rules (
 tenant_id text NOT NULL, integration_id text NOT NULL, external_code text NOT NULL, data jsonb NOT NULL,
 PRIMARY KEY(tenant_id,integration_id,external_code),
 FOREIGN KEY(tenant_id,integration_id) REFERENCES trixus_telemetry.integrations(tenant_id,id) ON DELETE RESTRICT,
 CHECK((data->>'tenantId'=tenant_id) IS TRUE), CHECK((data->>'integrationId'=integration_id) IS TRUE), CHECK((data->>'externalCode'=external_code) IS TRUE)
);
CREATE TABLE trixus_telemetry.vehicle_bindings (
 tenant_id text NOT NULL, integration_id text NOT NULL, external_id text NOT NULL, customer_id text NOT NULL,data jsonb NOT NULL,
 PRIMARY KEY(tenant_id,integration_id,external_id),
 FOREIGN KEY(tenant_id,integration_id) REFERENCES trixus_telemetry.integrations(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,customer_id) REFERENCES public.customers("tenantId",id) ON DELETE RESTRICT,
 CHECK ((data->>'customerId'=customer_id) IS TRUE),
 CHECK((data->>'tenantId'=tenant_id) IS TRUE), CHECK((data->>'integrationId'=integration_id) IS TRUE), CHECK((data->>'externalId'=external_id) IS TRUE)
);
CREATE TABLE trixus_telemetry.occurrences (
 tenant_id text NOT NULL,id text NOT NULL,event_key text NOT NULL,version integer NOT NULL CHECK(version>0),data jsonb NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,event_key),
 FOREIGN KEY(tenant_id,event_key) REFERENCES trixus_telemetry.events(tenant_id,event_key) ON DELETE RESTRICT,
 CHECK((data->>'tenantId'=tenant_id) IS TRUE), CHECK((data->>'id'=id) IS TRUE), CHECK(((data->>'version')::integer=version) IS TRUE),
 CHECK((data->>'status' IN ('new','in_treatment','awaiting_customer','completed') IS TRUE))
);
CREATE TABLE trixus_telemetry.history (
 tenant_id text NOT NULL,occurrence_id text NOT NULL,id text NOT NULL,data jsonb NOT NULL,
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,occurrence_id) REFERENCES trixus_telemetry.occurrences(tenant_id,id) ON DELETE RESTRICT
);
CREATE INDEX telemetry_occurred_at ON trixus_telemetry.occurrences(tenant_id,(data->>'occurredAt'),id);
-- Runtime history role: INSERT/SELECT only. No UPDATE/DELETE grant.

CREATE UNIQUE INDEX telemetry_vehicle_identity ON trixus_telemetry.vehicle_bindings(tenant_id,(data->>'id'));
CREATE UNIQUE INDEX telemetry_rule_identity ON trixus_telemetry.rules(tenant_id,(data->>'id'));
CREATE UNIQUE INDEX telemetry_vehicle_plate ON trixus_telemetry.vehicle_bindings(tenant_id,integration_id,(data->>'plate'));
CREATE TABLE trixus_telemetry.configuration_history(tenant_id text NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,id text NOT NULL,data jsonb NOT NULL,PRIMARY KEY(tenant_id,id));
CREATE TABLE trixus_telemetry.dashboard_configurations(tenant_id text PRIMARY KEY REFERENCES public.tenants(id) ON DELETE RESTRICT,revision integer NOT NULL CHECK(revision>0),components jsonb);
INSERT INTO public.permissions(id,description) VALUES('telemetry.dashboard.read','telemetry.dashboard.read') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.permissions(id,description) VALUES('telemetry.dashboard.configure','telemetry.dashboard.configure') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.permissions(id,description) VALUES('telemetry.ingest','telemetry.ingest') ON CONFLICT(id) DO NOTHING;

COMMIT;
