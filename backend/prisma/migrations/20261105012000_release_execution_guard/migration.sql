-- Also bootstrapped by the reviewed release wrapper before its first deployment.
-- No expiry: a crash or connection loss requires operator retirement/reconciliation.
CREATE TABLE IF NOT EXISTS release_execution_guard (
 id text PRIMARY KEY,"holderId" text,state text NOT NULL DEFAULT 'READY',
 "startedAt" timestamp(3),"finishedAt" timestamp(3)
);
