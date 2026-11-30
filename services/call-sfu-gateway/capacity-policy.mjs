/** Capacity follows the approved five rooms of ten participants; the authority still admits each peer. */
export const MAX_GATEWAY_PEERS = 50;
export function gatewayAtCapacity(active, pending) {
  return active + pending >= MAX_GATEWAY_PEERS;
}
export function privateSfuUrl(value = "http://127.0.0.1:7880") {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !["7880", "7884"].includes(url.port) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw Error("INVALID_PRIVATE_SFU");
  }
  return url;
}
