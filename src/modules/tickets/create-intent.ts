/** Per-tab recovery ledger: no draft, attachments, credentials or personal fields are persisted. */
export type TicketCreateIntent = { version: 1; key: string; fingerprint: string };
async function digest(value: unknown) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
export async function ticketIntentStorageKey(identityScope: readonly unknown[], origin: string) {
  return `trixus:tickets:create-intent:v1:${await digest([identityScope, origin])}`;
}
export async function ticketIntentFingerprint(input: object) {
  return digest(Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b))));
}
export function readTicketCreateIntent(
  storage: Storage,
  storageKey: string,
): TicketCreateIntent | null {
  const raw = storage.getItem(storageKey);
  if (raw === null) return null;
  const value = JSON.parse(raw) as Partial<TicketCreateIntent>;
  if (
    value.version !== 1 ||
    typeof value.key !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(value.key) ||
    typeof value.fingerprint !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.fingerprint)
  )
    throw Error(
      "Não foi possível recuperar a criação anterior. Reabra o chamado antes de tentar novamente.",
    );
  return value as TicketCreateIntent;
}
export function writeTicketCreateIntent(
  storage: Storage,
  storageKey: string,
  intent: TicketCreateIntent,
) {
  storage.setItem(storageKey, JSON.stringify(intent));
  if (storage.getItem(storageKey) !== JSON.stringify(intent))
    throw Error("Não foi possível preservar a criação do chamado para recuperação.");
}
