/** Process liveness only: deliberately does not check database, queues or storage. */
export function processLiveness() {
  return {
    ok: true,
    service: /^[a-z][a-z0-9-]{1,63}$/.test(process.env.TRIXUS_SERVICE_NAME ?? "")
      ? process.env.TRIXUS_SERVICE_NAME
      : "trixus-api",
    status: "alive",
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}
