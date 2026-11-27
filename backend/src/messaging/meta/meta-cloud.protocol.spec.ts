import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  MetaCloudClient,
  verifyMetaSignature,
  validateMetaConfiguration,
} from "./meta-cloud.protocol";
const credentials = {
  appId: "123456",
  appSecret: "synthetic-app-secret",
  accessToken: "synthetic-test-token",
  phoneNumberId: "1234567",
  wabaId: "12345678",
  graphVersion: "v24.0",
  verifyToken: "synthetic-verify",
};
describe("Meta protocol boundary", () => {
  it("verifies exact raw bytes and rejects missing/forged signatures", () => {
    const body = Buffer.from('{"message":"ok"}'),
      sig = "sha256=" + createHmac("sha256", credentials.appSecret).update(body).digest("hex");
    expect(() => verifyMetaSignature(body, sig, credentials.appSecret)).not.toThrow();
    expect(() =>
      verifyMetaSignature(Buffer.from('{ "message":"ok"}'), sig, credentials.appSecret),
    ).toThrow();
    expect(() => verifyMetaSignature(body, undefined, credentials.appSecret)).toThrow();
  });
  it("never permits an arbitrary host/path or a Graph version injection", async () => {
    expect(() =>
      validateMetaConfiguration({ ...credentials, graphVersion: "v24.0/other" }),
    ).toThrow();
    const transport = vi.fn();
    await expect(
      new MetaCloudClient(credentials, transport).request("https://other.invalid", "GET"),
    ).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it("uses bearer credentials and app proof without exposing tokens in the URL", async () => {
    const transport = vi.fn().mockResolvedValue(new Response('{"messages":[{"id":"synthetic"}]}'));
    await new MetaCloudClient(credentials, transport).sendText("5511999999999", "Olá");
    const [url, init] = transport.mock.calls[0];
    expect(url).not.toContain(credentials.accessToken);
    expect(url).not.toContain(credentials.appSecret);
    expect(init.headers.Authorization).toBe("Bearer " + credentials.accessToken);
    expect(JSON.parse(init.body)).toMatchObject({ to: "5511999999999", type: "text" });
  });
  it("does not retry an ambiguous send or reflect provider credentials in an error", async () => {
    const transport = vi.fn().mockRejectedValue(new Error(credentials.accessToken));
    await expect(
      new MetaCloudClient(credentials, transport).sendText("5511999999999", "Olá"),
    ).rejects.toMatchObject({ unknownOutcome: true, retryable: false });
    expect(transport).toHaveBeenCalledOnce();
  });
  it("does not leak provider response text on rejection", async () => {
    const transport = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 190, message: credentials.accessToken } }), {
        status: 401,
      }),
    );
    try {
      await new MetaCloudClient(credentials, transport).templates();
      throw new Error("expected rejection");
    } catch (e) {
      expect(String(e)).not.toContain(credentials.accessToken);
      expect(e).toMatchObject({ code: "AUTHENTICATION_FAILURE" });
    }
  });
  it.each(["null", "[]", "{}", '{"messages":[]}', '{"messages":[{}]}'])(
    "rejects an unconfirmed send result %s without retry",
    async (body) => {
      const transport = vi.fn().mockResolvedValue(new Response(body));
      await expect(
        new MetaCloudClient(credentials, transport).sendText("5511999999999", "Olá"),
      ).rejects.toMatchObject({ unknownOutcome: true, retryable: false });
      expect(transport).toHaveBeenCalledOnce();
    },
  );
  it("rejects credentials issued for another App before trusting the WABA", async () => {
    const transport = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            is_valid: true,
            app_id: "999999",
            scopes: ["whatsapp_business_messaging", "whatsapp_business_management"],
          },
        }),
      ),
    );
    await expect(new MetaCloudClient(credentials, transport).verifyAssets()).rejects.toThrow(
      "aplicativo",
    );
    expect(transport).toHaveBeenCalledOnce();
  });
  it("accepts only a number returned under the saved WABA", async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              is_valid: true,
              app_id: credentials.appId,
              scopes: ["whatsapp_business_messaging", "whatsapp_business_management"],
            },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: credentials.phoneNumberId,
                display_phone_number: "+55 11 99999-9999",
                verified_name: "Synthetic",
              },
            ],
          }),
        ),
      );
    await expect(new MetaCloudClient(credentials, transport).verifyAssets()).resolves.toMatchObject(
      { phone: "5511999999999" },
    );
  });
  it("bounds an upload acknowledgement while reading, without buffering response.text", async () => {
    const text = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(70000));
        controller.close();
      },
    });
    const transport = vi.fn().mockResolvedValue({ ok: true, body, text });
    await expect(
      new MetaCloudClient(credentials, transport).uploadMedia(
        Buffer.from("synthetic"),
        "image/jpeg",
        "test.jpg",
      ),
    ).rejects.toMatchObject({ code: "MEDIA_UPLOAD_FAILED" });
    expect(text).not.toHaveBeenCalled();
  });
});
