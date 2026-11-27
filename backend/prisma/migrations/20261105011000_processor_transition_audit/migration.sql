CREATE TABLE processor_ownership_transitions (
 id text PRIMARY KEY,lane text NOT NULL,epoch bigint NOT NULL,"operatorRole" text NOT NULL,
 "receiptSha256" text NOT NULL,"retiredRoles" text[] NOT NULL,before jsonb NOT NULL,after jsonb NOT NULL,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(lane,epoch)
);
REVOKE ALL ON processor_ownership_transitions FROM PUBLIC;
