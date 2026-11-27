import { publicSetting } from "@/lib/public-runtime-config";
/** Keeps the optional root operational credentials separate from the central login. */
export type OperationalContextSession = {
  accessToken: string;
  refreshToken: string;
  user: { id: string; roleKey: string; [key: string]: unknown };
  tenant: { id: string; name: string; slug: string };
  membership: { id: string; role: string; roleId: string };
  permissions: string[];
};

type PlatformIdentity = { id: string; role: string };
export type SessionContextCoordinatorDependencies = {
  enabled: () => boolean;
  platformIdentity: () => PlatformIdentity | null;
  platformRequest: <T>(path: string, init?: RequestInit) => Promise<T>;
  apiBaseUrl: () => string;
  fetch: typeof fetch;
  logoutPlatform: () => Promise<unknown>;
};

export class SessionContextError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 0,
  ) {
    super(
      code === "OPERATIONAL_CONTEXT_EXPIRED"
        ? "O contexto operacional expirou. Abra-o novamente para continuar."
        : "O contexto operacional não está disponível.",
    );
    this.name = "SessionContextError";
  }
}

export function unifiedAdminEnabled() {
  return (
    publicSetting(
      "VITE_TRIXUS_UNIFIED_ADMIN_ENABLED",
      import.meta.env.VITE_TRIXUS_UNIFIED_ADMIN_ENABLED,
    ) === "true"
  );
}

export function createSessionContextCoordinator(deps: SessionContextCoordinatorDependencies) {
  let session: OperationalContextSession | null = null;
  let ownerId: string | null = null;
  let generation = 0;
  let opening: Promise<OperationalContextSession> | null = null;
  let refreshing: Promise<boolean> | null = null;

  function clear() {
    generation += 1;
    session = null;
    ownerId = null;
    opening = null;
    refreshing = null;
  }

  function centralIdentity() {
    const identity = deps.platformIdentity();
    if (!deps.enabled() || !identity?.id || identity.role !== "super_admin") {
      if (session || opening) clear();
      throw new SessionContextError("PLATFORM_CONTEXT_REQUIRED", 403);
    }
    if (ownerId && ownerId !== identity.id) clear();
    return identity;
  }

  function assertCurrent(expectedGeneration: number, expectedOwner: string) {
    const identity = centralIdentity();
    if (generation !== expectedGeneration || identity.id !== expectedOwner) {
      throw new SessionContextError("SESSION_CONTEXT_CHANGED");
    }
  }

  function tenantUrl(path: string) {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
      throw new SessionContextError("INVALID_OPERATIONAL_PATH");
    }
    const base = new URL(`${deps.apiBaseUrl().replace(/\/$/, "")}/`);
    const target = new URL(path.slice(1), base);
    const prefix = base.pathname;
    const relative = target.pathname.slice(prefix.length);
    if (
      target.origin !== base.origin ||
      !target.pathname.startsWith(prefix) ||
      /^(platform|auth\/(?:platform|tenant|portal|login|refresh|logout|password|invitations))(?:\/|$)/.test(
        decodeURIComponent(relative),
      )
    ) {
      throw new SessionContextError("INVALID_OPERATIONAL_PATH");
    }
    return target.toString();
  }

  /** Explicit user navigation starts this flow; ordinary requests never derive a session. */
  async function openOperationalContext(): Promise<OperationalContextSession> {
    const identity = centralIdentity();
    if (session) return Promise.resolve(session);
    if (opening) return opening;
    const started = generation;
    const promise = deps
      .platformRequest<OperationalContextSession>("/platform/operational-context", {
        method: "POST",
      })
      .then((result) => {
        assertCurrent(started, identity.id);
        if (
          result.user?.id !== identity.id ||
          !result.accessToken ||
          !result.refreshToken ||
          !result.tenant?.id ||
          result.tenant.id === "platform" ||
          !result.membership?.id ||
          result.user.roleKey === "platform_admin" ||
          !Array.isArray(result.permissions)
        ) {
          throw new SessionContextError("INVALID_OPERATIONAL_CONTEXT");
        }
        ownerId = identity.id;
        session = result;
        return result;
      })
      .finally(() => {
        if (opening === promise) opening = null;
      });
    opening = promise;
    return promise;
  }

  function requireSession() {
    centralIdentity();
    if (!session || !ownerId) throw new SessionContextError("OPERATIONAL_CONTEXT_REQUIRED", 403);
    return { session, ownerId, generation };
  }

  async function refreshOperationalContext() {
    if (refreshing) return refreshing;
    const active = requireSession();
    const promise = (async () => {
      try {
        const response = await deps.fetch(`${deps.apiBaseUrl().replace(/\/$/, "")}/auth/refresh`, {
          method: "POST",
          redirect: "error",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: active.session.refreshToken }),
        });
        assertCurrent(active.generation, active.ownerId);
        if (!response.ok) {
          clear();
          return false;
        }
        const result = (await response.json()) as { accessToken?: string };
        assertCurrent(active.generation, active.ownerId);
        if (!result.accessToken) {
          clear();
          return false;
        }
        session = { ...active.session, accessToken: result.accessToken };
        return true;
      } catch (error) {
        if (error instanceof SessionContextError) throw error;
        // Transport failure is not evidence that the central login was revoked.
        return false;
      }
    })().finally(() => {
      if (refreshing === promise) refreshing = null;
    });
    refreshing = promise;
    return promise;
  }

  async function operationalFetch(path: string, init: RequestInit = {}): Promise<Response> {
    const url = tenantUrl(path);
    const active = requireSession();
    const send = (accessToken: string) => {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${accessToken}`);
      if (!headers.has("Content-Type") && (typeof init.body === "string" || init.body == null)) {
        headers.set("Content-Type", "application/json");
      }
      return deps.fetch(url, { ...init, headers, redirect: "error", credentials: "omit" });
    };
    let response = await send(active.session.accessToken);
    assertCurrent(active.generation, active.ownerId);
    if (response.status === 401) {
      // A parallel request may already have refreshed this operational credential.
      const refreshed =
        session?.accessToken !== active.session.accessToken || (await refreshOperationalContext());
      if (!refreshed || !session) throw new SessionContextError("OPERATIONAL_CONTEXT_EXPIRED", 401);
      response = await send(session.accessToken);
      assertCurrent(active.generation, active.ownerId);
      if (response.status === 401) {
        clear();
        throw new SessionContextError("OPERATIONAL_CONTEXT_EXPIRED", 401);
      }
    }
    return response;
  }

  async function operationalRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
    const active = requireSession();
    const response = await operationalFetch(path, init);
    if (!response.ok) throw new SessionContextError("OPERATIONAL_REQUEST_FAILED", response.status);
    if (response.status === 204) return undefined as T;
    const result = (await response.json()) as T;
    assertCurrent(active.generation, active.ownerId);
    return result;
  }

  return {
    openOperationalContext,
    operationalRequest,
    operationalFetch,
    refreshOperationalContext,
    getOperationalSession() {
      try {
        centralIdentity();
        return session;
      } catch {
        return null;
      }
    },
    getOperationalCacheScope() {
      try {
        const active = requireSession();
        return [
          "operational",
          active.ownerId,
          active.session.tenant.id,
          active.session.membership.id,
        ] as const;
      } catch {
        return null;
      }
    },
    clear,
    async logout() {
      clear();
      await deps.logoutPlatform();
    },
  };
}
