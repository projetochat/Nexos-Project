import { describe, expect, it } from "vitest";
import { readConversationRoutingResponse } from "./conversation-routing-response";

describe("nullable conversation routing HTTP contract", () => {
  it("normalizes the existing empty 200 response to no routing", async () => {
    await expect(
      readConversationRoutingResponse(new Response(null, { status: 200 })),
    ).resolves.toBeNull();
  });
  it("accepts explicit JSON null and a populated routing state", async () => {
    await expect(readConversationRoutingResponse(new Response("null"))).resolves.toBeNull();
    const routing = { preferredMembershipId: "preferred", reason: "preferred" };
    await expect(
      readConversationRoutingResponse(new Response(JSON.stringify(routing))),
    ).resolves.toEqual(routing);
  });
  it("does not hide a malformed nonempty response", async () => {
    await expect(
      readConversationRoutingResponse(new Response('{"preferredMembershipId":')),
    ).rejects.toThrow(SyntaxError);
  });
});
