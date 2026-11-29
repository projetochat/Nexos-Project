import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { serviceRuntimeContract, workerFlags } from "./service-runtime-contract.mjs";
const manifest = JSON.parse(
  readFileSync(new URL("../../backend/services.manifest.json", import.meta.url)),
);
const ports = Object.fromEntries(Object.keys(manifest.services).map((s, i) => [s, 4100 + i]));
const input = () => ({
  schemaVersion: 1,
  controlEntitlementsEnabled: true,
  publicAppUrl: "https://platform.example.invalid",
  secretRefs: Object.fromEntries(
    [
      "realtimeBridge",
      "ticketBridge",
      "directoryBridge",
      "ticketDeliveryKeys",
      "tasksEncryption",
      "aiEncryption",
      "evolutionApi",
      "evolutionWebhook",
      "loginMetricsKey",
      "loginMetricsPeers",
      "transactionalEmail",
    ].map((key) => [key, "reviewed-" + key.toLowerCase()]),
  ),
  ticketDeliveryActiveKeyId: "reviewed-key",
  scanner: { host: "scanner", port: 3310 },
  tasksSmtpAllowedHosts: "smtp.example.invalid",
  evolution: {
    enabled: true,
    baseUrl: "http://evolution:8080",
    webhookPublicUrl: "https://platform.example.invalid/api/webhooks/evolution",
  },
  transactionalEmail: { enabled: true, from: "Trixus <test@example.invalid>" },
  loginMetrics: { sourceId: "local", environment: "local", startAt: "2026-11-06T00:00:00.000Z" },
});
test("allows an explicit local development profile only with a loopback origin and private callback", () => {
  const local = {
    ...input(),
    runtimeProfile: "local-development",
    publicAppUrl: "http://localhost:3000",
    transactionalEmail: { enabled: false },
    evolution: {
      ...input().evolution,
      webhookPublicUrl: "http://entry:3900/api/webhooks/evolution",
    },
  };
  const config = serviceRuntimeContract("control", manifest, local, ports);
  assert.equal(config.environment.NODE_ENV, "development");
  assert.equal(config.environment.TRIXUS_ENVIRONMENT, "local");
  assert.equal(config.environment.FRONTEND_ORIGIN, "http://localhost:3000");
  assert.equal(config.environment.TENANT_ADMIN_PROVISIONING_MODE, "temporary_password");
  assert.ok(!config.secretRefs.RESEND_API_KEY);
  assert.throws(
    () =>
      serviceRuntimeContract(
        "control",
        manifest,
        { ...local, publicAppUrl: "http://outside.example:3000" },
        ports,
      ),
    /LOOPBACK/,
  );
  assert.throws(
    () =>
      serviceRuntimeContract(
        "chat",
        manifest,
        {
          ...local,
          evolution: {
            ...local.evolution,
            webhookPublicUrl: "http://outside.example:3900/api/webhooks/evolution",
          },
        },
        ports,
      ),
    /PRIVATE_CALLBACK/,
  );
  assert.throws(
    () =>
      serviceRuntimeContract("control", manifest, { ...local, runtimeProfile: undefined }, ports),
    /INVITATION_EMAIL/,
  );
  assert.throws(() =>
    serviceRuntimeContract(
      "control",
      manifest,
      { ...input(), publicAppUrl: "http://localhost:3000" },
      ports,
    ),
  );
});
test("enables only each worker's owned consumers across all 23 compositions", () => {
  for (const service of Object.keys(manifest.services)) {
    const config = serviceRuntimeContract(service, manifest, input(), ports);
    for (const [owner, flags] of Object.entries(workerFlags))
      for (const flag of flags)
        assert.equal(config.environment[flag], service === owner ? "true" : "false");
  }
  assert.equal(
    serviceRuntimeContract("tasks", manifest, input(), ports).environment.TRIXUS_TASKS_ENABLED,
    "true",
  );
  assert.equal(
    serviceRuntimeContract("tasks", manifest, input(), ports).environment
      .TRIXUS_TASKS_WORKER_ENABLED,
    "false",
  );
});
test("rejects missing provider key and unsafe webhook target before preparing a runnable configuration", () => {
  const bad = input();
  delete bad.secretRefs.evolutionApi;
  assert.throws(
    () => serviceRuntimeContract("chat", manifest, bad, ports),
    /RUNTIME_SECRET_REFERENCE_REQUIRED/,
  );
  for (const value of [
    "http://platform.example.invalid/api/webhooks/evolution",
    "https://user:password@platform.example.invalid/api/webhooks/evolution",
    "https://platform.example.invalid/wrong",
    "https://platform.example.invalid/api/webhooks/evolution?token=x",
  ]) {
    const candidate = input();
    candidate.evolution.webhookPublicUrl = value;
    assert.throws(() => serviceRuntimeContract("chat", manifest, candidate, ports));
  }
});
test("configures both sides of each bridge with corresponding reference and limits distribution", () => {
  const dir = serviceRuntimeContract("directory", manifest, input(), ports),
    chat = serviceRuntimeContract("chat", manifest, input(), ports);
  assert.equal(
    dir.secretRefs.TRIXUS_DIRECTORY_BRIDGE_SECRET,
    chat.secretRefs.TRIXUS_DIRECTORY_BRIDGE_SECRET,
  );
  assert.equal(dir.environment.TRIXUS_DIRECTORY_BRIDGE_URL, `http://chat:${ports.chat}`);
  assert.equal(
    serviceRuntimeContract("subscriptions", manifest, input(), ports).secretRefs.EVOLUTION_API_KEY,
    undefined,
  );
  const tickets = serviceRuntimeContract("tickets", manifest, input(), ports);
  assert.equal(tickets.environment.TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID, "reviewed-key");
  assert.equal(tickets.environment.TRIXUS_ATTACHMENT_SCANNER, "clamd");
});
test("deliberately disabled provider is an explicit limitation rather than a successful WhatsApp configuration", () => {
  const config = input();
  config.evolution.enabled = false;
  const result = serviceRuntimeContract("evolution-maintenance", manifest, config, ports);
  assert.equal(result.environment.TRIXUS_EVOLUTION_RECONCILIATION_ENABLED, "false");
  assert.equal(result.secretRefs.EVOLUTION_API_KEY, undefined);
  assert.equal(result.integrationLimits.length, 1);
});
test("keyring, scanner and SMTP policy cannot silently disappear", () => {
  for (const remove of [(x) => delete x.ticketDeliveryActiveKeyId, (x) => delete x.scanner]) {
    const candidate = input();
    remove(candidate);
    assert.throws(() => serviceRuntimeContract("tickets", manifest, candidate, ports));
  }
  const candidate = input();
  delete candidate.tasksSmtpAllowedHosts;
  assert.throws(
    () => serviceRuntimeContract("tasks-processor", manifest, candidate, ports),
    /SMTP_HOST_POLICY/,
  );
});

test("production configuration requires active module control and invitation email", () => {
  for (const service of Object.keys(manifest.services)) {
    const config = serviceRuntimeContract(service, manifest, input(), ports);
    assert.equal(config.environment.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED, "true");
    assert.equal(config.environment.TENANT_ADMIN_PROVISIONING_MODE, "invitation_email");
  }
  const disabledControl = input();
  disabledControl.controlEntitlementsEnabled = false;
  assert.throws(
    () => serviceRuntimeContract("chat", manifest, disabledControl, ports),
    /CONTROL_ENTITLEMENTS_REQUIRED/,
  );
  const disabledEmail = input();
  disabledEmail.transactionalEmail.enabled = false;
  assert.throws(
    () => serviceRuntimeContract("control", manifest, disabledEmail, ports),
    /PRODUCTION_INVITATION_EMAIL_REQUIRED/,
  );
});

test("Meta credentials are assigned only to the three direct Chat transport consumers", () => {
  const config = input();
  config.metaCloud = { enabled: true, publicBaseUrl: "https://dev.example.invalid" };
  config.secretRefs.metaEncryption = "reviewed-meta-key";
  for (const service of Object.keys(manifest.services)) {
    const value = serviceRuntimeContract(service, manifest, config, ports);
    if (["chat", "evolution-ingress", "chat-outbound"].includes(service)) {
      assert.equal(value.secretRefs.META_CREDENTIALS_ENCRYPTION_KEY, "reviewed-meta-key");
      assert.equal(value.environment.META_PUBLIC_BASE_URL, "https://dev.example.invalid");
    } else assert.equal(value.secretRefs.META_CREDENTIALS_ENCRYPTION_KEY, undefined);
  }
  const missing = input();
  missing.metaCloud = { enabled: true };
  assert.throws(
    () => serviceRuntimeContract("chat", manifest, missing, ports),
    /SECRET_REFERENCE_REQUIRED:META_CREDENTIALS_ENCRYPTION_KEY/,
  );
  const invalid = input();
  invalid.metaCloud = { enabled: true, publicBaseUrl: "http://example.invalid" };
  invalid.secretRefs.metaEncryption = "reviewed-meta-key";
  assert.throws(() => serviceRuntimeContract("chat", manifest, invalid, ports));
});
test("native calls remain off unless own public origin, relay and secret are explicit", () => {
  assert.equal(
    serviceRuntimeContract("chat", manifest, input(), ports).environment
      .TRIXUS_NATIVE_CALLS_ENABLED,
    "false",
  );
  const configured = input();
  configured.nativeCalls = {
    enabled: true,
    publicUrl: "https://hom.example.invalid/",
    turnUrls: ["turn:relay.example.invalid:3478?transport=udp"],
    maxConcurrent: 1,
  };
  configured.secretRefs.callsTurn = "reviewed-calls-turn";
  const result = serviceRuntimeContract("chat", manifest, configured, ports);
  assert.equal(result.environment.TRIXUS_CALLS_MAX_CONCURRENT, "1");
  assert.equal(result.secretRefs.TRIXUS_CALLS_TURN_SECRET, "reviewed-calls-turn");
  for (const override of [
    { publicUrl: "http://example.invalid/" },
    { turnUrls: [] },
    { maxConcurrent: 0 },
  ])
    assert.throws(() =>
      serviceRuntimeContract(
        "chat",
        manifest,
        { ...configured, nativeCalls: { ...configured.nativeCalls, ...override } },
        ports,
      ),
    );
  const noSecret = {
    ...configured,
    secretRefs: { ...configured.secretRefs, callsTurn: undefined },
  };
  assert.throws(() => serviceRuntimeContract("chat", manifest, noSecret, ports));
});
