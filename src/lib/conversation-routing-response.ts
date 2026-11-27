import type { ApiConversationRouting } from "./trixus-api";

/** The legacy routing endpoint sends an empty 200 when no preferred routing exists. */
export async function readConversationRoutingResponse(
  response: Response,
): Promise<ApiConversationRouting | null> {
  const body = await response.text();
  if (!body.trim()) return null;
  // Invalid nonempty JSON must still fail; only this nullable endpoint permits no body.
  return JSON.parse(body) as ApiConversationRouting | null;
}
