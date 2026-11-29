/** Operational configuration only. No secret values, provider calls or deployment. */
export const workerFlags = Object.freeze({
  "tickets-processor": [
    "TRIXUS_TICKETS_PROCESSORS_ENABLED",
    "TRIXUS_TICKET_ATTACHMENT_RECONCILE_ENABLED",
    "TRIXUS_TICKET_ATTACHMENT_RESCAN_ENABLED",
  ],
  "realtime-processor": ["TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED"],
  "chat-outbound": [
    "TRIXUS_CHAT_OUTBOUND_ENABLED",
    "TRIXUS_QUEUE_WORKER_ENABLED",
    "TRIXUS_OUTBOX_POLLER_ENABLED",
  ],
  "chat-maintenance": [
    "TRIXUS_CHAT_MAINTENANCE_ENABLED",
    "TRIXUS_HISTORY_IMPORT_WORKER_ENABLED",
    "TRIXUS_DEFERRED_REPLAY_WORKER_ENABLED",
    "TRIXUS_PENDING_STATUS_WORKER_ENABLED",
  ],
  "campaigns-processor": ["TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED"],
  "chat-schedules": ["TRIXUS_SCHEDULE_PROCESSOR_ENABLED", "TRIXUS_SCHEDULE_POLLER_ENABLED"],
  "chat-inactivity": ["TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "TRIXUS_INACTIVITY_POLLER_ENABLED"],
  "evolution-maintenance": ["TRIXUS_EVOLUTION_RECONCILIATION_ENABLED"],
  "directory-events": ["TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED"],
  "login-metrics-processor": ["TRIXUS_LOGIN_METRICS_PROCESSOR_ENABLED"],
  "tasks-processor": ["TRIXUS_TASKS_WORKER_ENABLED"],
});
const allFlags = [...new Set(Object.values(workerFlags).flat())];
const evolutionConsumers = [
  "chat",
  "chat-outbound",
  "chat-maintenance",
  "chat-schedules",
  "chat-inactivity",
  "evolution-ingress",
  "evolution-maintenance",
];
const realtimeProducers = [
  "identity",
  "control",
  "tickets",
  "chat",
  "campaigns",
  "tasks",
  "chat-outbound",
  "chat-maintenance",
  "campaigns-processor",
  "chat-schedules",
  "chat-inactivity",
  "tasks-processor",
  "evolution-ingress",
  "evolution-maintenance",
];
const reference = (value) => typeof value === "string" && /^[a-z][a-z0-9-]{1,95}$/.test(value);
function endpoint(value, httpsOnly = false) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Error("RUNTIME_ENDPOINT_REQUIRED");
  }
  if (
    !(httpsOnly ? ["https:"] : ["http:", "https:"]).includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("RUNTIME_ENDPOINT_INVALID");
  return url.toString().replace(/\/$/, "");
}
export function serviceRuntimeContract(service, manifest, input, ports) {
  if (!Object.hasOwn(manifest.services, service) || !input || input.schemaVersion !== 1)
    throw Error("REVIEWED_RUNTIME_CONFIGURATION_REQUIRED");
  if (input.runtimeProfile !== undefined && input.runtimeProfile !== "local-development")
    throw Error("UNKNOWN_RUNTIME_PROFILE");
  const local = input.runtimeProfile === "local-development";
  const environment = Object.fromEntries(allFlags.map((flag) => [flag, "false"]));
  if (input.controlEntitlementsEnabled !== true)
    throw Error("RUNTIME_CONTROL_ENTITLEMENTS_REQUIRED");
  environment.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED = "true";
  if (
    input.transactionalEmail?.enabled !== true &&
    !(local && input.transactionalEmail?.enabled === false)
  )
    throw Error("RUNTIME_PRODUCTION_INVITATION_EMAIL_REQUIRED");
  environment.TENANT_ADMIN_PROVISIONING_MODE = "invitation_email";
  const appUrl = new URL(endpoint(input.publicAppUrl, !local));
  if (local) {
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(appUrl.hostname) ||
      !appUrl.port ||
      Number(appUrl.port) < 1024
    )
      throw Error("LOCAL_DEVELOPMENT_LOOPBACK_ORIGIN_REQUIRED");
    environment.NODE_ENV = "development";
    environment.TRIXUS_ENVIRONMENT = "local";
  }
  if (appUrl.pathname !== "/") throw Error("RUNTIME_PUBLIC_ORIGIN_REQUIRED");
  environment.FRONTEND_ORIGIN = appUrl.origin;
  environment.TRIXUS_PUBLIC_APP_URL = appUrl.origin;
  for (const flag of workerFlags[service] ?? []) environment[flag] = "true";
  environment.TRIXUS_SESSION_CLEANUP_OWNER =
    service === "identity-maintenance" ? "identity-worker" : "disabled";
  environment.TRIXUS_EVENT_LEDGER_ENABLED = "true";
  if (["tasks", "tasks-processor"].includes(service)) environment.TRIXUS_TASKS_ENABLED = "true";
  if (service === "subscriptions") environment.TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED = "true";
  const secrets = {};
  const requireSecret = (key, ref) => {
    if (!reference(ref)) throw Error("RUNTIME_SECRET_REFERENCE_REQUIRED:" + key);
    secrets[key] = ref;
  };
  const internal = (target) => {
    const port = ports[target];
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
      throw Error("RUNTIME_TARGET_PORT_REQUIRED:" + target);
    return `http://${target}:${port}`;
  };
  if (realtimeProducers.includes(service) || service === "realtime-processor") {
    environment.TRIXUS_REALTIME_BRIDGE_URL = internal("realtime");
    requireSecret("TRIXUS_REALTIME_BRIDGE_SECRET", input.secretRefs?.realtimeBridge);
  }
  if (service === "realtime") {
    requireSecret("TRIXUS_REALTIME_BRIDGE_SECRET", input.secretRefs?.realtimeBridge);
    requireSecret("TRIXUS_TICKET_EVENT_BRIDGE_SECRET", input.secretRefs?.ticketBridge);
    environment.TRIXUS_REALTIME_ENABLED = "true";
  }
  if (["directory", "directory-events", "chat"].includes(service)) {
    requireSecret("TRIXUS_DIRECTORY_BRIDGE_SECRET", input.secretRefs?.directoryBridge);
    if (service !== "chat") environment.TRIXUS_DIRECTORY_BRIDGE_URL = internal("chat");
  }
  if (["tickets", "tickets-processor"].includes(service)) {
    environment.TRIXUS_TICKET_EVENT_OUTBOX_ENABLED = "true";
    environment.TRIXUS_TICKET_EVENT_BRIDGE_URL = internal("realtime");
    requireSecret("TRIXUS_TICKET_EVENT_BRIDGE_SECRET", input.secretRefs?.ticketBridge);
    requireSecret("TRIXUS_TICKETS_DELIVERY_KEYS_JSON", input.secretRefs?.ticketDeliveryKeys);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(input.ticketDeliveryActiveKeyId ?? ""))
      throw Error("RUNTIME_DELIVERY_KEY_ID_REQUIRED");
    environment.TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID = input.ticketDeliveryActiveKeyId;
    if (
      !input.scanner ||
      !/^[a-z0-9][a-z0-9.-]{0,252}$/.test(input.scanner.host) ||
      !Number.isSafeInteger(input.scanner.port) ||
      input.scanner.port < 1 ||
      input.scanner.port > 65535
    )
      throw Error("RUNTIME_SCANNER_REQUIRED");
    environment.TRIXUS_ATTACHMENT_SCANNER = "clamd";
    environment.TRIXUS_ATTACHMENT_SCANNER_HOST = input.scanner.host;
    environment.TRIXUS_ATTACHMENT_SCANNER_PORT = String(input.scanner.port);
  }
  if (["tasks", "tasks-processor"].includes(service)) {
    requireSecret("TASKS_SMTP_ENCRYPTION_KEY", input.secretRefs?.tasksEncryption);
    if (typeof input.tasksSmtpAllowedHosts !== "string" || !input.tasksSmtpAllowedHosts.trim())
      throw Error("RUNTIME_SMTP_HOST_POLICY_REQUIRED");
    environment.TRIXUS_TASKS_SMTP_ALLOWED_HOSTS = input.tasksSmtpAllowedHosts;
  }
  if (service === "chat") {
    environment.TRIXUS_NATIVE_CALLS_ENABLED = "false";
    if (input.nativeCalls?.enabled === true) {
      const publicUrl = new URL(endpoint(input.nativeCalls.publicUrl, !local));
      if (
        publicUrl.pathname !== "/" ||
        publicUrl.search ||
        publicUrl.hash ||
        publicUrl.username ||
        publicUrl.password
      )
        throw Error("NATIVE_CALL_PUBLIC_ORIGIN_REQUIRED");
      const max = input.nativeCalls.maxConcurrent ?? 1;
      if (!Number.isInteger(max) || max < 1 || max > 20)
        throw Error("NATIVE_CALL_CONCURRENCY_LIMIT_REQUIRED");
      const localPeerTest = local && input.nativeCalls.localPeerTest === true;
      const urls = input.nativeCalls.turnUrls ?? [];
      if (
        !Array.isArray(urls) ||
        (!urls.length && !localPeerTest) ||
        urls.some(
          (url) =>
            typeof url !== "string" ||
            !/^(turn|turns):[^\s/@,]+(?::\d+)?(?:\?transport=(?:udp|tcp))?$/.test(url),
        )
      )
        throw Error("NATIVE_CALL_OWN_TURN_REQUIRED");
      if (urls.length) requireSecret("TRIXUS_CALLS_TURN_SECRET", input.secretRefs?.callsTurn);
      environment.TRIXUS_NATIVE_CALLS_ENABLED = "true";
      environment.TRIXUS_CALLS_PUBLIC_URL = publicUrl.origin;
      environment.TRIXUS_CALLS_TURN_URLS = urls.join(",");
      environment.TRIXUS_CALLS_MAX_CONCURRENT = String(max);
    }
  }
  if (["chat", "chat-inactivity"].includes(service))
    requireSecret("AI_CREDENTIALS_ENCRYPTION_KEY", input.secretRefs?.aiEncryption);
  if (
    input.metaCloud?.enabled === true &&
    ["chat", "evolution-ingress", "chat-outbound"].includes(service)
  ) {
    requireSecret("META_CREDENTIALS_ENCRYPTION_KEY", input.secretRefs?.metaEncryption);
    if (input.metaCloud.publicBaseUrl) {
      const base = new URL(endpoint(input.metaCloud.publicBaseUrl, true));
      if (base.pathname !== "/" || ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
        throw Error("META_PUBLIC_HTTPS_ORIGIN_REQUIRED");
      environment.META_PUBLIC_BASE_URL = base.origin;
    }
  }
  if (typeof input.evolution?.enabled !== "boolean")
    throw Error("RUNTIME_EVOLUTION_DECISION_REQUIRED");
  if (evolutionConsumers.includes(service) && input.evolution.enabled) {
    environment.EVOLUTION_BASE_URL = endpoint(input.evolution.baseUrl);
    environment.EVOLUTION_WEBHOOK_PUBLIC_URL = endpoint(input.evolution.webhookPublicUrl, !local);
    if (local) {
      const callback = new URL(environment.EVOLUTION_WEBHOOK_PUBLIC_URL);
      if (callback.hostname !== "entry" || callback.port !== "3900")
        throw Error("LOCAL_DEVELOPMENT_PRIVATE_CALLBACK_REQUIRED");
    }
    if (new URL(environment.EVOLUTION_WEBHOOK_PUBLIC_URL).pathname !== "/api/webhooks/evolution")
      throw Error("RUNTIME_WEBHOOK_PATH_REQUIRED");
    requireSecret("EVOLUTION_API_KEY", input.secretRefs?.evolutionApi);
    requireSecret("EVOLUTION_WEBHOOK_SECRET", input.secretRefs?.evolutionWebhook);
  }
  if (
    evolutionConsumers.includes(service) &&
    !input.evolution.enabled &&
    service === "evolution-maintenance"
  )
    environment.TRIXUS_EVOLUTION_RECONCILIATION_ENABLED = "false";
  const redisConsumers = [
    "identity",
    "control",
    "chat",
    "campaigns",
    "chat-outbound",
    "chat-maintenance",
    "campaigns-processor",
    "chat-schedules",
    "chat-inactivity",
    "evolution-ingress",
    "evolution-maintenance",
    "realtime",
    "tasks",
    "tasks-processor",
  ];
  if (redisConsumers.includes(service)) requireSecret("REDIS_URL", `${service}-redis`);
  if (redisConsumers.includes(service) && service !== "realtime")
    environment.TRIXUS_QUEUE_ENABLED = "true";
  if (service === "realtime") {
    environment.TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED = "true";
    const publicUrl = new URL(endpoint(input.publicAppUrl, !local));
    if (publicUrl.pathname !== "/") throw Error("RUNTIME_PUBLIC_ORIGIN_REQUIRED");
    environment.TRIXUS_REALTIME_CORS_ORIGIN = publicUrl.origin;
  }
  const storageConsumers = [
    "control",
    "chat",
    "chat-outbound",
    "chat-maintenance",
    "evolution-ingress",
    "campaigns",
    "campaigns-processor",
    "chat-schedules",
    "tickets",
    "tickets-processor",
    "tasks-processor",
  ];
  if (storageConsumers.includes(service)) {
    environment.TRIXUS_MESSAGE_STORAGE_PROVIDER = "local";
    environment.TRIXUS_MESSAGE_STORAGE_LOCAL_PATH = "/var/lib/trixus/messages";
  }
  if (["control", "tickets", "tickets-processor"].includes(service)) {
    environment.TRIXUS_STORAGE_PROVIDER = "local";
    environment.TRIXUS_STORAGE_LOCAL_PATH = "/var/lib/trixus/tickets";
  }
  if (typeof input.transactionalEmail?.enabled !== "boolean")
    throw Error("RUNTIME_EMAIL_DECISION_REQUIRED");
  const emailConsumers = [
    "identity",
    "control",
    "tickets",
    "tickets-processor",
    ...evolutionConsumers,
  ];
  if (emailConsumers.includes(service)) {
    environment.TENANT_ADMIN_PROVISIONING_MODE = input.transactionalEmail.enabled
      ? "invitation_email"
      : "temporary_password";
    if (input.transactionalEmail.enabled) {
      if (
        typeof input.transactionalEmail.from !== "string" ||
        !input.transactionalEmail.from.includes("@") ||
        /[\r\n]/.test(input.transactionalEmail.from)
      )
        throw Error("RUNTIME_EMAIL_SENDER_REQUIRED");
      requireSecret("RESEND_API_KEY", input.secretRefs?.transactionalEmail);
      environment.TRIXUS_EMAIL_FROM = input.transactionalEmail.from;
      environment.TRIXUS_PUBLIC_APP_URL = endpoint(input.publicAppUrl, !local);
    }
  }
  if (["login-metrics-collector", "login-metrics-processor"].includes(service)) {
    const metrics = input.loginMetrics;
    if (
      !metrics ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(metrics.sourceId ?? "") ||
      !["local", "homologation", "production"].includes(metrics.environment) ||
      !Number.isFinite(Date.parse(metrics.startAt)) ||
      new Date(metrics.startAt).toISOString() !== metrics.startAt
    )
      throw Error("RUNTIME_LOGIN_METRICS_REQUIRED");
    environment.TRIXUS_LOGIN_METRICS_ENABLED = "true";
    environment.TRIXUS_LOGIN_METRICS_COLLECTOR = "true";
    environment.TRIXUS_LOGIN_METRICS_SOURCE_ID = metrics.sourceId;
    environment.TRIXUS_LOGIN_METRICS_ENVIRONMENT = metrics.environment;
    environment.TRIXUS_LOGIN_METRICS_START_AT = metrics.startAt;
    requireSecret("TRIXUS_LOGIN_METRICS_KEY", input.secretRefs?.loginMetricsKey);
    requireSecret("TRIXUS_LOGIN_METRICS_PEERS_JSON", input.secretRefs?.loginMetricsPeers);
  }
  return {
    service,
    environment,
    secretRefs: secrets,
    integrationLimits: input.evolution.enabled
      ? []
      : ["Evolution deliberately unconfigured; WhatsApp operations unavailable"],
  };
}
