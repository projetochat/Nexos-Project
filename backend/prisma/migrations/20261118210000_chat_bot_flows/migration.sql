-- Candidate only: Chat-owned bot definitions, immutable releases and durable execution.
CREATE SCHEMA trixus_chat_bot;
REVOKE ALL ON SCHEMA trixus_chat_bot FROM PUBLIC;
CREATE TABLE trixus_chat_bot.flows (
 tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
 graph JSONB NOT NULL CHECK(jsonb_typeof(graph)='object'),
 archived_at TIMESTAMPTZ(3),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,id)
);
CREATE TABLE trixus_chat_bot.releases (
 tenant_id TEXT NOT NULL,
 id TEXT NOT NULL,
 flow_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision > 0),
 graph JSONB NOT NULL CHECK(jsonb_typeof(graph)='object'),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,flow_id,revision),
 FOREIGN KEY(tenant_id,flow_id) REFERENCES trixus_chat_bot.flows(tenant_id,id)
);
CREATE TABLE trixus_chat_bot.bindings (
 tenant_id TEXT NOT NULL,
 connection_id TEXT NOT NULL,
 release_id TEXT NOT NULL,
 active BOOLEAN NOT NULL DEFAULT true,
 updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,connection_id),
 FOREIGN KEY(tenant_id,connection_id) REFERENCES public.messaging_connections("tenantId",id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,release_id) REFERENCES trixus_chat_bot.releases(tenant_id,id)
);
CREATE TABLE trixus_chat_bot.runs (
 tenant_id TEXT NOT NULL,
 conversation_id TEXT NOT NULL,
 release_id TEXT NOT NULL,
 cursor JSONB,
 handoff_membership_id TEXT,
 status TEXT NOT NULL CHECK(status IN('READY','WAITING','COMPLETED','STOPPED','FAILED')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,conversation_id),
 FOREIGN KEY(tenant_id,conversation_id) REFERENCES public.conversations("tenantId",id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,release_id) REFERENCES trixus_chat_bot.releases(tenant_id,id)
);
CREATE TABLE trixus_chat_bot.events (
 tenant_id TEXT NOT NULL,
 message_id TEXT NOT NULL,
 conversation_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','COMPLETED','IGNORED','FAILED')),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 completed_at TIMESTAMPTZ(3),
 PRIMARY KEY(tenant_id,message_id),
 FOREIGN KEY(tenant_id,conversation_id) REFERENCES trixus_chat_bot.runs(tenant_id,conversation_id) ON DELETE CASCADE
);
CREATE INDEX bot_pending_events ON trixus_chat_bot.events(created_at) WHERE status='PENDING';
CREATE TABLE trixus_chat_bot.audit (
 tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 flow_id TEXT NOT NULL,
 actor_membership_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN('CREATED','UPDATED','PUBLISHED','UNBOUND','ARCHIVED')),
 revision INTEGER NOT NULL,
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA trixus_chat_bot FROM PUBLIC;
