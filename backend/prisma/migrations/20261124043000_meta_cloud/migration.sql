CREATE SCHEMA trixus_meta_cloud;
REVOKE ALL ON SCHEMA trixus_meta_cloud FROM PUBLIC;
CREATE TABLE trixus_meta_cloud.apps(
 tenant_id TEXT NOT NULL,id TEXT NOT NULL UNIQUE,app_id TEXT NOT NULL UNIQUE,graph_version TEXT NOT NULL,login_config_id TEXT,
 secret_box JSONB NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id)REFERENCES public.tenants(id)ON DELETE CASCADE,
 CHECK(revision>0),CHECK(app_id~'^[0-9]{5,30}$'),CHECK(graph_version~'^v[0-9]{2}\.0$')
);
CREATE TABLE trixus_meta_cloud.bindings(
 tenant_id TEXT NOT NULL,connection_id TEXT NOT NULL,app_key TEXT NOT NULL,waba_id TEXT NOT NULL,phone_id TEXT NOT NULL,
 token_box JSONB,revision INTEGER NOT NULL DEFAULT 1,verified_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,connection_id),UNIQUE(app_key,phone_id),
 FOREIGN KEY(tenant_id,connection_id)REFERENCES public.messaging_connections("tenantId",id)ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,app_key)REFERENCES trixus_meta_cloud.apps(tenant_id,id),CHECK(revision>0),CHECK(waba_id~'^[0-9]{5,30}$'),CHECK(phone_id~'^[0-9]{5,30}$')
);
CREATE TABLE trixus_meta_cloud.oauth_states(
 state_hash TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,connection_id TEXT NOT NULL,app_key TEXT NOT NULL,app_revision INTEGER NOT NULL,
 actor_membership_id TEXT NOT NULL,actor_context JSONB NOT NULL,expires_at TIMESTAMPTZ NOT NULL,consumed_at TIMESTAMPTZ,
 UNIQUE(tenant_id,connection_id,actor_membership_id),FOREIGN KEY(tenant_id,connection_id)REFERENCES trixus_meta_cloud.bindings(tenant_id,connection_id)ON DELETE CASCADE
);
CREATE TABLE trixus_meta_cloud.template_requests(
 tenant_id TEXT NOT NULL,message_id TEXT NOT NULL,connection_id TEXT NOT NULL,request JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,message_id),FOREIGN KEY(tenant_id,message_id)REFERENCES public.messages("tenantId",id)ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,connection_id)REFERENCES public.messaging_connections("tenantId",id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA trixus_meta_cloud FROM PUBLIC;

CREATE TABLE trixus_meta_cloud.audit(tenant_id TEXT NOT NULL,id TEXT PRIMARY KEY,actor_membership_id TEXT,app_key TEXT,connection_id TEXT,action TEXT NOT NULL,revision INTEGER,created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(tenant_id)REFERENCES public.tenants(id)ON DELETE CASCADE);
REVOKE ALL ON trixus_meta_cloud.audit FROM PUBLIC;
