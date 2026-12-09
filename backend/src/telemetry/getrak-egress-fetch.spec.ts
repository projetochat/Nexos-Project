import { describe, expect, it } from "vitest";
import { getrakEgressFetch } from "./getrak-egress-fetch";

describe("Getrak egress guard", () => {
  it("rejects other hosts before opening a relay connection", async () => {
    await expect(
      getrakEgressFetch("https://example.com/newkoauth/oauth/token", {
        method: "POST",
        redirect: "error",
        body: "grant_type=password",
      }),
    ).rejects.toThrow("GETRAK_EGRESS_REQUEST_REJECTED");
  });

  it("rejects paths outside the documented Getrak endpoints", async () => {
    await expect(
      getrakEgressFetch("https://api.getrak.com/admin", {
        method: "POST",
        redirect: "error",
        body: "{}",
      }),
    ).rejects.toThrow("GETRAK_EGRESS_REQUEST_REJECTED");
  });

  it("rejects methods other than POST", async () => {
    await expect(
      getrakEgressFetch("https://api.getrak.com/v1.0/realtime/subscribe", {
        method: "GET",
        redirect: "error",
      }),
    ).rejects.toThrow("GETRAK_EGRESS_REQUEST_REJECTED");
  });

  it("accepts the URL-encoded login body used by Getrak before consulting the relay", async () => {
    const originalUrl = process.env.GETRAK_EGRESS_RELAY_URL;
    const originalToken = process.env.GETRAK_EGRESS_RELAY_TOKEN;
    delete process.env.GETRAK_EGRESS_RELAY_URL;
    delete process.env.GETRAK_EGRESS_RELAY_TOKEN;
    try {
      await expect(
        getrakEgressFetch("https://api.getrak.com/newkoauth/oauth/token", {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "password",
            username: "user@example.invalid",
            password: "test-only",
          }),
        }),
      ).rejects.toThrow("GETRAK_EGRESS_RELAY_UNAVAILABLE");
    } finally {
      if (originalUrl === undefined) delete process.env.GETRAK_EGRESS_RELAY_URL;
      else process.env.GETRAK_EGRESS_RELAY_URL = originalUrl;
      if (originalToken === undefined) delete process.env.GETRAK_EGRESS_RELAY_TOKEN;
      else process.env.GETRAK_EGRESS_RELAY_TOKEN = originalToken;
    }
  });
});
