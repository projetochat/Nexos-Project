import { beforeEach, describe, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/trixus-api", () => ({ apiRequest: request }));
import { subscriptionsApi } from "./api";
beforeEach(() => request.mockReset());
describe("commercial API filters", () => {
  it("encodes filters as query values without changing pagination or injecting owner", async () => {
    await subscriptionsApi.list("products", 3, { q: "  Chat & planos?  ", status: "SUSPENDED" });
    const url = new URL(request.mock.calls[0][0], "http://localhost");
    expect(url.pathname).toBe("/subscriptions/products");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: "3",
      pageSize: "25",
      q: "Chat & planos?",
      status: "SUSPENDED",
    });
  });
  it("omits empty filters for legacy list consumers", async () => {
    await subscriptionsApi.list("plans");
    expect(request).toHaveBeenCalledWith("/subscriptions/plans?page=1&pageSize=25");
  });
});
