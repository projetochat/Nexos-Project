import { describe, expect, it, vi } from "vitest";
import { parseSse, probeGetrakRealtime, requestGetrakToken } from "./getrak-realtime.client";

const credentials = {
  centralToken: "opaque-key",
  username: "test-user",
  central: "test-central",
  password: "private",
};
const tokenResponse = () =>
  new Response(
    JSON.stringify({ access_token: "mock-value", token_type: "bearer", expires_in: 899 }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

describe("Getrak OAuth and SSE protocol", () => {
  it("sends password grant only to the fixed token endpoint and validates expiry", async () => {
    const fetcher = vi.fn(async () => tokenResponse());
    await expect(requestGetrakToken(credentials, fetcher as never)).resolves.toEqual({
      accessToken: "mock-value",
      expiresIn: 899,
    });
    const [url, request] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.getrak.com/newkoauth/oauth/token");
    expect(new Headers(request?.headers).get("authorization")).toBe("Basic opaque-key");
    expect(String(request?.body)).toContain("username=test-user%40test-central");
    expect(String(request?.body)).toContain("password=private");
    const invalid = vi.fn(
      async () =>
        new Response(JSON.stringify({ access_token: "x", expires_in: 0 }), { status: 200 }),
    );
    await expect(requestGetrakToken(credentials, invalid as never)).rejects.toMatchObject({
      response: { code: "GETRAK_TOKEN_RESPONSE_INVALID" },
    });
  });

  it("tests explicit filters, accepts event-stream, reads a first chunk and closes the probe", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(":ping\n\n"));
      },
    });
    const fetcher = vi.fn(async (url: string) =>
      url.includes("oauth/token")
        ? tokenResponse()
        : new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }),
    );
    await expect(
      probeGetrakRealtime(
        credentials,
        { clientId: "client-1", vehicleId: "vehicle-1" },
        fetcher as never,
      ),
    ).resolves.toMatchObject({ authenticated: true, subscriptionAccepted: true, protocol: "sse" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [, request] = fetcher.mock.calls[1];
    const body = JSON.parse(String(request?.body));
    expect(body.filters.client_id.values).toEqual(["client-1"]);
    expect(body.filters.vehicle_id.values).toEqual(["vehicle-1"]);
    expect(new Headers(request?.headers).get("accept")).toBe("text/event-stream");
  });

  it("keeps only a safe nested transport code for diagnostics", async () => {
    const socketError = Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
    const fetcher = vi.fn(async () => {
      throw new Error("fetch failed", { cause: socketError });
    });
    await expect(requestGetrakToken(credentials, fetcher as never)).rejects.toMatchObject({
      response: { code: "GETRAK_TRANSPORT_FAILED", causeCode: "ECONNRESET" },
    });
  });

  it("parses fragmented SSE data, comments, multiline values and event metadata", async () => {
    const parts = [
      ':ping\n\nevent: telemetry\nid: event-1\ndata: {"action":\ndata: "occurrence:new"}\n\n',
    ];
    const bytes = new TextEncoder().encode(parts[0]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 15));
        controller.enqueue(bytes.slice(15, 39));
        controller.enqueue(bytes.slice(39));
        controller.close();
      },
    });
    const messages = [];
    const heartbeat = vi.fn();
    for await (const message of parseSse(stream, undefined, heartbeat)) messages.push(message);
    expect(messages).toEqual([
      { event: "telemetry", data: '{"action":\n"occurrence:new"}', id: "event-1" },
    ]);
    expect(heartbeat).toHaveBeenCalledOnce();
  });
});
