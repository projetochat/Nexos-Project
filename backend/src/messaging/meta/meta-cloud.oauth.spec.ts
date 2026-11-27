import { describe, it, expect } from "vitest";
import { metaState, metaStateHash, metaAuthorizationUrl, metaPublicBase } from "./meta-cloud.oauth";
describe("Meta login boundary", () => {
  it("creates unguessable states and stores only a stable digest", () => {
    const a = metaState(),
      b = metaState();
    expect(a.value).not.toBe(b.value);
    expect(a.hash).toBe(metaStateHash(a.value));
    expect(a.hash).not.toContain(a.value);
    expect(() => metaStateHash("../bad")).toThrow();
  });
  it("uses only the configured HTTPS callback, never a caller redirect", () => {
    const s = metaState();
    const u = new URL(
      metaAuthorizationUrl({
        appId: "123456",
        configId: "987654",
        graphVersion: "v24.0",
        state: s.value,
        publicBase: "https://dev.example.test",
      }),
    );
    expect(u.origin).toBe("https://www.facebook.com");
    expect(u.searchParams.get("redirect_uri")).toBe(
      "https://dev.example.test/api/messaging/meta/oauth/callback",
    );
    expect(u.searchParams.get("state")).toBe(s.value);
    expect(u.searchParams.has("access_token")).toBe(false);
  });
  it.each([
    "http://dev.example.test",
    "https://localhost",
    "https://user:pass@dev.example.test",
    "https://dev.example.test/other",
    "https://dev.example.test?redirect=evil",
  ])("rejects invalid public callback %s", (value) =>
    expect(() => metaPublicBase(value)).toThrow(),
  );
});
