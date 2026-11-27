// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  centralApiRequest,
  clearTrixusApiSession,
  refreshTrixusAccessToken,
  loginWithTrixusApi,
} from "./trixus-api";
import { hydrateSession, useSession } from "./session";
const access = "trixus.api.accessToken",
  refresh = "trixus.api.refreshToken";
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function response(status: number, value: unknown) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function sessionA() {
  clearTrixusApiSession();
  localStorage.setItem(access, "access-a");
  localStorage.setItem(refresh, "refresh-a");
}
const loginB = () =>
  response(201, {
    accessToken: "access-b",
    refreshToken: "refresh-b",
    user: {
      id: "user-b",
      name: "Synthetic B",
      email: "b@example.invalid",
      roleKey: "tenant_admin",
    },
    tenant: { id: "tenant-b", name: "Tenant B", slug: "tenant-b" },
    membership: { id: "membership-test", role: "ADMIN", roleId: "role-test", lastAccessAt: null },
    permissions: [],
  });
afterEach(() => {
  clearTrixusApiSession();
  useSession.setState({ user: null, error: null, hydrated: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("refresh ownership across central sessions", () => {
  it("checks ownership again after the refresh body finishes decoding", async () => {
    sessionA();
    const body = deferred<{ accessToken: string }>();
    const decoded = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/auth/refresh")
          ? {
              ok: true,
              json: () => {
                decoded.resolve();
                return body.promise;
              },
            }
          : loginB(),
      ),
    );
    const old = refreshTrixusAccessToken();
    await decoded.promise;
    await loginWithTrixusApi("b@example.invalid", "synthetic-password");
    body.resolve({ accessToken: "late-a" });
    expect(await old).toBeNull();
    expect(localStorage.getItem(access)).toBe("access-b");
  });
  it("detects a changed refresh value without relying on this tab's generation", async () => {
    sessionA();
    const pending = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => pending.promise),
    );
    const old = refreshTrixusAccessToken();
    localStorage.setItem(access, "other-tab-b");
    localStorage.setItem(refresh, "other-tab-refresh-b");
    pending.resolve(response(401, { message: "a expired" }));
    expect(await old).toBeNull();
    expect(localStorage.getItem(access)).toBe("other-tab-b");
  });
  it.each([200, 401])(
    "a delayed %s refresh cannot overwrite or clear a newer login",
    async (status) => {
      sessionA();
      const pending = deferred<Response>();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          String(input).endsWith("/auth/refresh") ? pending.promise : loginB(),
        ),
      );
      const old = refreshTrixusAccessToken();
      await loginWithTrixusApi("b@example.invalid", "synthetic-password");
      pending.resolve(
        response(
          status,
          status === 200 ? { accessToken: "late-access-a" } : { message: "old expired" },
        ),
      );
      expect(await old).toBeNull();
      expect(localStorage.getItem(access)).toBe("access-b");
      expect(localStorage.getItem(refresh)).toBe("refresh-b");
    },
  );
  it("does not resurrect a session after logout even if the stored refresh is restored to the same value", async () => {
    sessionA();
    const pending = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => pending.promise),
    );
    const old = refreshTrixusAccessToken();
    clearTrixusApiSession();
    localStorage.setItem(refresh, "refresh-a");
    pending.resolve(response(200, { accessToken: "late-access-a" }));
    expect(await old).toBeNull();
    expect(localStorage.getItem(access)).toBeNull();
  });
  it("a prior session cannot occupy or release the new session's refresh flight", async () => {
    sessionA();
    const first = deferred<Response>(),
      second = deferred<Response>();
    const fetcher = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    vi.stubGlobal("fetch", fetcher);
    const old = refreshTrixusAccessToken();
    clearTrixusApiSession();
    localStorage.setItem(access, "access-b");
    localStorage.setItem(refresh, "refresh-b");
    const newer = refreshTrixusAccessToken();
    expect(fetcher).toHaveBeenCalledTimes(2);
    first.resolve(response(200, { accessToken: "late-a" }));
    expect(await old).toBeNull();
    const joined = refreshTrixusAccessToken();
    expect(fetcher).toHaveBeenCalledTimes(2);
    second.resolve(response(200, { accessToken: "renewed-b" }));
    expect(await newer).toBe("renewed-b");
    expect(await joined).toBe("renewed-b");
    expect(localStorage.getItem(access)).toBe("renewed-b");
  });
});

describe("HTTP ownership across central sessions", () => {
  it.each([200, 401])(
    "rejects a delayed initial %s without refreshing or replaying into B",
    async (status) => {
      sessionA();
      const pending = deferred<Response>();
      const fetcher = vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/auth/login") ? loginB() : pending.promise,
      );
      vi.stubGlobal("fetch", fetcher);
      const old = centralApiRequest("/customers");
      const rejection = expect(old).rejects.toMatchObject({ name: "AbortError" });
      await loginWithTrixusApi("b@example.invalid", "synthetic-password");
      pending.resolve(response(status, { owner: "a" }));
      await rejection;
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem(access)).toBe("access-b");
    },
  );
  it("does not clear B when a retried A request finally returns 401", async () => {
    sessionA();
    const retry = deferred<Response>(),
      retried = deferred<void>();
    let calls = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) return loginB();
      if (url.endsWith("/auth/refresh")) return response(200, { accessToken: "renewed-a" });
      if (++calls === 1) return response(401, { message: "expired" });
      retried.resolve();
      return retry.promise;
    });
    vi.stubGlobal("fetch", fetcher);
    const old = centralApiRequest("/customers");
    const rejection = expect(old).rejects.toMatchObject({ name: "AbortError" });
    await retried.promise;
    await loginWithTrixusApi("b@example.invalid", "synthetic-password");
    retry.resolve(response(401, { message: "a revoked" }));
    await rejection;
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(localStorage.getItem(access)).toBe("access-b");
    expect(localStorage.getItem(refresh)).toBe("refresh-b");
  });
  it("does not publish A's JSON when decoding finishes after login B", async () => {
    sessionA();
    const body = deferred<unknown>(),
      decoding = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/auth/login")
          ? loginB()
          : {
              ok: true,
              status: 200,
              json: () => {
                decoding.resolve();
                return body.promise;
              },
            },
      ),
    );
    const old = centralApiRequest("/auth/me");
    const rejection = expect(old).rejects.toMatchObject({ name: "AbortError" });
    await decoding.promise;
    await loginWithTrixusApi("b@example.invalid", "synthetic-password");
    body.resolve({ owner: "a" });
    await rejection;
    expect(localStorage.getItem(access)).toBe("access-b");
  });
});

it("an HTTP request awaiting A's refresh cannot replay after login B", async () => {
  sessionA();
  const refreshing = deferred<void>(),
    refreshed = deferred<Response>();
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/auth/login")) return loginB();
    if (url.endsWith("/auth/refresh")) {
      refreshing.resolve();
      return refreshed.promise;
    }
    return response(401, { message: "expired a" });
  });
  vi.stubGlobal("fetch", fetcher);
  const old = centralApiRequest("/customers");
  const rejection = expect(old).rejects.toMatchObject({ name: "AbortError" });
  await refreshing.promise;
  await loginWithTrixusApi("b@example.invalid", "synthetic-password");
  refreshed.resolve(response(200, { accessToken: "late-a" }));
  await rejection;
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(localStorage.getItem(access)).toBe("access-b");
});

it("does not deliver A's error after its body finishes decoding in B", async () => {
  sessionA();
  const body = deferred<unknown>(),
    decoding = deferred<void>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/auth/login")
        ? loginB()
        : {
            ok: false,
            status: 400,
            headers: new Headers(),
            json: () => {
              decoding.resolve();
              return body.promise;
            },
          },
    ),
  );
  const old = centralApiRequest("/customers");
  const rejection = expect(old).rejects.toMatchObject({ name: "AbortError" });
  await decoding.promise;
  await loginWithTrixusApi("b@example.invalid", "synthetic-password");
  body.resolve({ message: "a invalid" });
  await rejection;
  expect(localStorage.getItem(access)).toBe("access-b");
});

it("late hydration cancellation preserves B's presentation as well as its tokens", async () => {
  sessionA();
  const pending = deferred<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/auth/login") ? loginB() : pending.promise,
    ),
  );
  const hydrating = hydrateSession();
  const newer = await loginWithTrixusApi("b@example.invalid", "synthetic-password");
  if ("tenantSelectionRequired" in newer || "passwordChangeRequired" in newer)
    throw new Error("Unexpected fixture challenge");
  useSession.getState().loginAs(newer);
  pending.resolve(response(200, { owner: "a" }));
  await hydrating;
  expect(useSession.getState().user?.id).toBe("user-b");
  expect(useSession.getState().user?.empresaId).toBe("tenant-b");
  expect(useSession.getState().error).toBeNull();
  expect(localStorage.getItem(access)).toBe("access-b");
});

it("an old network rejection during hydration cannot clear B's presentation", async () => {
  sessionA();
  const pending = deferred<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/auth/login") ? loginB() : pending.promise,
    ),
  );
  const hydrating = hydrateSession();
  const newer = await loginWithTrixusApi("b@example.invalid", "synthetic-password");
  if ("tenantSelectionRequired" in newer || "passwordChangeRequired" in newer)
    throw new Error("Unexpected fixture challenge");
  useSession.getState().loginAs(newer);
  pending.reject(new TypeError("Synthetic network failure"));
  await hydrating;
  expect(useSession.getState().user?.id).toBe("user-b");
  expect(useSession.getState().error).toBeNull();
});

it("a rejected JSON decode from A is discarded after login B", async () => {
  sessionA();
  const body = deferred<unknown>(),
    decoding = deferred<void>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/auth/login")
        ? loginB()
        : {
            ok: true,
            status: 200,
            json: () => {
              decoding.resolve();
              return body.promise;
            },
          },
    ),
  );
  const old = centralApiRequest("/customers");
  const rejection = expect(old).rejects.toMatchObject({ name: "AbortError" });
  await decoding.promise;
  await loginWithTrixusApi("b@example.invalid", "synthetic-password");
  body.reject(new SyntaxError("Synthetic JSON failure"));
  await rejection;
  expect(localStorage.getItem(access)).toBe("access-b");
});

it("hydration also clears presentation when a parallel definitive rejection already cleared A", async () => {
  sessionA();
  useSession.getState().loginAs({
    id: "user-a",
    nome: "Synthetic A",
    email: "a@example.invalid",
    role: "operator",
    empresaId: "tenant-a",
    permissions: [],
  });
  const pending = deferred<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/auth/me")
        ? pending.promise
        : response(401, { message: "expired a" }),
    ),
  );
  const hydrating = hydrateSession();
  await expect(centralApiRequest("/customers")).rejects.toMatchObject({ status: 401 });
  expect(localStorage.getItem(access)).toBeNull();
  pending.resolve(response(401, { message: "expired a" }));
  await hydrating;
  expect(useSession.getState().user).toBeNull();
});
