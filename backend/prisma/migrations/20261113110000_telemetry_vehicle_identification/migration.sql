BEGIN;
-- Origin columns are retained, optional and protected for manual entry.
ALTER TABLE trixus_telemetry.vehicle_bindings ADD COLUMN id text;
UPDATE trixus_telemetry.vehicle_bindings SET id=data->>'id';
ALTER TABLE trixus_telemetry.vehicle_bindings ALTER COLUMN id SET NOT NULL;
ALTER TABLE trixus_telemetry.vehicle_bindings DROP CONSTRAINT vehicle_bindings_pkey;
ALTER TABLE trixus_telemetry.vehicle_bindings ADD PRIMARY KEY(tenant_id,id);
ALTER TABLE trixus_telemetry.vehicle_bindings ALTER COLUMN integration_id DROP NOT NULL;
ALTER TABLE trixus_telemetry.vehicle_bindings ALTER COLUMN external_id DROP NOT NULL;
DO $$DECLARE row record;BEGIN
 FOR row IN SELECT conname FROM pg_constraint WHERE conrelid='trixus_telemetry.vehicle_bindings'::regclass AND contype='c' AND (pg_get_constraintdef(oid) LIKE '%integrationId%' OR pg_get_constraintdef(oid) LIKE '%externalId%') LOOP
 EXECUTE format('ALTER TABLE trixus_telemetry.vehicle_bindings DROP CONSTRAINT %I',row.conname);
 END LOOP;
END$$;
ALTER TABLE trixus_telemetry.vehicle_bindings ADD CONSTRAINT telemetry_vehicle_origin CHECK (integration_id IS NOT DISTINCT FROM (data->>'integrationId') AND external_id IS NOT DISTINCT FROM (data->>'externalId') AND (integration_id IS NULL)=(external_id IS NULL));
ALTER TABLE trixus_telemetry.vehicle_bindings ADD CONSTRAINT telemetry_vehicle_id CHECK ((data->>'id'=id) IS TRUE);
CREATE UNIQUE INDEX telemetry_vehicle_external_identity ON trixus_telemetry.vehicle_bindings(tenant_id,integration_id,external_id) WHERE integration_id IS NOT NULL;
DROP INDEX trixus_telemetry.telemetry_vehicle_plate;
INSERT INTO trixus_telemetry.configuration_history(tenant_id,id,data) SELECT tenant_id,gen_random_uuid()::text,jsonb_build_object('kind','vehicles','id',data->>'id','revision',coalesce((data->>'revision')::int,0)+1,'at',transaction_timestamp(),'actorMembershipId',null,'migration','20261113110000_telemetry_vehicle_identification','before',data,'after',(data - 'name' - 'plate' - 'renavan') || jsonb_build_object('identification',coalesce(nullif(data->>'plate',''),data->>'name'),'withoutPlate',coalesce(data->>'plate','')='','category',CASE lower(coalesce(data->>'category','')) WHEN 'moto' THEN 'moto' WHEN 'jetski' THEN 'jetski' WHEN 'camionete' THEN 'camionete' WHEN 'caminhonete' THEN 'camionete' WHEN 'caminhão' THEN 'caminhao' WHEN 'caminhao' THEN 'caminhao' WHEN 'passeio' THEN 'passeio' WHEN 'carro' THEN 'passeio' ELSE '' END,'driver',coalesce(data->>'driver',''),'tracker',coalesce(data->>'tracker',''),'revision',coalesce((data->>'revision')::int,0)+1,'updatedAt',transaction_timestamp())) FROM trixus_telemetry.vehicle_bindings;
UPDATE trixus_telemetry.vehicle_bindings SET data=(data - 'name' - 'plate' - 'renavan') || jsonb_build_object('identification',coalesce(nullif(data->>'plate',''),data->>'name'),'withoutPlate',coalesce(data->>'plate','')='','category',CASE lower(coalesce(data->>'category','')) WHEN 'moto' THEN 'moto' WHEN 'jetski' THEN 'jetski' WHEN 'camionete' THEN 'camionete' WHEN 'caminhonete' THEN 'camionete' WHEN 'caminhão' THEN 'caminhao' WHEN 'caminhao' THEN 'caminhao' WHEN 'passeio' THEN 'passeio' WHEN 'carro' THEN 'passeio' ELSE '' END,'driver',coalesce(data->>'driver',''),'tracker',coalesce(data->>'tracker',''),'revision',coalesce((data->>'revision')::int,0)+1,'updatedAt',transaction_timestamp());
ALTER TABLE trixus_telemetry.vehicle_bindings ADD CONSTRAINT telemetry_vehicle_identification CHECK (
 jsonb_typeof(data->'identification')='string' AND length(btrim(data->>'identification')) BETWEEN 1 AND 191
 AND jsonb_typeof(data->'withoutPlate')='boolean'
 AND (data->>'withoutPlate'='true' OR data->>'identification' ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$')
 AND NOT(data ? 'name') AND NOT(data ? 'plate') AND NOT(data ? 'renavan')
);
CREATE UNIQUE INDEX telemetry_vehicle_plate ON trixus_telemetry.vehicle_bindings(tenant_id,(coalesce(integration_id,'')),(data->>'identification')) WHERE data->>'withoutPlate'='false';
COMMIT;
