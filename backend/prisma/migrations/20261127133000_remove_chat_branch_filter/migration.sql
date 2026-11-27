BEGIN;
-- Remove only the retired presentation filter; contact/customer branch data is untouched.
UPDATE "tenant_chat_filter_configurations" AS cfg
SET configuration = jsonb_set(cfg.configuration, '{contactFields}',
  COALESCE((SELECT jsonb_agg(item.value ORDER BY item.ordinality)
    FROM jsonb_array_elements(cfg.configuration->'contactFields') WITH ORDINALITY AS item(value, ordinality)
    WHERE item.value <> '"customerBranch"'::jsonb), '[]'::jsonb)),
  revision = cfg.revision + 1,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE jsonb_typeof(cfg.configuration->'contactFields') = 'array'
  AND cfg.configuration->'contactFields' @> '["customerBranch"]'::jsonb;
COMMIT;
