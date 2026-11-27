import { describe, expect, it, vi } from "vitest";
import {
  createSessionContextCoordinator,
  type OperationalContextSession,
} from "./session-context-coordinator";

const operational: OperationalContextSession = {
  accessToken: "tenant-access",
  refreshToken: "tenant-refresh",
  user: { id: "central-user", roleKey: "agent" },
  tenant: { id: "root-id", name: "Root", slug: "root" },
  membership: { id: "root-membership", role: "agent", roleId: "root-role" },
  permissions: ["contacts.read"],
};
const response = (status: number, data: unknown = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture() {
  let enabled = true;
  let identity: { id: string; role: string } | null = { id: "central-user", role: "super_admin" };
  const platformRequest = vi.fn().mockResolvedValue(structuredClone(operational));
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(200, { ok: true }));
  const logoutPlatform = vi.fn().mockResolvedValue(undefined);
  const coordinator = createSessionContextCoordinator({
    enabled: () => enabled,
    platformIdentity: () => identity,
    platformRequest,
    apiBaseUrl: () => "https://api.example.invalid/api",
    fetch,
    logoutPlatform,
  });
  return {
    coordinator,
    platformRequest,
    fetch,
    logoutPlatform,
    setEnabled(value: boolean) {
      enabled = value;
    },
    setIdentity(value: typeof identity) {
      identity = value;
    },
  };
}

describe("separate central and operational sessions", () => {
  it("does nothing while disabled and never derives credentials from tenant_admin", async () => {
    const f = fixture();
    f.setEnabled(false);
    await expect(f.coordinator.openOperationalContext()).rejects.toMatchObject({
      code: "PLATFORM_CONTEXT_REQUIRED",
    });
    f.setEnabled(true);
    f.setIdentity({ id: "tenant-admin", role: "admin" });
    await expect(f.coordinator.openOperationalContext()).rejects.toMatchObject({
      code: "PLATFORM_CONTEXT_REQUIRED",
    });
    expect(f.platformRequest).not.toHaveBeenCalled();
    expect(f.fetch).not.toHaveBeenCalled();
  });
  it("requires explicit opening before operational requests", async () => {
    const f = fixture();
    await expect(f.coordinator.operationalRequest("/customers")).rejects.toMatchObject({
      code: "OPERATIONAL_CONTEXT_REQUIRED",
    });
    expect(f.platformRequest).not.toHaveBeenCalled();
    await f.coordinator.openOperationalContext();
    expect(f.platformRequest).toHaveBeenCalledWith("/platform/operational-context", {
      method: "POST",
    });
    expect(f.coordinator.getOperationalCacheScope()).toEqual([
      "operational",
      "central-user",
      "root-id",
      "root-membership",
    ]);
  });
  it("sends only the derived credential to operational APIs", async () => {
    const f = fixture();
    await f.coordinator.openOperationalContext();
    await expect(
      f.coordinator.operationalRequest("/customers", {
        headers: { Authorization: "Bearer central-access" },
      }),
    ).resolves.toEqual({ ok: true });
    const [url, init] = f.fetch.mock.calls[0];
    expect(url).toBe("https://api.example.invalid/api/customers");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tenant-access");
    expect(init).toMatchObject({ redirect: "error", credentials: "omit" });
  });
  it.each([
    "https://outside.example/path",
    "//outside.example/path",
    "/../platform/tenants",
    "/platform/tenants",
    "/auth/platform/login",
    "/auth/refresh",
    "/\\outside.example/path",
  ])("refuses credential routing to %s", async (path) => {
    const f = fixture();
    await f.coordinator.openOperationalContext();
    await expect(f.coordinator.operationalRequest(path)).rejects.toMatchObject({
      code: "INVALID_OPERATIONAL_PATH",
    });
    expect(f.fetch).not.toHaveBeenCalled();
  });
  it("coalesces simultaneous explicit opens", async () => {
    const f = fixture();
    const pending = deferred<OperationalContextSession>();
    f.platformRequest.mockReturnValue(pending.promise);
    const first = f.coordinator.openOperationalContext();
    const second = f.coordinator.openOperationalContext();
    pending.resolve(structuredClone(operational));
    await Promise.all([first, second]);
    expect(f.platformRequest).toHaveBeenCalledOnce();
  });
  it("refreshes once for parallel expired requests and retries with the operational token", async () => {
    const f = fixture();
    await f.coordinator.openOperationalContext();
    const refresh = deferred<Response>();
    f.fetch.mockImplementation(async (url, init) => {
      if (String(url).endsWith("/auth/refresh")) return refresh.promise;
      return new Headers(init?.headers).get("Authorization") === "Bearer refreshed-tenant"
        ? response(200, { ok: true })
        : response(401);
    });
    const a = f.coordinator.operationalRequest("/customers");
    const b = f.coordinator.operationalRequest("/departments");
    await vi.waitFor(() =>
      expect(
        f.fetch.mock.calls.filter(([url]) => String(url).endsWith("/auth/refresh")),
      ).toHaveLength(1),
    );
    refresh.resolve(response(200, { accessToken: "refreshed-tenant" }));
    await expect(Promise.all([a, b])).resolves.toEqual([{ ok: true }, { ok: true }]);
    const refreshCall = f.fetch.mock.calls.find(([url]) => String(url).endsWith("/auth/refresh"));
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({ refreshToken: "tenant-refresh" });
    expect(new Headers(refreshCall?.[1]?.headers).has("Authorization")).toBe(false);
    expect(f.logoutPlatform).not.toHaveBeenCalled();
  });
  it("discards a context response arriving after logout", async () => {
    const f = fixture();
    const pending = deferred<OperationalContextSession>();
    f.platformRequest.mockReturnValue(pending.promise);
    const opening = f.coordinator.openOperationalContext();
    await f.coordinator.logout();
    pending.resolve(structuredClone(operational));
    await expect(opening).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
    expect(f.coordinator.getOperationalSession()).toBeNull();
    expect(f.logoutPlatform).toHaveBeenCalledOnce();
  });
  it("discards a late refresh after the coordinator is cleared", async () => {
    const f = fixture();
    await f.coordinator.openOperationalContext();
    const pending = deferred<Response>();
    f.fetch.mockReturnValue(pending.promise);
    const refreshing = f.coordinator.refreshOperationalContext();
    f.coordinator.clear();
    pending.resolve(response(200, { accessToken: "late" }));
    await expect(refreshing).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
    expect(f.coordinator.getOperationalSession()).toBeNull();
  });
  it("isolates expiry of the operational child from the central login", async () => {
    const f = fixture();
    await f.coordinator.openOperationalContext();
    f.fetch.mockResolvedValue(response(401));
    await expect(f.coordinator.operationalRequest("/customers")).rejects.toMatchObject({
      code: "OPERATIONAL_CONTEXT_EXPIRED",
    });
    expect(f.coordinator.getOperationalSession()).toBeNull();
    expect(f.logoutPlatform).not.toHaveBeenCalled();
  });
  it("clears cached operational state on identity change or feature disablement", async () => {
    const f = fixture();
    await f.coordinator.openOperationalContext();
    f.setIdentity({ id: "other-central-user", role: "super_admin" });
    expect(f.coordinator.getOperationalSession()).toBeNull();
    expect(f.coordinator.getOperationalCacheScope()).toBeNull();
    f.setIdentity({ id: "central-user", role: "super_admin" });
    await f.coordinator.openOperationalContext();
    f.setEnabled(false);
    expect(f.coordinator.getOperationalSession()).toBeNull();
  });
  it("rejects a returned session for a different identity", async () => {
    const f = fixture();
    f.platformRequest.mockResolvedValue({
      ...operational,
      user: { ...operational.user, id: "other-user" },
    });
    await expect(f.coordinator.openOperationalContext()).rejects.toMatchObject({
      code: "INVALID_OPERATIONAL_CONTEXT",
    });
    expect(f.coordinator.getOperationalSession()).toBeNull();
  });
});
