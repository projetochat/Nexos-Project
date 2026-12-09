import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { listSsxRuleViolations, requestSsxToken } from "./ssx-client";

const rejected = (status: number) => async () => new Response(null, { status });

describe("SSX upstream authorization failures", () => {
  const credentials = {
    username: "operator@example.test",
    password: "mock-value",
    hashAuth: "test-hash",
  };

  it("normalizes an email separator copied as %40 from the Postman URL", async () => {
    let requestedUrl = "";
    await requestSsxToken(
      { ...credentials, username: "operator%40example.test" },
      async (input) => {
        requestedUrl = String(input);
        return Response.json({ AccessToken: "test-token", ExpiresIn: 60 });
      },
    );

    const url = new URL(requestedUrl);
    expect(url.searchParams.get("Username")).toBe("operator@example.test");
    expect(url.search).toContain("Username=operator%40example.test");
    expect(url.search).not.toContain("%2540");
  });

  it("accepts a numeric expiration returned as a string", async () => {
    const result = await requestSsxToken(credentials, async () =>
      Response.json({ AccessToken: "test-token", ExpiresIn: "3600" }),
    );
    expect(result).toEqual({ accessToken: "test-token", expiresIn: 3600 });
  });

  it("converts SSX absolute .NET expiration ticks without losing int64 precision", async () => {
    const expiresAtTicks = BigInt(Date.now() + 120_000) * 10_000n + 621_355_968_000_000_000n;
    const result = await requestSsxToken(
      credentials,
      async () =>
        new Response(`{"AccessToken":"test-token","ExpiresIn":${expiresAtTicks}}`, {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    expect(result.accessToken).toBe("test-token");
    expect(result.expiresIn).toBeGreaterThanOrEqual(118);
    expect(result.expiresIn).toBeLessThanOrEqual(120);
  });

  it.each([undefined, "unknown", "0", -1])(
    "uses a short-lived token fallback for an unusable expiration (%s)",
    async (expiresIn) => {
      const result = await requestSsxToken(credentials, async () =>
        Response.json({
          AccessToken: "test-token",
          ...(expiresIn === undefined ? {} : { ExpiresIn: expiresIn }),
        }),
      );
      expect(result).toEqual({ accessToken: "test-token", expiresIn: 60 });
    },
  );

  it("treats a successful HTTP response without a token as rejected SSX login", async () => {
    try {
      await requestSsxToken(credentials, async () =>
        Response.json({ Message: "redacted upstream message" }),
      );
      throw new Error("Expected SSX login rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: "SSX_LOGIN_REJECTED",
        message: expect.stringContaining("token de acesso"),
      });
      expect(JSON.stringify((error as BadRequestException).getResponse())).not.toContain(
        "redacted upstream message",
      );
    }
  });

  it.each([401, 403])("keeps Login HTTP %s separate from Trixus authentication", async (status) => {
    try {
      await requestSsxToken(credentials, rejected(status));
      throw new Error("Expected SSX login rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect(error).not.toBeInstanceOf(UnauthorizedException);
      expect((error as BadRequestException).getStatus()).toBe(400);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: "SSX_LOGIN_REJECTED",
        message: expect.stringContaining("HashAuth"),
      });
    }
  });

  it.each([
    [401, "SSX_RULES_TOKEN_REJECTED", "HTTP 401"],
    [403, "SSX_RULES_PERMISSION_DENIED", "HTTP 403"],
  ] as const)(
    "keeps occurrence-query HTTP %s distinct from Trixus authentication",
    async (status, code, message) => {
      try {
        await listSsxRuleViolations("test-token", new Date().toISOString(), rejected(status));
        throw new Error("Expected SSX query rejection");
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestException);
        expect(error).not.toBeInstanceOf(UnauthorizedException);
        expect((error as BadRequestException).getStatus()).toBe(400);
        expect((error as BadRequestException).getResponse()).toMatchObject({
          code,
          message: expect.stringContaining(message),
        });
      }
    },
  );

  it("sends the SSX access token with the documented Bearer scheme", async () => {
    let authorization: string | null = null;
    await listSsxRuleViolations(
      "opaque%2Faccess-token",
      new Date().toISOString(),
      async (_input, init) => {
        authorization = new Headers(init?.headers).get("authorization");
        return Response.json([]);
      },
    );
    expect(authorization).toBe("Bearer opaque%2Faccess-token");
  });
});
