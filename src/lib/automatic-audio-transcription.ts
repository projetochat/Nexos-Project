const prefix = "trixus:automatic-audio-transcription:";
export function automaticAudioTranscriptionEnabled(userId?: string | null) {
  if (!userId || typeof window === "undefined") return false;
  try {
    return localStorage.getItem(prefix + userId) === "enabled";
  } catch {
    return false;
  }
}
export function setAutomaticAudioTranscription(userId: string, enabled: boolean) {
  localStorage.setItem(prefix + userId, enabled ? "enabled" : "disabled");
  window.dispatchEvent(new Event("trixus:automatic-audio-transcription-changed"));
}
// Coalesce mounted copies of the same authorized message; manual retry remains available.
const pending = new Map<string, Promise<unknown>>();
let tail: Promise<unknown> = Promise.resolve();
export function queueAutomaticAudioTranscription<T>(
  key: string,
  work: () => Promise<T>,
): Promise<T> {
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const next = tail.catch(() => {}).then(work);
  pending.set(key, next);
  tail = next;
  void next.finally(() => pending.delete(key)).catch(() => {});
  return next;
}
