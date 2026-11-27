// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSession } from "./session";
import {
  openUnifiedOperationalContext,
  showUnifiedCentralContext,
} from "./unified-session-runtime";
import { clearTrixusApiSession, messageApi, operationsApi, ticketApi } from "./trixus-api";

const access = "trixus.api.accessToken";
const refresh = "trixus.api.refreshToken";
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const cases = [
  [
    "message upload",
    () =>
      messageApi.sendMedia("conversation", new Blob(["file"]), {
        fileName: "test.bin",
        mimeType: "application/octet-stream",
      }),
    "json",
  ],
  ["message download", () => messageApi.downloadMedia("conversation", "message"), "blob"],
  ["attendance export", () => operationsApi.exportAttendance(), "blob"],
  [
    "ticket upload",
    () => ticketApi.uploadAttachment("ticket", new File(["file"], "test.bin")),
    "json",
  ],
  ["ticket download", () => ticketApi.download("ticket", "attachment"), "blob"],
  ["ticket preview", () => ticketApi.preview("ticket", "attachment"), "blob"],
] as const;
function sessionA() {
  clearTrixusApiSession();
  localStorage.setItem(access, "access-a");
  localStorage.setItem(refresh, "refresh-a");
}
function sessionB() {
  localStorage.setItem(access, "access-b");
  localStorage.setItem(refresh, "refresh-b");
}
afterEach(() => {
  clearTrixusApiSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  useSession.setState({ user: null, impersonating: null });
});
describe.each(cases)("binary session ownership: %s", (_name, run, decoder) => {
  it("discards a completed body from the previous session", async () => {
    sessionA();
    const body = deferred<unknown>();
    const entered = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        [decoder]: () => {
          entered.resolve();
          return body.promise;
        },
      })),
    );
    const pending = run();
    await entered.promise;
    sessionB();
    body.resolve(decoder === "blob" ? new Blob(["old data"]) : { id: "old" });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(localStorage.getItem(access)).toBe("access-b");
  });
  it("preserves a successful refresh in the same central session", async () => {
    sessionA();
    const network = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith("/auth/refresh")) {
        expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: "refresh-a" });
        return new Response(JSON.stringify({ accessToken: "access-a-new" }));
      }
      if (new Headers(init?.headers).get("Authorization") === "Bearer access-a")
        return new Response("{}", { status: 401 });
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer access-a-new");
      return new Response(JSON.stringify({ id: "result" }));
    });
    vi.stubGlobal("fetch", network);
    await expect(run()).resolves.toBeDefined();
    expect(network).toHaveBeenCalledTimes(3);
  });
  it("clears the current session after a rejected retry while retaining the 401 error", async () => {
    sessionA();
    const network = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith("/auth/refresh")
        ? new Response(JSON.stringify({ accessToken: "access-a-new" }))
        : new Response(JSON.stringify({ message: "expired" }), { status: 401 }),
    );
    vi.stubGlobal("fetch", network);
    await expect(run()).rejects.toMatchObject({ status: 401 });
    expect(network).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem(access)).toBeNull();
    expect(localStorage.getItem(refresh)).toBeNull();
  });
  it("does not clear a new login when an old retry returns 401", async () => {
    sessionA();
    const retry = deferred<Response>();
    const entered = deferred<void>();
    let sends = 0;
    const network = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith("/auth/refresh"))
        return new Response(JSON.stringify({ accessToken: "access-a-new" }));
      if (++sends === 1) return new Response("{}", { status: 401 });
      entered.resolve();
      return retry.promise;
    });
    vi.stubGlobal("fetch", network);
    const pending = run();
    await entered.promise;
    sessionB();
    retry.resolve(new Response("{}", { status: 401 }));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(network).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem(access)).toBe("access-b");
    expect(localStorage.getItem(refresh)).toBe("refresh-b");
  });
  it("discards an error body from the previous session", async () => {
    sessionA();
    const body = deferred<unknown>();
    const entered = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 403,
        headers: new Headers(),
        json: () => {
          entered.resolve();
          return body.promise;
        },
      })),
    );
    const pending = run();
    await entered.promise;
    sessionB();
    body.resolve({ code: "FORBIDDEN", message: "old error" });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
  it("does not refresh or retry an old request using the next session", async () => {
    sessionA();
    const response = deferred<Response>();
    const fetch = vi.fn(() => response.promise);
    vi.stubGlobal("fetch", fetch);
    const pending = run();
    sessionB();
    response.resolve(new Response("{}", { status: 401 }));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(access)).toBe("access-b");
  });
});

const operational = {
  accessToken: "operational-access",
  refreshToken: "operational-refresh",
  user: { id: "central-user", roleKey: "agent" },
  tenant: { id: "root", name: "Root", slug: "root" },
  membership: { id: "membership", role: "agent", roleId: "role" },
  permissions: [],
};
async function operationalSession() {
  sessionA();
  vi.stubEnv("VITE_TRIXUS_UNIFIED_ADMIN_ENABLED", "true");
  useSession.setState({
    user: {
      id: "central-user",
      nome: "Central",
      email: "central@example.invalid",
      role: "super_admin",
      empresaId: "platform",
      permissions: [],
    },
    impersonating: null,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(operational), { status: 201 })),
  );
  await openUnifiedOperationalContext();
}
describe.each(cases)("binary operational ownership: %s", (_name, run, decoder) => {
  it("discards the old operational body after switching to central", async () => {
    await operationalSession();
    const body = deferred<unknown>();
    const entered = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        [decoder]: () => {
          entered.resolve();
          return body.promise;
        },
      })),
    );
    const pending = run();
    await entered.promise;
    showUnifiedCentralContext();
    body.resolve(decoder === "blob" ? new Blob(["old data"]) : { id: "old" });
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CONTEXT_CHANGED" });
  });
  it("refreshes only the operational credential and never uses central on retry", async () => {
    await operationalSession();
    const network = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith("/auth/refresh")) {
        expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: "operational-refresh" });
        return new Response(JSON.stringify({ accessToken: "operational-new" }));
      }
      const auth = new Headers(init?.headers).get("Authorization");
      expect(auth).not.toContain("access-a");
      if (auth === "Bearer operational-access") return new Response("{}", { status: 401 });
      expect(auth).toBe("Bearer operational-new");
      return new Response(JSON.stringify({ id: "result" }));
    });
    vi.stubGlobal("fetch", network);
    await expect(run()).resolves.toBeDefined();
    expect(network).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem(access)).toBe("access-a");
  });
});
