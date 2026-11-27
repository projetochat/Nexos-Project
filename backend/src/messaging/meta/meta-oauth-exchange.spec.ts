import { describe, it, expect, vi } from "vitest";
import { exchangeMetaCode } from "./meta-oauth-exchange";
const input = {
  appId: "123456",
  appSecret: "synthetic-secret",
  graphVersion: "v24.0",
  code: "synthetic-code",
  redirectUri: "https://dev.example.test/api/messaging/meta/oauth/callback",
};
describe("Meta code exchange", () => {
  it("exchanges only at the fixed host", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{"access_token":"synthetic-token"}'));
    expect(await exchangeMetaCode(input, fetcher)).toBe("synthetic-token");
    const u = new URL(String(fetcher.mock.calls[0][0]));
    expect(u.origin).toBe("https://graph.facebook.com");
    expect(u.pathname).toBe("/v24.0/oauth/access_token");
    expect(u.searchParams.get("redirect_uri")).toBe(input.redirectUri);
  });
  it.each(["null", "{}", '{"error":{"message":"synthetic-secret"}}'])(
    "never reflects a failed payload %s",
    async (body) => {
      const fetcher = () => Promise.resolve(new Response(body, { status: 400 }));
      await expect(exchangeMetaCode(input, fetcher)).rejects.toThrow("não concluiu");
      await exchangeMetaCode(input, fetcher).catch((e) =>
        expect(String(e)).not.toContain(input.appSecret),
      );
    },
  );
});
