/** Design-contract exerciser only. No HTTP registration or production authentication. */
export function checkInternalCommand(message, policy, verifyCredential) {
  const bounded = (value) => typeof value === "string" && value.length > 0 && value.length <= 128;
  if (
    !policy ||
    !Number.isFinite(policy.now) ||
    !Number.isFinite(policy.maximumCredentialLifetime) ||
    policy.maximumCredentialLifetime <= 0 ||
    !bounded(policy.audience) ||
    !Array.isArray(policy.allowedCallers) ||
    !Array.isArray(policy.operations) ||
    policy.allowedCallers.some((v) => !bounded(v)) ||
    policy.operations.some((v) => !bounded(v))
  )
    throw new Error("INVALID_POLICY");
  if (typeof verifyCredential !== "function") throw new Error("TRUSTED_VERIFIER_REQUIRED");
  if (!message || message.contract !== "trixus.internal.design/v1")
    throw new Error("CONTRACT_VERSION");
  for (const field of ["principal", "actor", "verified", "transaction", "databaseRole"])
    if (Object.hasOwn(message, field)) throw new Error("CALLER_CANNOT_ASSERT_AUTHORITY");
  if (
    typeof message.credential !== "string" ||
    !message.credential.length ||
    message.credential.length > 8192
  )
    throw new Error("INVALID_CREDENTIAL_FORMAT");
  const verified = verifyCredential(message.credential);
  if (!verified || verified.verified !== true) throw new Error("PROCESS_UNAUTHENTICATED");
  if (!policy.allowedCallers.includes(verified.subject) || verified.audience !== policy.audience)
    throw new Error("PROCESS_SCOPE");
  if (
    !Number.isFinite(verified.expiresAt) ||
    verified.expiresAt <= policy.now ||
    !Number.isFinite(verified.issuedAt) ||
    verified.issuedAt > policy.now ||
    verified.expiresAt - verified.issuedAt > policy.maximumCredentialLifetime
  )
    throw new Error("PROCESS_CREDENTIAL_TIME");
  if (!bounded(verified.tenantId) || message.tenantId !== verified.tenantId)
    throw new Error("TENANT_SCOPE");
  if (
    !policy.operations.includes(message.operation) ||
    !Array.isArray(verified.operations) ||
    !verified.operations.includes(message.operation)
  )
    throw new Error("OPERATION_SCOPE");
  if (!bounded(verified.actorUserId) || !bounded(verified.actorSessionId))
    throw new Error("DELEGATED_ACTOR_REQUIRED");
  if (
    typeof message.commandId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(message.commandId) ||
    typeof message.idempotencyKey !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(message.idempotencyKey)
  )
    throw new Error("COMMAND_IDENTITY");
  if (
    !Number.isFinite(message.deadline) ||
    message.deadline <= policy.now ||
    message.deadline > verified.expiresAt
  )
    throw new Error("COMMAND_DEADLINE");
  return {
    tenantId: verified.tenantId,
    actorUserId: verified.actorUserId,
    actorSessionId: verified.actorSessionId,
    caller: verified.subject,
    operation: message.operation,
    commandId: message.commandId,
  };
}
export function checkIntegrationEnvelope(event, allowedTypes) {
  const bounded = (value) => typeof value === "string" && value.length > 0 && value.length <= 128;
  if (!event || event.profile !== "trixus.integration.design/v1" || event.version !== 1)
    throw new Error("EVENT_VERSION");
  if (
    !allowedTypes.includes(event.type) ||
    !bounded(event.tenantId) ||
    !bounded(event.aggregateId) ||
    typeof event.eventId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(event.eventId) ||
    !Number.isSafeInteger(event.aggregateVersion) ||
    event.aggregateVersion < 1 ||
    !bounded(event.correlationId)
  )
    throw new Error("EVENT_IDENTITY");
  for (const field of ["password", "accessToken", "refreshToken", "privateKey"])
    if (Object.hasOwn(event, field) || Object.hasOwn(event.data ?? {}, field))
      throw new Error("SENSITIVE_ENVELOPE_FIELD");
  return {
    deduplicationKey: JSON.stringify([event.tenantId, event.type, event.eventId]),
    orderingKey: JSON.stringify([event.tenantId, event.aggregateId]),
  };
}
