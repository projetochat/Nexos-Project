-- Chat-owned durable configuration and popup cadence. Message history remains the source of waiting cycles.
CREATE SCHEMA trixus_chat_waiting;
REVOKE ALL ON SCHEMA trixus_chat_waiting FROM PUBLIC;

CREATE TABLE trixus_chat_waiting.configuration (
  tenant_id TEXT PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  configuration JSONB NOT NULL CHECK (jsonb_typeof(configuration) = 'object'),
  updated_by_membership_id TEXT,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id, updated_by_membership_id) REFERENCES public.tenant_memberships("tenantId", id)
    ON DELETE SET NULL (updated_by_membership_id)
);

CREATE TABLE trixus_chat_waiting.popup_checkpoints (
  tenant_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  configuration_revision INTEGER NOT NULL CHECK (configuration_revision > 0),
  last_presented_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (tenant_id, membership_id),
  FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, membership_id) REFERENCES public.tenant_memberships("tenantId", id) ON DELETE CASCADE
);

CREATE TABLE trixus_chat_waiting.alert_receipts (
  tenant_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  cycle_message_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('agent', 'supervision')),
  first_presented_at TIMESTAMPTZ(3) NOT NULL,
  last_presented_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (tenant_id, membership_id, conversation_id, cycle_message_id, level),
  FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, membership_id) REFERENCES public.tenant_memberships("tenantId", id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES public.conversations("tenantId", id) ON DELETE CASCADE,
  CHECK (last_presented_at >= first_presented_at)
);
REVOKE ALL ON ALL TABLES IN SCHEMA trixus_chat_waiting FROM PUBLIC;
