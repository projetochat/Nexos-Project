BEGIN;

-- Never discard a legacy display name without a tenant membership to retain it.
-- Provisioning a missing relationship is an explicit administrative operation.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM users u
    WHERE NOT EXISTS (SELECT 1 FROM tenant_memberships m WHERE m."userId" = u.id)
      AND NULLIF(BTRIM(u.name), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'CANONICAL_NAME_ORPHAN_IDENTITY_REQUIRES_REVIEW';
  END IF;
END $$;

-- Existing company-specific names take precedence, including when they differ
-- between companies. Fill only legacy blanks before removing the duplicate.
UPDATE tenant_memberships m
SET presentation_name = COALESCE(NULLIF(BTRIM(u.name), ''), u.email)
FROM users u
WHERE m."userId" = u.id
  AND NULLIF(BTRIM(m.presentation_name), '') IS NULL;

ALTER TABLE users DROP COLUMN name;

COMMIT;
