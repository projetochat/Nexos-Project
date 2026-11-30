import { describe, it, expect } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import {
  callPublicUrl,
  callSignal,
  callToken,
  callTokenHash,
  validCallToken,
  turnCredentials,
  protocolInvitationToken,
  protocolInvitationId,
  sameInvitationToken,
  validInvitationToken,
} from "./native-call-policy";
describe("native call security boundary", () => {
  it("uses opaque random tokens and digests", () => {
    const a = callToken(),
      b = callToken();
    expect(validCallToken(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(callTokenHash(a)).toHaveLength(64);
    expect(callTokenHash(a)).not.toBe(a);
    expect(validCallToken(a + "x")).toBe(false);
  });
  it("rejects insecure or credential-bearing URLs", () => {
    for (const url of [
      "http://example.com",
      new URL("https://" + ["user", "pass"].join(":") + "@example.com").href,
      "https://example.com/?token=x",
      "https://example.com/#token",
      "https://example.com/path",
    ])
      expect(() => callPublicUrl(url)).toThrow();
    expect(callPublicUrl("https://calls.example.com/").origin).toBe("https://calls.example.com");
    expect(callPublicUrl("http://localhost:3000/").hostname).toBe("localhost");
  });
  it("accepts only bounded WebRTC signals", () => {
    expect(callSignal({ type: "offer", sdp: "v=0\r\n" })).toEqual({
      type: "offer",
      sdp: "v=0\r\n",
    });
    for (const value of [
      null,
      [],
      { type: "chat", text: "x" },
      { type: "offer", sdp: "v=0", tenantId: "other" },
      { type: "answer", sdp: "v=0" + "x".repeat(65536) },
      { type: "candidate", candidate: "x", sdpMLineIndex: -1 },
    ])
      expect(() => callSignal(value)).toThrow();
  });
  it("issues role-bound expiring Coturn credentials", () => {
    const secret = randomBytes(32).toString("hex"),
      end = new Date("2026-12-01T00:00:00Z");
    const host = turnCredentials(secret, "room", "HOST", end),
      guest = turnCredentials(secret, "room", "GUEST", end);
    expect(host.username).toBe(`${end.getTime() / 1000}:room:HOST`);
    expect(host.credential).toBe(createHmac("sha1", secret).update(host.username).digest("base64"));
    expect(host.credential).not.toBe(guest.credential);
  });
});

it("keeps protocol links stable while binding them to their exact protocol context", () => {
  const id = "48d72fb6-7215-42d1-910a-bfd6c5130799",
    digest = callTokenHash(callToken());
  const a = protocolInvitationToken(id, digest, "tenant-a:contact-a:protocol-1");
  expect(a).toBe(protocolInvitationToken(id, digest, "tenant-a:contact-a:protocol-1"));
  expect(protocolInvitationId(a)).toBe(id);
  expect(validInvitationToken(a)).toBe(true);
  expect(validCallToken(a)).toBe(false);
  for (const context of [
    "tenant-b:contact-a:protocol-1",
    "tenant-a:contact-b:protocol-1",
    "tenant-a:contact-a:protocol-2",
  ])
    expect(sameInvitationToken(a, protocolInvitationToken(id, digest, context))).toBe(false);
  expect(
    sameInvitationToken(
      a,
      protocolInvitationToken(id, callTokenHash(callToken()), "tenant-a:contact-a:protocol-1"),
    ),
  ).toBe(false);
  expect(protocolInvitationId(a + "x")).toBeNull();
});
