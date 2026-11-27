-- Also bootstrapped before admission; existing held rows with unknown identity require reconciliation.
ALTER TABLE public.release_execution_guard ADD COLUMN IF NOT EXISTS "executorRole" text;
