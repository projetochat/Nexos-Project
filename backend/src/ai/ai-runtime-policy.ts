/** Shared policy for manual and scheduled work; never mutates or sends messages. */
export function mayGenerateAiReply(input: {
  controller: string;
  automaticSuspended: boolean;
  respondImmediately: boolean;
  lastProcessedMessageId: string | null;
  idleAttemptMessageId: string | null;
  latestId: string;
  latestDirection: string;
  idle: boolean;
  queue: string | null;
}) {
  if (input.controller === "HUMAN" || !input.queue || input.queue === "standby") return false;
  if (
    input.latestId === input.lastProcessedMessageId ||
    input.latestId === input.idleAttemptMessageId
  )
    return false;
  if (input.latestDirection === "INBOUND") return true;
  return (
    input.latestDirection === "OUTBOUND" &&
    (input.respondImmediately || (input.idle && !input.idleAttemptMessageId))
  );
}
