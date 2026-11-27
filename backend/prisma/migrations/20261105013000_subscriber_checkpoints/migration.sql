CREATE TABLE processor_subscriber_checkpoints (
 subscriber text PRIMARY KEY,state text NOT NULL,"receiptSha256" text NOT NULL,
 "sourceCount" bigint NOT NULL,"cursorCreatedAt" timestamp(3),"cursorId" text,"completedAt" timestamp(3)
);
REVOKE ALL ON processor_subscriber_checkpoints FROM PUBLIC;
