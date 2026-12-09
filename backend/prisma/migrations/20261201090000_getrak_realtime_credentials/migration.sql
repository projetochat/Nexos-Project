BEGIN;
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='trixus_telemetry.integrations'::regclass
      AND contype='c'
      AND (pg_get_constraintdef(oid) LIKE '%connectionStatus%' OR pg_get_constraintdef(oid) LIKE '%credentialConfigured%')
  LOOP
    EXECUTE format('ALTER TABLE trixus_telemetry.integrations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
UPDATE trixus_telemetry.integrations
SET data=jsonb_set(data,'{connectionStatus}','"not_tested"'::jsonb,true)
WHERE data->>'provider'='getrak' AND data->>'connectionStatus'='not_implemented';
ALTER TABLE trixus_telemetry.integrations
  ADD CONSTRAINT telemetry_integrations_connection_status
  CHECK (data->>'connectionStatus' IN ('not_implemented','not_tested','test_succeeded','streaming','reconnecting','stopped','error'));
CREATE TABLE trixus_telemetry.integration_credentials (
  tenant_id text NOT NULL,
  integration_id text NOT NULL,
  version smallint NOT NULL CHECK (version=1),
  iv text NOT NULL,
  auth_tag text NOT NULL,
  ciphertext text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,integration_id),
  FOREIGN KEY(tenant_id,integration_id) REFERENCES trixus_telemetry.integrations(tenant_id,id) ON DELETE CASCADE,
  CHECK (length(iv)<=64 AND length(auth_tag)<=64 AND length(ciphertext)<=8192)
);
REVOKE ALL ON trixus_telemetry.integration_credentials FROM PUBLIC;
COMMIT;
