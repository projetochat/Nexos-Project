BEGIN;
-- Private thumbnail owned by Telemetry. Existing tenant-scoped vehicle identity and CAS apply.
ALTER TABLE trixus_telemetry.vehicle_bindings ADD COLUMN photo bytea;
ALTER TABLE trixus_telemetry.vehicle_bindings ADD CONSTRAINT telemetry_vehicle_photo_size CHECK (photo IS NULL OR octet_length(photo) BETWEEN 16 AND 262144);
COMMIT;
