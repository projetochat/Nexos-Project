// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { startCrossTabSessionSync } from "./cross-tab-session-sync";
import { apiRequest, clearTrixusApiSession } from "./trixus-api";
import { useSession } from "./session";
import {
  moduleSessionQueryKey,
  onUnifiedSessionContextBoundary,
  unifiedSessionCacheScope,
  captureUnifiedSessionRequestGuard,
} from "./unified-session-runtime";
let stop: (() => void) | undefined;
const access = "trixus.api.accessToken",
  refresh = "trixus.api.refreshToken",
  tenant = "trixus.api.tenant";
function credentials(id: string) {
  localStorage.setItem(access, "access-" + id);
  localStorage.setItem(refresh, "refresh-" + id);
  localStorage.setItem(tenant, JSON.stringify({ id: "tenant-" + id, name: id }));
}
function event() {
  window.dispatchEvent(new StorageEvent("storage", { key: refresh, storageArea: localStorage }));
}
function profile(id: string) {
  return {
    user: { id, name: id, email: id + "@architecture.invalid", roleKey: "tenant_admin" },
    tenant: { id: "tenant-" + id, name: id },
    membership: { id: "membership-test", role: "ADMIN", roleId: "role-test", lastAccessAt: null },
    permissions: ["tickets.read"],
  };
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};
beforeEach(() => {
  clearTrixusApiSession();
  credentials("a");
  useSession.setState({
    user: {
      id: "a",
      nome: "A",
      email: "a@architecture.invalid",
      role: "admin",
      empresaId: "tenant-a",
    },
    impersonating: null,
    hydrated: true,
  });
});
afterEach(() => {
  stop?.();
  stop = undefined;
  clearTrixusApiSession();
  useSession.setState({ user: null });
  vi.unstubAllGlobals();
});
it("refuses borrowing B tokens before the storage event, clears A cache, then hydrates the authenticated B profile", async () => {
  const network = vi.fn().mockResolvedValue(json(profile("b")));
  vi.stubGlobal("fetch", network);
  const client = new QueryClient();
  client.setQueryData(["private-a"], { tenant: "a" });
  const unsubscribe = onUnifiedSessionContextBoundary(() => client.clear());
  stop = startCrossTabSessionSync();
  try {
    credentials("b");
    await expect(apiRequest("/customers")).rejects.toMatchObject({ name: "AbortError" });
    expect(network).not.toHaveBeenCalled();
    event();
    expect(useSession.getState().user).toBeNull();
    expect(client.getQueryData(["private-a"])).toBeUndefined();
    await settle();
    expect(useSession.getState().user).toMatchObject({ id: "b", empresaId: "tenant-b" });
    expect(network).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(access)).toBe("access-b");
  } finally {
    unsubscribe();
    client.clear();
  }
});
it("ignores B profile finishing after the other tab selects C", async () => {
  let finishB!: (value: unknown) => void;
  const body = new Promise((r) => {
    finishB = r;
  });
  const network = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: () => body })
    .mockResolvedValueOnce(json(profile("c")));
  vi.stubGlobal("fetch", network);
  stop = startCrossTabSessionSync();
  credentials("b");
  event();
  await Promise.resolve();
  credentials("c");
  event();
  await settle();
  expect(useSession.getState().user?.id).toBe("c");
  finishB(profile("b"));
  await settle();
  expect(useSession.getState().user?.id).toBe("c");
  expect(localStorage.getItem(access)).toBe("access-c");
});
it("does not treat access-token renewal as an identity change or hydrate for repeated storage events", async () => {
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  stop = startCrossTabSessionSync();
  localStorage.setItem(access, "renewed-access-a");
  event();
  event();
  await settle();
  expect(network).not.toHaveBeenCalled();
  expect(useSession.getState().user?.id).toBe("a");
});
it("clears presentation on an external logout and does not clear a newer account for an old logout notification", async () => {
  const network = vi.fn().mockResolvedValue(json(profile("b")));
  vi.stubGlobal("fetch", network);
  stop = startCrossTabSessionSync();
  localStorage.removeItem(access);
  localStorage.removeItem(refresh);
  localStorage.removeItem(tenant);
  event();
  expect(useSession.getState().user).toBeNull();
  expect(useSession.getState().hydrated).toBe(true);
  expect(network).not.toHaveBeenCalled();
  credentials("b");
  event();
  await settle();
  window.dispatchEvent(
    new StorageEvent("storage", { key: "trixus.session.logoutAt", newValue: "old-a" }),
  );
  expect(useSession.getState().user?.id).toBe("b");
  expect(localStorage.getItem(access)).toBe("access-b");
});
it("cleans a truly invalid current external session while preserving the selected Portal binding on success", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ message: "revoked" }, 401)));
  stop = startCrossTabSessionSync();
  credentials("b");
  event();
  await settle();
  expect(useSession.getState().user).toBeNull();
  expect(localStorage.getItem(access)).toBeNull();
});
it("distinguishes module, Portal binding and generation and rejects an old binding response", () => {
  const original = useSession.getState().user!;
  useSession.setState({ user: { ...original, portalAccessId: "portal-a" } });
  const keyA = moduleSessionQueryKey("tickets", "list"),
    guard = captureUnifiedSessionRequestGuard();
  useSession.setState({ user: { ...original, portalAccessId: "portal-b" } });
  expect(moduleSessionQueryKey("tickets", "list")).not.toEqual(keyA);
  expect(moduleSessionQueryKey("chat", "list")).not.toEqual(
    moduleSessionQueryKey("tickets", "list"),
  );
  expect(() => guard()).toThrow();
  const scope = unifiedSessionCacheScope();
  clearTrixusApiSession();
  expect(unifiedSessionCacheScope()).not.toEqual(scope);
  expect(() => moduleSessionQueryKey("../other")).toThrow();
});
it("cannot erase B through logout before A receives the storage event", async () => {
  const { logoutFromTrixusApi, stopHandoffImpersonation, stopStoredPlatformImpersonation } =
    await import("./trixus-api");
  vi.stubGlobal("fetch", vi.fn());
  stop = startCrossTabSessionSync();
  credentials("b");
  for (const action of [
    logoutFromTrixusApi,
    stopHandoffImpersonation,
    stopStoredPlatformImpersonation,
  ]) {
    await expect(action()).rejects.toMatchObject({ name: "AbortError" });
    expect(localStorage.getItem(access)).toBe("access-b");
    expect(localStorage.getItem(refresh)).toBe("refresh-b");
  }
  expect(fetch).not.toHaveBeenCalled();
});
it("never presents a persisted A as authenticated at boot while tokens B are being hydrated", async () => {
  const { hydrateSession } = await import("./session");
  // Use the actual configured persistence key/version, not a shadow fixture.
  const opts = useSession.persist.getOptions();
  if (!opts.name) throw new Error("Missing actual session persistence key");
  localStorage.setItem(
    opts.name,
    JSON.stringify({
      state: {
        user: {
          id: "a",
          nome: "Old A",
          email: "a@architecture.invalid",
          role: "admin",
          empresaId: "tenant-a",
        },
        hydrated: true,
        loginPath: "/login",
      },
      version: opts.version,
    }),
  );
  credentials("b");
  await useSession.persist.rehydrate();
  expect(useSession.getState().hydrated).toBe(false);
  expect(useSession.getState().user).toBeNull();
  let finish!: (value: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((r) => {
          finish = r;
        }),
    ),
  );
  const hydration = hydrateSession();
  await Promise.resolve();
  expect(useSession.getState().user).toBeNull();
  finish(json(profile("b")));
  await hydration;
  expect(useSession.getState().user?.id).toBe("b");
  expect(useSession.getState().hydrated).toBe(true);
});
it("does not start an old-tab authentication command before the external boundary is synchronized", async () => {
  const { loginWithTrixusApi } = await import("./trixus-api");
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  stop = startCrossTabSessionSync();
  credentials("b");
  await expect(loginWithTrixusApi("a@architecture.invalid", "synthetic")).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(network).not.toHaveBeenCalled();
  expect(localStorage.getItem(access)).toBe("access-b");
});
