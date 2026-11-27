import type { RealtimeEnvelope } from "@/lib/realtime/events";
import type { QueueId } from "@/lib/queue-prefs";

export const NOTIFICATION_QUEUES: { id: QueueId; label: string }[] = [
  { id: "leads", label: "Lead" },
  { id: "fila", label: "Fila" },
  { id: "standby", label: "Stand by" },
  { id: "ativas", label: "Ativo" },
];
const QUEUE_PREFERENCE_PREFIX = "trixus:inbox-notification-queues:";

export function inboxNotificationQueues(userId?: string | null): QueueId[] {
  const defaults = NOTIFICATION_QUEUES.map(({ id }) => id);
  if (typeof window === "undefined" || !userId) return defaults;
  try {
    const raw = window.localStorage.getItem(`${QUEUE_PREFERENCE_PREFIX}${userId}`);
    const saved: unknown = raw === null ? null : JSON.parse(raw);
    return Array.isArray(saved) ? defaults.filter((id) => saved.includes(id)) : defaults;
  } catch {
    return defaults;
  }
}

export function setInboxNotificationQueues(userId: string, queues: QueueId[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(`${QUEUE_PREFERENCE_PREFIX}${userId}`, JSON.stringify(queues));
}

export function shouldNotifyInboxUpdate(event: RealtimeEnvelope, userId?: string | null) {
  if (!isInboundConversationUpdate(event)) return false;
  const data = event.data as {
    notificationQueue?: QueueId | null;
    tagNotification?: boolean;
    reason?: string;
  };
  if (data.reason === "inbound.created" && data.tagNotification === true)
    return inboxTagNotificationSoundEnabled(userId);
  if (!inboxNotificationSoundEnabled(userId)) return false;
  const queue = data.notificationQueue;
  const selected = inboxNotificationQueues(userId);
  // Older servers do not include the queue; only allow their alerts when all are selected.
  return queue === undefined
    ? selected.length === NOTIFICATION_QUEUES.length
    : queue !== null && selected.includes(queue);
}

let audioContext: AudioContext | null = null;
let lastPlayedAt = 0;
const SOUND_PREFERENCE_PREFIX = "trixus:inbox-notification-sound:";
const TAG_SOUND_PREFERENCE_PREFIX = "trixus:inbox-tag-notification-sound:";

export function inboxNotificationSoundEnabled(userId?: string | null) {
  if (typeof window === "undefined" || !userId) return true;
  return window.localStorage.getItem(`${SOUND_PREFERENCE_PREFIX}${userId}`) !== "disabled";
}

export function setInboxNotificationSoundEnabled(userId: string, enabled: boolean) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    `${SOUND_PREFERENCE_PREFIX}${userId}`,
    enabled ? "enabled" : "disabled",
  );
  window.dispatchEvent(
    new CustomEvent("trixus:inbox-notification-sound-changed", { detail: { userId, enabled } }),
  );
}

export function inboxTagNotificationSoundEnabled(userId?: string | null) {
  if (typeof window === "undefined" || !userId) return true;
  return window.localStorage.getItem(`${TAG_SOUND_PREFERENCE_PREFIX}${userId}`) !== "disabled";
}

export function setInboxTagNotificationSoundEnabled(userId: string, enabled: boolean) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    `${TAG_SOUND_PREFERENCE_PREFIX}${userId}`,
    enabled ? "enabled" : "disabled",
  );
}

export function applyInboxNotificationSoundPreference(userId: string, enabled: boolean) {
  const queues = enabled ? NOTIFICATION_QUEUES.map(({ id }) => id) : [];
  setInboxNotificationQueues(userId, queues);
  setInboxNotificationSoundEnabled(userId, enabled);
  setInboxTagNotificationSoundEnabled(userId, enabled);
  return queues;
}

export function isInboundConversationUpdate(event: RealtimeEnvelope) {
  if (event.event !== "conversation.updated") return false;
  const reason = (event.data as { reason?: string } | undefined)?.reason;
  return reason === "inbound.created" || reason === "inbound.updated";
}

/** Enables the browser audio context after a user interaction. */
export function prepareInboxNotificationSound() {
  const context = getAudioContext();
  if (context?.state === "suspended") void context.resume().catch(() => undefined);
}

/** Plays a short, unobtrusive notification for a received WhatsApp message. */
export function playInboxNotificationSound(
  userId?: string | null,
  options?: { tagNotification?: boolean },
) {
  if (
    options?.tagNotification
      ? !inboxTagNotificationSoundEnabled(userId)
      : !inboxNotificationSoundEnabled(userId)
  )
    return;
  const context = getAudioContext();
  if (!context || context.state !== "running") return;

  const now = Date.now();
  if (now - lastPlayedAt < 250) return;
  lastPlayedAt = now;

  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const startAt = context.currentTime;
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(784, startAt);
  oscillator.frequency.exponentialRampToValueAtTime(1_046, startAt + 0.12);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(0.08, startAt + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + 0.23);
}

function getAudioContext() {
  if (typeof window === "undefined" || !window.AudioContext) return null;
  audioContext ??= new window.AudioContext();
  return audioContext;
}
