BEGIN;
-- Only the obsolete integration field is removed; occurrence notes/history are retained.
UPDATE trixus_telemetry.integrations SET data = data - 'notes' WHERE data ? 'notes';
ALTER TABLE trixus_telemetry.integrations ADD CONSTRAINT telemetry_integrations_no_notes CHECK (NOT (data ? 'notes'));
COMMIT;
