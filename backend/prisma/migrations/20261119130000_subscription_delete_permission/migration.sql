-- Explicit new permission; no grants to existing common profiles.
INSERT INTO permissions (id,description) VALUES ('platform.subscriptions.delete','Excluir assinaturas sem tenant ou financeiro vinculado') ON CONFLICT(id) DO NOTHING;
