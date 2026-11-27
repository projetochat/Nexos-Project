// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  loginWithTrixusApi,
  loginCustomerPortalWithTrixusApi,
  completeRequiredPasswordChangeWithTrixusApi,
  selectTenantWithTrixusApi,
  selectCustomerPortalWithTrixusApi,
  acceptTenantInvitationWithTrixusApi,
  exchangeImpersonationHandoff,
  clearTrixusApiSession,
  logoutFromTrixusApi,
} from "./trixus-api";
import { useSession, signOut } from "./session";
const access = "trixus.api.accessToken",
  refresh = "trixus.api.refreshToken";
function deferred<T>() {
  let resolve!: (x: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function data(id: string, portal = false) {
  return {
    accessToken: "access-" + id,
    refreshToken: "refresh-" + id,
    user: {
      id,
      name: id,
      email: id + "@architecture.invalid",
      roleKey: portal ? "customer_portal" : "tenant_admin",
    },
    tenant: { id: "tenant-" + id, name: id, slug: id },
    membership: { id: "membership-test", role: "ADMIN", roleId: "role-test", lastAccessAt: null },
    permissions: ["tickets.read"],
    ...(portal ? { portalAccess: { id: "binding-" + id, accessProfile: "FULL_ACCESS" } } : {}),
  };
}
function response(value: unknown, status = 201) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}
afterEach(() => {
  clearTrixusApiSession();
  useSession.setState({ user: null, impersonating: null });
  localStorage.removeItem("trixus.session.logoutAt");
  vi.unstubAllGlobals();
});
const attempts = [
  ["login", () => loginWithTrixusApi("a@architecture.invalid", "synthetic"), false],
  ["portal", () => loginCustomerPortalWithTrixusApi("a@architecture.invalid", "synthetic"), true],
  [
    "password",
    () =>
      completeRequiredPasswordChangeWithTrixusApi({
        setupToken: "setup",
        newPassword: "synthetic",
        confirmPassword: "synthetic",
      }),
    false,
  ],
  [
    "tenant selection",
    () => selectTenantWithTrixusApi({ selectionToken: "selection", tenantId: "tenant-a" }),
    false,
  ],
  [
    "portal selection",
    () =>
      selectCustomerPortalWithTrixusApi({ selectionToken: "selection", selectionId: "portal-a" }),
    true,
  ],
  [
    "invitation",
    () => acceptTenantInvitationWithTrixusApi({ token: "invite", password: "synthetic" }),
    false,
  ],
  ["handoff", () => exchangeImpersonationHandoff("code", "verifier"), false],
] as const;
it.each(attempts)(
  "discards %s body A after authentication B has won",
  async (_name, start, portal) => {
    const body = deferred<unknown>(),
      reading = deferred<void>();
    const network = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: () => {
          reading.resolve();
          return body.promise;
        },
      })
      .mockResolvedValueOnce(response(data("b")));
    vi.stubGlobal("fetch", network);
    const old = start();
    const rejected = expect(old).rejects.toMatchObject({ name: "AbortError" });
    await reading.promise;
    const b = await loginWithTrixusApi("b@architecture.invalid", "synthetic");
    expect(b).toMatchObject({ id: "b" });
    body.resolve({
      ...data("a", portal),
      impersonation: {
        id: "imp-a",
        tenant: { id: "tenant-a", name: "A" },
        expiresAt: new Date(Date.now() + 600000).toISOString(),
        actorUser: { id: "actor", name: "Actor", email: "actor@architecture.invalid" },
      },
      membership: { id: "member-a" },
    });
    await rejected;
    expect(localStorage.getItem(access)).toBe("access-b");
    expect(localStorage.getItem(refresh)).toBe("refresh-b");
    expect(localStorage.getItem("trixus.api.handoffImpersonation")).toBeNull();
  },
);
it("does not deliver a late selection prompt from an older login attempt", async () => {
  const body = deferred<unknown>();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: () => body.promise })
      .mockResolvedValueOnce(response(data("b"))),
  );
  const a = loginWithTrixusApi("a@architecture.invalid", "synthetic"),
    rejected = expect(a).rejects.toMatchObject({ name: "AbortError" });
  await Promise.resolve();
  await loginWithTrixusApi("b@architecture.invalid", "synthetic");
  body.resolve({ tenantSelectionRequired: true, tenantSelectionToken: "old-a" });
  await rejected;
  expect(localStorage.getItem(access)).toBe("access-b");
});
it.each([
  ["transport logout", logoutFromTrixusApi],
  ["store sign-out", signOut],
] as const)(
  "%s A cannot clear credentials, presentation or publish logout after B signs in",
  async (_name, logout) => {
    localStorage.setItem(access, "access-a");
    localStorage.setItem(refresh, "refresh-a");
    useSession.setState({
      user: {
        id: "a",
        nome: "A",
        email: "a@architecture.invalid",
        role: "admin",
        empresaId: "tenant-a",
      },
    });
    const pending = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(() => pending.promise)
        .mockResolvedValueOnce(response(data("b"))),
    );
    const a = logout();
    const b = await loginWithTrixusApi("b@architecture.invalid", "synthetic");
    if ("id" in b) useSession.getState().loginAs(b);
    pending.resolve(response({ ok: true }, 200));
    await a;
    expect(localStorage.getItem(access)).toBe("access-b");
    expect(localStorage.getItem(refresh)).toBe("refresh-b");
    expect(useSession.getState().user?.id).toBe("b");
    expect(localStorage.getItem("trixus.session.logoutAt")).toBeNull();
  },
);
it("rejects a transport result consumed after a different session commits, even for the same tenant/user", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(response(data("a")))
      .mockResolvedValueOnce(
        response({ ...data("a"), accessToken: "second-access", refreshToken: "second-refresh" }),
      ),
  );
  const a = await loginWithTrixusApi("a@architecture.invalid", "synthetic");
  const b = await loginWithTrixusApi("a@architecture.invalid", "synthetic");
  if ("id" in b) useSession.getState().loginAs(b);
  expect(() => {
    if ("id" in a) useSession.getState().loginAs(a);
  }).toThrow();
  expect(localStorage.getItem(access)).toBe("second-access");
  expect(useSession.getState().user).toEqual(b);
});
it("clears the current session on a normal logout", async () => {
  localStorage.setItem(access, "access-current");
  localStorage.setItem(refresh, "refresh-current");
  useSession.setState({
    user: { id: "current", nome: "Current", email: "current@architecture.invalid", role: "admin" },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ ok: true }, 200)));
  await signOut();
  expect(localStorage.getItem(access)).toBeNull();
  expect(useSession.getState().user).toBeNull();
  expect(localStorage.getItem("trixus.session.logoutAt")).not.toBeNull();
});
it.each(attempts)("discards the late %s error body after B authenticates", async (_name, start) => {
  const body = deferred<unknown>(),
    reading = deferred<void>();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: () => {
          reading.resolve();
          return body.promise;
        },
      })
      .mockResolvedValueOnce(response(data("b"))),
  );
  const old = start(),
    rejected = expect(old).rejects.toMatchObject({ name: "AbortError" });
  await reading.promise;
  await loginWithTrixusApi("b@architecture.invalid", "synthetic");
  body.resolve({ message: "invalid old credential" });
  await rejected;
  expect(localStorage.getItem(access)).toBe("access-b");
});
it.each(attempts)(
  "discards a late %s network rejection after B authenticates",
  async (_name, start) => {
    let fail!: (e: Error) => void;
    const pending = new Promise<Response>((_r, reject) => {
      fail = reject;
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(() => pending)
        .mockResolvedValueOnce(response(data("b"))),
    );
    const old = start(),
      rejected = expect(old).rejects.toMatchObject({ name: "AbortError" });
    await loginWithTrixusApi("b@architecture.invalid", "synthetic");
    fail(new Error("old network failed"));
    await rejected;
    expect(localStorage.getItem(access)).toBe("access-b");
  },
);
it("does not send an old handoff command using B credentials after deferred cryptography", async () => {
  const { createImpersonationHandoff } = await import("./trixus-api");
  const digest = deferred<ArrayBuffer>();
  vi.stubGlobal("crypto", {
    getRandomValues: (x: Uint8Array) => x.fill(1),
    subtle: { digest: () => digest.promise },
  });
  const network = vi.fn().mockResolvedValue(response(data("b")));
  vi.stubGlobal("fetch", network);
  const old = createImpersonationHandoff({
      tenantId: "tenant-a",
      membershipId: "member-a",
      reason: "Synthetic handoff",
    }),
    rejected = expect(old).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
  await loginWithTrixusApi("b@architecture.invalid", "synthetic");
  digest.resolve(new Uint8Array(32).buffer);
  await rejected;
  expect(network).toHaveBeenCalledTimes(1);
  expect(String(network.mock.calls[0][0])).toContain("/auth/");
  expect(localStorage.getItem(access)).toBe("access-b");
});
