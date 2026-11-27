// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  apiRequest,
  clearTrixusApiSession,
  hydrateWithTrixusApi,
  logoutFromTrixusApi,
  getTrixusAccessToken,
  ensureTrixusAccessToken,
  refreshTrixusAccessToken,
  messageApi,
} from "./trixus-api";
import { useSession } from "./session";
import {
  capturePresentedSessionUpdater,
  refreshPresentedSessionAuthorization,
  clearUnifiedSessionRuntime,
  getPresentedSessionUser,
  onUnifiedSessionContextBoundary,
  openUnifiedOperationalContext,
  showUnifiedCentralContext,
  unifiedSessionCacheScope,
  usePresentedSession,
  requestUnifiedOperationalContext,
  refreshUnifiedOperationalAccessToken,
} from "./unified-session-runtime";

const operational = {
  accessToken: "operational-access",
  refreshToken: "operational-refresh",
  user: {
    id: "central-user",
    name: "Operador Root",
    email: "central@example.invalid",
    roleKey: "agent",
    roleId: "root-role",
    platformRole: "ADMIN",
  },
  tenant: { id: "root-id", name: "Root", slug: "root" },
  membership: { id: "root-membership", role: "agent", roleId: "root-role" },
  permissions: ["contacts.read"],
};
const centralUser = {
  id: "central-user",
  nome: "Central",
  email: "central@example.invalid",
  role: "super_admin" as const,
  roleKey: "platform_admin",
  empresaId: "platform",
  permissions: [],
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
let network: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  vi.stubEnv("VITE_TRIXUS_UNIFIED_ADMIN_ENABLED", "true");
  clearUnifiedSessionRuntime();
  useSession.setState({ user: centralUser, hydrated: true, impersonating: null });
  localStorage.setItem("trixus.api.accessToken", "central-access");
  localStorage.setItem("trixus.api.refreshToken", "central-refresh");
  network = vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).endsWith("/platform/operational-context"))
      return json(structuredClone(operational));
    if (String(url).endsWith("/auth/me"))
      return json({
        user: {
          id: "central-user",
          roleKey: "platform_admin",
          name: "Central",
          email: "central@example.invalid",
        },
        tenant: { id: "platform", name: "Platform" },
        membership: {
          id: "membership-test",
          role: "ADMIN",
          roleId: "role-test",
          lastAccessAt: null,
        },
        permissions: [],
      });
    return json({ authorization: new Headers(init?.headers).get("Authorization") });
  });
  vi.stubGlobal("fetch", network);
});
afterEach(() => {
  clearTrixusApiSession();
  useSession.setState({ user: null });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("unified runtime API integration", () => {
  it("keeps in-flight responses valid during a presentation-only profile update", async () => {
    await openUnifiedOperationalContext();
    let finish!: (value: unknown) => void;
    const body = new Promise((resolve) => {
      finish = resolve;
    });
    network.mockResolvedValueOnce({ ok: true, status: 200, json: () => body } as Response);
    const request = requestUnifiedOperationalContext("/customers");
    await Promise.resolve();
    await Promise.resolve();
    capturePresentedSessionUpdater()((state) => ({
      user: state.user ? { ...state.user, nome: "Updated presentation" } : null,
    }));
    finish({ currentTenant: true });
    await expect(request).resolves.toEqual({ currentTenant: true });
    expect(getPresentedSessionUser()?.nome).toBe("Updated presentation");
  });
  it("rejects a late operational body after returning to the central view", async () => {
    await openUnifiedOperationalContext();
    let finish!: (value: unknown) => void;
    const body = new Promise((resolve) => {
      finish = resolve;
    });
    network.mockResolvedValueOnce({ ok: true, status: 200, json: () => body } as Response);
    const request = requestUnifiedOperationalContext("/customers");
    await Promise.resolve();
    await Promise.resolve();
    showUnifiedCentralContext();
    finish({ oldTenant: true });
    await expect(request).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
    expect(getPresentedSessionUser()).toEqual(centralUser);
  });
  it("does not deliver a late network failure into a newly opened context", async () => {
    await openUnifiedOperationalContext();
    let fail!: (error: Error) => void;
    network.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    const request = requestUnifiedOperationalContext("/customers");
    clearUnifiedSessionRuntime();
    await openUnifiedOperationalContext();
    fail(new Error("late transport failure"));
    await expect(request).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
    expect(getPresentedSessionUser()?.empresaId).toBe(operational.tenant.id);
  });
  it("does not clear a new operational context when an old refresh fails", async () => {
    await openUnifiedOperationalContext();
    let finish!: (response: Response) => void;
    network.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const refresh = refreshUnifiedOperationalAccessToken();
    showUnifiedCentralContext();
    await openUnifiedOperationalContext();
    finish(json({}, 503));
    await expect(refresh).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
    expect(getPresentedSessionUser()?.empresaId).toBe(operational.tenant.id);
  });
  it("dispatches Platform and operational requests to distinct credentials without rewriting persistence", async () => {
    await openUnifiedOperationalContext();
    expect(await apiRequest("/platform/tenants")).toEqual({
      authorization: "Bearer central-access",
    });
    expect(await apiRequest("/customers")).toEqual({ authorization: "Bearer operational-access" });
    expect(useSession.getState().user).toEqual(centralUser);
    expect(getPresentedSessionUser()).toMatchObject({
      id: centralUser.id,
      role: "operator",
      roleKey: "agent",
      empresaId: "root-id",
      permissions: ["contacts.read"],
    });
    expect(localStorage.getItem("trixus.api.accessToken")).toBe("central-access");
    expect(localStorage.getItem("trixus.api.refreshToken")).toBe("central-refresh");
  });
  it("keeps bootstrap hydration bound to the central session while operational view is selected", async () => {
    await openUnifiedOperationalContext();
    expect(await hydrateWithTrixusApi()).toMatchObject({
      id: "central-user",
      role: "super_admin",
      empresaId: "platform",
    });
    const request = network.mock.calls.find(([url]) => String(url).endsWith("/auth/me"));
    expect(new Headers(request?.[1]?.headers).get("Authorization")).toBe("Bearer central-access");
  });
  it("retains legacy dispatch when opt-in is disabled and never calls derivation", async () => {
    vi.stubEnv("VITE_TRIXUS_UNIFIED_ADMIN_ENABLED", "false");
    expect(await apiRequest("/customers")).toEqual({ authorization: "Bearer central-access" });
    await expect(openUnifiedOperationalContext()).rejects.toMatchObject({
      code: "PLATFORM_CONTEXT_REQUIRED",
    });
    expect(
      network.mock.calls.some(([url]) => String(url).endsWith("/platform/operational-context")),
    ).toBe(false);
  });
  it("clears actual query data on each registered context boundary and provides distinct cache scopes", async () => {
    const queryClient = new QueryClient();
    const scopes: unknown[] = [];
    const unregister = onUnifiedSessionContextBoundary(() => {
      scopes.push(unifiedSessionCacheScope());
      queryClient.clear();
    });
    try {
      queryClient.setQueryData(["customers"], ["central-only"]);
      await openUnifiedOperationalContext();
      expect(queryClient.getQueryData(["customers"])).toBeUndefined();
      expect(unifiedSessionCacheScope()).toEqual([
        "operational",
        "central-user",
        "root-id",
        "root-membership",
        expect.any(Number),
      ]);
      queryClient.setQueryData(["customers"], ["root-only"]);
      showUnifiedCentralContext();
      expect(queryClient.getQueryData(["customers"])).toBeUndefined();
      expect(unifiedSessionCacheScope()).toEqual([
        "central",
        "central-user",
        "platform",
        "",
        expect.any(Number),
      ]);
      expect(scopes).toHaveLength(2);
      expect(getPresentedSessionUser()).toEqual(centralUser);
    } finally {
      unregister();
      queryClient.clear();
    }
  });
  it("logs out with the central credential and clears both contexts", async () => {
    await openUnifiedOperationalContext();
    await logoutFromTrixusApi();
    const logout = network.mock.calls.find(([url]) => String(url).endsWith("/auth/logout"));
    expect(new Headers(logout?.[1]?.headers).get("Authorization")).toBe("Bearer central-access");
    expect(localStorage.getItem("trixus.api.accessToken")).toBeNull();
    expect(localStorage.getItem("trixus.api.refreshToken")).toBeNull();
    expect(getPresentedSessionUser()).toEqual(centralUser);
    expect(unifiedSessionCacheScope()).toEqual([
      "central",
      "central-user",
      "platform",
      "",
      expect.any(Number),
    ]);
  });
  it("uses derived tokens for realtime access and refresh without replacing central credentials", async () => {
    await openUnifiedOperationalContext();
    expect(getTrixusAccessToken()).toBe("operational-access");
    expect(await ensureTrixusAccessToken()).toBe("operational-access");
    network.mockImplementation(async (url) =>
      String(url).endsWith("/auth/refresh")
        ? json({ accessToken: "operational-renewed" })
        : json({}),
    );
    expect(await refreshTrixusAccessToken()).toBe("operational-renewed");
    expect(getTrixusAccessToken()).toBe("operational-renewed");
    expect(localStorage.getItem("trixus.api.accessToken")).toBe("central-access");
    showUnifiedCentralContext();
    expect(getTrixusAccessToken()).toBe("central-access");
  });
  it("routes binary downloads through the derived credential", async () => {
    await openUnifiedOperationalContext();
    const blob = await messageApi.downloadMedia("conversation-a", "message-a");
    expect(JSON.parse(await blob.text())).toEqual({ authorization: "Bearer operational-access" });
    const download = network.mock.calls.find(([url]) => String(url).includes("/media/download"));
    expect(new Headers(download?.[1]?.headers).get("Authorization")).toBe(
      "Bearer operational-access",
    );
  });
  it("routes uploads with their original body and only the operational credential", async () => {
    await openUnifiedOperationalContext();
    const file = new Blob(["isolated upload fixture"], { type: "application/octet-stream" });
    await messageApi.sendMedia("conversation-a", file, {
      fileName: "fixture.bin",
      mimeType: "application/octet-stream",
      mediaType: "document",
      clientMessageId: "isolated-client-message",
    });
    const upload = network.mock.calls.find(([url]) => String(url).endsWith("/messages/media"));
    expect(upload?.[1]?.body).toBe(file);
    expect(new Headers(upload?.[1]?.headers).get("Authorization")).toBe(
      "Bearer operational-access",
    );
    expect(new Headers(upload?.[1]?.headers).get("Content-Type")).toBe("application/octet-stream");
    expect(localStorage.getItem("trixus.api.accessToken")).toBe("central-access");
  });
  it("keeps presentation updates local and refuses to overwrite authority through its view adapter", async () => {
    await openUnifiedOperationalContext();
    usePresentedSession.setState((state) => ({
      user: state.user
        ? {
            ...state.user,
            nome: "Root Atualizado",
            role: "super_admin",
            permissions: ["platform.tenants.terminate"],
          }
        : null,
    }));
    expect(getPresentedSessionUser()).toMatchObject({
      nome: "Root Atualizado",
      role: "operator",
      permissions: ["contacts.read"],
    });
    expect(useSession.getState().user).toEqual(centralUser);
  });
  it("ignores a late operational response after switching back to central", async () => {
    await openUnifiedOperationalContext();
    const update = capturePresentedSessionUpdater();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    }).then(() => {
      update((state) => ({
        user: state.user ? { ...state.user, nome: "Late tenant name" } : null,
      }));
    });
    showUnifiedCentralContext();
    finish();
    await pending;
    expect(useSession.getState().user).toEqual(centralUser);
    expect(getPresentedSessionUser()).toEqual(centralUser);
  });
  it("ignores a late response after another identity signs in", async () => {
    await openUnifiedOperationalContext();
    const update = capturePresentedSessionUpdater();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    }).then(() => {
      update((state) => ({
        user: state.user ? { ...state.user, nome: "Previous identity" } : null,
      }));
    });
    clearUnifiedSessionRuntime();
    const next = { ...centralUser, id: "next-user", nome: "Next identity" };
    useSession.setState({ user: next });
    finish();
    await pending;
    expect(useSession.getState().user).toEqual(next);
  });
  it("applies a captured presentation update while its operational context is unchanged", async () => {
    await openUnifiedOperationalContext();
    const update = capturePresentedSessionUpdater();
    await Promise.resolve();
    update((state) => ({ user: state.user ? { ...state.user, nome: "Current tenant" } : null }));
    expect(getPresentedSessionUser()?.nome).toBe("Current tenant");
    expect(useSession.getState().user).toEqual(centralUser);
  });
  it("removes credentials on logout even if a cache subscriber fails", async () => {
    await openUnifiedOperationalContext();
    const unregister = onUnifiedSessionContextBoundary(() => {
      throw new Error("cache failure");
    });
    try {
      await logoutFromTrixusApi();
      expect(localStorage.getItem("trixus.api.accessToken")).toBeNull();
      expect(localStorage.getItem("trixus.api.refreshToken")).toBeNull();
    } finally {
      unregister();
    }
  });
  it("does not reuse the derived session after a different central identity is selected", async () => {
    await openUnifiedOperationalContext();
    useSession.setState({ user: { ...centralUser, id: "other-user" } });
    expect(getPresentedSessionUser()).toBeNull();
    await expect(apiRequest("/customers")).rejects.toMatchObject({
      code: "OPERATIONAL_CONTEXT_REQUIRED",
    });
    expect(getPresentedSessionUser()).toEqual({ ...centralUser, id: "other-user" });
  });
});

describe("authenticated authorization refresh", () => {
  it("updates grants and revocations from the central profile without changing the identity", async () => {
    for (const permissions of [["tickets.read"], []]) {
      network.mockResolvedValueOnce(
        json({ user: { id: centralUser.id }, tenant: { id: "platform" }, permissions }),
      );
      await refreshPresentedSessionAuthorization({ userId: centralUser.id, tenantId: "platform" });
      expect(useSession.getState().user).toEqual({ ...centralUser, permissions });
    }
  });
  it("refreshes operational grants without changing the central session or allowing a different membership", async () => {
    await openUnifiedOperationalContext();
    network.mockResolvedValueOnce(
      json({
        user: { id: centralUser.id },
        tenant: { id: "root-id" },
        membership: { id: "root-membership" },
        permissions: ["tickets.read"],
      }),
    );
    await refreshPresentedSessionAuthorization({ userId: centralUser.id, tenantId: "root-id" });
    expect(getPresentedSessionUser()?.permissions).toEqual(["tickets.read"]);
    expect(useSession.getState().user).toEqual(centralUser);
    network.mockResolvedValueOnce(
      json({
        user: { id: centralUser.id },
        tenant: { id: "root-id" },
        membership: { id: "different-membership" },
        permissions: ["platform.tenants.terminate"],
      }),
    );
    await expect(
      refreshPresentedSessionAuthorization({ userId: centralUser.id, tenantId: "root-id" }),
    ).rejects.toThrow("AUTHORIZATION_CONTEXT_MISMATCH");
    expect(getPresentedSessionUser()?.permissions).toEqual(["tickets.read"]);
  });
  it("refuses a different portal binding and a malformed permission list", async () => {
    for (const response of [
      { portalAccess: { id: "unselected-binding" }, permissions: ["tickets.read"] },
      { permissions: [true] },
    ]) {
      network.mockResolvedValueOnce(
        json({ user: { id: centralUser.id }, tenant: { id: "platform" }, ...response }),
      );
      await expect(
        refreshPresentedSessionAuthorization({ userId: centralUser.id, tenantId: "platform" }),
      ).rejects.toThrow("AUTHORIZATION_CONTEXT_MISMATCH");
      expect(useSession.getState().user).toEqual(centralUser);
    }
  });
  it("discards an authorization response after the central identity changes", async () => {
    let finish!: (response: Response) => void;
    network.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = refreshPresentedSessionAuthorization({
      userId: centralUser.id,
      tenantId: "platform",
    });
    await Promise.resolve();
    const next = { ...centralUser, id: "next-user" };
    useSession.setState({ user: next });
    finish(
      json({
        user: { id: centralUser.id },
        tenant: { id: "platform" },
        permissions: ["tickets.read"],
      }),
    );
    await expect(pending).rejects.toBeDefined();
    expect(useSession.getState().user).toEqual(next);
  });
  it("discards an operational authorization response after returning to the central view", async () => {
    await openUnifiedOperationalContext();
    let finish!: (response: Response) => void;
    network.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = refreshPresentedSessionAuthorization({
      userId: centralUser.id,
      tenantId: "root-id",
    });
    await Promise.resolve();
    showUnifiedCentralContext();
    finish(
      json({
        user: { id: centralUser.id },
        tenant: { id: "root-id" },
        membership: { id: "root-membership" },
        permissions: ["tickets.read"],
      }),
    );
    await expect(pending).rejects.toBeDefined();
    expect(useSession.getState().user).toEqual(centralUser);
  });
});

it("does not apply the old portal binding grants to another binding of the same identity", async () => {
  useSession.setState({ user: { ...centralUser, portalAccessId: "portal-a" } });
  let finish!: (response: Response) => void;
  network.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = refreshPresentedSessionAuthorization({
    userId: centralUser.id,
    tenantId: "platform",
  });
  await Promise.resolve();
  const next = { ...centralUser, portalAccessId: "portal-b" };
  useSession.setState({ user: next });
  finish(
    json({
      user: { id: centralUser.id },
      tenant: { id: "platform" },
      portalAccess: { id: "portal-a" },
      permissions: ["tickets.read"],
    }),
  );
  await expect(pending).rejects.toBeDefined();
  expect(useSession.getState().user).toEqual(next);
});

it("clears the operational view if profile and refresh both reject its session", async () => {
  await openUnifiedOperationalContext();
  network
    .mockResolvedValueOnce(json({ message: "revoked" }, 401))
    .mockResolvedValueOnce(json({ message: "revoked" }, 401));
  await expect(
    refreshPresentedSessionAuthorization({ userId: centralUser.id, tenantId: "root-id" }),
  ).rejects.toBeDefined();
  expect(getPresentedSessionUser()).toEqual(centralUser);
  expect(useSession.getState().user).toEqual(centralUser);
  expect(localStorage.getItem("trixus.api.accessToken")).toBe("central-access");
});
