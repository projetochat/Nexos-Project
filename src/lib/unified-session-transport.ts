/** Dependency-free bridge: API registration never initializes React/session state. */
export type UnifiedSessionTransport = {
  centralRequest: <T>(path: string, init?: RequestInit) => Promise<T>;
  apiBaseUrl: () => string;
  fetch: typeof fetch;
  logoutPlatform: () => Promise<unknown>;
};
let transport: UnifiedSessionTransport | null = null;

export function configureUnifiedSessionTransport(value: UnifiedSessionTransport) {
  transport = value;
}
export function getUnifiedSessionTransport() {
  if (!transport) throw new Error("Transporte de sessão não configurado.");
  return transport;
}
