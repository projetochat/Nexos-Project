import { describe, it, expect } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import {
  GROUP_CALL_MAX_PARTICIPANTS,
  sfuRoomName,
  sfuPublicEndpoint,
  sfuJwt,
  validateSfuParticipantToken,
  participantGrant,
} from "./sfu-policy";
describe("self hosted ten participant authority", () => {
  it("isolates room identity by tenant and call", () => {
    const a = "00000000-0000-4000-8000-000000000001",
      b = "00000000-0000-4000-8000-000000000002";
    expect(GROUP_CALL_MAX_PARTICIPANTS).toBe(10);
    expect(sfuRoomName(a, b)).not.toBe(sfuRoomName(b, a));
    expect(() => sfuRoomName("../x", a)).toThrow();
  });
  it("rejects cloud fallbacks, credentials and non TLS public media", () => {
    for (const x of [
      "wss://other.example",
      new URL("wss://" + ["user", "pass"].join(":") + "@hom.trixus.com.br").href,
      "ws://hom.trixus.com.br",
      "wss://hom.trixus.com.br/?token=x",
    ])
      expect(() => sfuPublicEndpoint(x, "https://hom.trixus.com.br")).toThrow();
    expect(sfuPublicEndpoint("wss://hom.trixus.com.br/rtc", "https://hom.trixus.com.br")).toBe(
      "wss://hom.trixus.com.br/rtc",
    );
  });
  it("issues short lived room restricted participant grants without administration", () => {
    const key = "test-key-123",
      secret = randomBytes(32).toString("hex"),
      token = sfuJwt(key, secret, "participant-1", participantGrant("room-a"), "Name", 1000000),
      [header, payload, signature] = token.split("."),
      value = JSON.parse(Buffer.from(payload, "base64url").toString());
    expect(signature).toBe(
      createHmac("sha256", secret)
        .update(header + "." + payload)
        .digest("base64url"),
    );
    expect(value.sub).toBe("participant-1");
    expect(value.exp - value.nbf).toBe(65);
    expect(value.video.room).toBe("room-a");
    expect(value.video.roomAdmin).toBeUndefined();
    expect(value.video.canPublishData).toBe(false);
    expect(value.video.canPublishSources).toContain("screen_share");
  });
});

it("rejects changed or expired media grants at admission while allowing signed established-session revalidation", () => {
  const key = "test-key-123",
    secret = randomBytes(32).toString("hex"),
    id = "00000000-0000-4000-8000-000000000001",
    token = sfuJwt(key, secret, id, participantGrant("room-a"), "Name", 1000000);
  expect(validateSfuParticipantToken(token, key, secret, false, 1001000).identity).toBe(id);
  expect(() => validateSfuParticipantToken(token, key, secret, false, 1100000)).toThrow();
  expect(validateSfuParticipantToken(token, key, secret, true, 1100000).room).toBe("room-a");
  expect(() => validateSfuParticipantToken(token + "x", key, secret, true, 1100000)).toThrow();
});
