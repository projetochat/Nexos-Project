import { getUnifiedSessionTransport } from "./unified-session-transport";
import * as React from "react";
import { create } from "zustand";
import { useSession, type Role, type SessionUser } from "./session";
import {
  createSessionContextCoordinator,
  SessionContextError,
  unifiedAdminEnabled,
  type OperationalContextSession,
} from "./session-context-coordinator";

type RuntimeState = {
  mode: "central" | "operational";
  operationalSession: OperationalContextSession | null;
  opening: boolean;
  error: string | null;
};
const useRuntimeState = create<RuntimeState>(() => ({
  mode: "central",
  operationalSession: null,
  opening: false,
  error: null,
}));
let coordinator: ReturnType<typeof createSessionContextCoordinator> | null = null;
let generation = 0;
let presentationCache: { source: OperationalContextSession; user: SessionUser } | null = null;
const boundaries = new Set<() => void>();

function runtimeCoordinator() {
  if (!coordinator) {
    const active = getUnifiedSessionTransport();
    coordinator = createSessionContextCoordinator({
      enabled: unifiedAdminEnabled,
      platformIdentity: () => {
        const state = useSession.getState();
        return state.impersonating ? null : state.user;
      },
      platformRequest: active.centralRequest,
      apiBaseUrl: active.apiBaseUrl,
      fetch: active.fetch,
      logoutPlatform: active.logoutPlatform,
    });
  }
  return coordinator;
}
function resetContextCaches() {
  for (const listener of boundaries) listener();
}
/** Hosts register cancellation/clearing of their query caches before a context switch. */
export function onUnifiedSessionContextBoundary(listener: () => void) {
  boundaries.add(listener);
  return () => {
    boundaries.delete(listener);
  };
}
export function clearUnifiedSessionRuntime() {
  generation += 1;
  coordinator?.clear();
  coordinator = null;
  presentationCache = null;
  useRuntimeState.setState({
    mode: "central",
    operationalSession: null,
    opening: false,
    error: null,
  });
  try {
    resetContextCaches();
  } catch {
    // Cache cleanup must never prevent clearing credentials during logout.
  }
}
export async function openUnifiedOperationalContext() {
  const started = generation;
  useRuntimeState.setState({ opening: true, error: null });
  try {
    const result = await runtimeCoordinator().openOperationalContext();
    if (generation !== started) throw new Error("A sessão foi alterada durante a abertura.");
    resetContextCaches();
    useRuntimeState.setState({
      mode: "operational",
      operationalSession: result,
      opening: false,
      error: null,
    });
    return result;
  } catch (error) {
    if (generation === started)
      useRuntimeState.setState({ opening: false, error: (error as Error).message });
    throw error;
  }
}
export function showUnifiedCentralContext() {
  generation += 1;
  coordinator?.clear();
  coordinator = null;
  presentationCache = null;
  resetContextCaches();
  useRuntimeState.setState({
    mode: "central",
    operationalSession: null,
    opening: false,
    error: null,
  });
}
export function isUnifiedOperationalContextActive() {
  return unifiedAdminEnabled() && useRuntimeState.getState().mode === "operational";
}
export function shouldRouteUnifiedOperationalRequest(path: string) {
  return isUnifiedOperationalContextActive() && !/^\/platform(?:\/|$)/.test(path.split("?", 1)[0]);
}
/** Capture before transport/body reads; a response belongs to the context that sent it. */
export function captureUnifiedSessionRequestGuard() {
  const started = generation;
  const mode = useRuntimeState.getState().mode;
  const active = coordinator;
  const identity = useSession.getState().user?.id;
  const impersonating = useSession.getState().impersonating;
  const context = useRuntimeState.getState().operationalSession;
  const contextKey = context
    ? JSON.stringify([context.user.id, context.tenant.id, context.membership.id])
    : null;
  const tenant = useSession.getState().user?.empresaId;
  const portalBinding = useSession.getState().user?.portalAccessId;
  return () => {
    if (
      started !== generation ||
      mode !== useRuntimeState.getState().mode ||
      active !== coordinator ||
      identity !== useSession.getState().user?.id ||
      impersonating !== useSession.getState().impersonating ||
      contextKey !==
        (() => {
          const current = useRuntimeState.getState().operationalSession;
          return current
            ? JSON.stringify([current.user.id, current.tenant.id, current.membership.id])
            : null;
        })() ||
      portalBinding !== useSession.getState().user?.portalAccessId ||
      tenant !== useSession.getState().user?.empresaId
    )
      throw new SessionContextError("SESSION_CONTEXT_CHANGED");
  };
}
export async function requestUnifiedOperationalContext<T>(path: string, init?: RequestInit) {
  if (!isUnifiedOperationalContextActive())
    throw new Error("Contexto operacional não selecionado.");
  const active = runtimeCoordinator();
  const assertCurrent = captureUnifiedSessionRequestGuard();
  try {
    const result = await active.operationalRequest<T>(path, init);
    assertCurrent();
    return result;
  } catch (error) {
    assertCurrent();
    if (!active.getOperationalSession()) clearUnifiedSessionRuntime();
    throw error;
  }
}
export async function fetchUnifiedOperationalContext(path: string, init?: RequestInit) {
  if (!isUnifiedOperationalContextActive())
    throw new Error("Contexto operacional não selecionado.");
  const active = runtimeCoordinator();
  const assertCurrent = captureUnifiedSessionRequestGuard();
  try {
    const response = await active.operationalFetch(path, init);
    assertCurrent();
    return response;
  } catch (error) {
    assertCurrent();
    if (!active.getOperationalSession()) clearUnifiedSessionRuntime();
    throw error;
  }
}
export function getUnifiedOperationalAccessToken() {
  if (!isUnifiedOperationalContextActive()) return null;
  return coordinator?.getOperationalSession()?.accessToken ?? null;
}
export async function refreshUnifiedOperationalAccessToken() {
  if (!isUnifiedOperationalContextActive()) return null;
  const active = runtimeCoordinator();
  const assertCurrent = captureUnifiedSessionRequestGuard();
  if (!(await active.refreshOperationalContext())) {
    assertCurrent();
    clearUnifiedSessionRuntime();
    return null;
  }
  assertCurrent();
  return active.getOperationalSession()?.accessToken ?? null;
}
export function unifiedSessionCacheScope() {
  if (isUnifiedOperationalContextActive()) {
    const scope = coordinator?.getOperationalCacheScope();
    return scope ? ([...scope, generation] as const) : null;
  }
  const user = useSession.getState().user;
  return user
    ? ([
        user.role === "super_admin" ? "central" : "tenant",
        user.id,
        user.empresaId ?? "",
        user.portalAccessId ?? "",
        generation,
      ] as const)
    : null;
}
function presentedUser(session: OperationalContextSession): SessionUser {
  const field = (key: string) =>
    typeof session.user[key] === "string" ? String(session.user[key]) : undefined;
  const roleMap: Record<string, Role> = {
    tenant_admin: "admin",
    supervisor: "supervisor",
    agent: "operator",
  };
  return {
    id: session.user.id,
    roleId: session.membership.roleId,
    nome: field("name") ?? "",
    email: field("email") ?? "",
    role: roleMap[session.user.roleKey] ?? "operator",
    roleKey: session.user.roleKey,
    empresaId: session.tenant.id,
    empresaNome: session.tenant.name,
    permissions: [...session.permissions],
    avatarUrl: field("avatarUrl"),
    keepSidebarCollapsed: session.user.keepSidebarCollapsed === true,
    chatBubbleColor: field("chatBubbleColor"),
    chatBubbleTextColor: field("chatBubbleTextColor"),
    customerBubbleColor: field("customerBubbleColor"),
    customerBubbleTextColor: field("customerBubbleTextColor"),
    chatBackgroundColor: field("chatBackgroundColor"),
    chatBackgroundMode: session.user.chatBackgroundMode === "COLOR" ? "COLOR" : "IMAGE",
  };
}
/** Presentation only: the persisted useSession user and central tokens are never overwritten. */
export function getPresentedSessionUser(): SessionUser | null {
  const central = useSession.getState().user;
  const runtime = useRuntimeState.getState();
  if (!isUnifiedOperationalContextActive()) return central;
  const operational = coordinator?.getOperationalSession();
  if (!operational || !runtime.operationalSession) return null;
  if (presentationCache?.source !== runtime.operationalSession) {
    presentationCache = {
      source: runtime.operationalSession,
      user: presentedUser(runtime.operationalSession),
    };
  }
  return presentationCache.user;
}
export function useUnifiedSessionRuntime() {
  const state = useRuntimeState();
  const identity = useSession((s) => s.user);
  const impersonating = useSession((s) => s.impersonating);
  React.useEffect(() => {
    if (
      state.operationalSession &&
      (!unifiedAdminEnabled() ||
        identity?.id !== state.operationalSession.user.id ||
        identity.role !== "super_admin" ||
        impersonating)
    ) {
      clearUnifiedSessionRuntime();
    }
  }, [identity, impersonating, state.operationalSession]);
  return state;
}
export function usePresentedSessionUser() {
  return usePresentedSessionSelector((state) => state.user);
}
/** Session selectors for operational views; .getState() on useSession remains the central authority. */
function usePresentedSessionSelector<T>(
  selector: (state: ReturnType<typeof useSession.getState>) => T,
) {
  const canonical = useSession(selector);
  const runtime = useRuntimeState();
  if (!unifiedAdminEnabled() || runtime.mode !== "operational") return canonical;
  return selector({ ...useSession.getState(), user: getPresentedSessionUser() });
}
function getPresentedSessionState() {
  return { ...useSession.getState(), user: getPresentedSessionUser() };
}
const PRESENTATION_FIELDS = [
  "nome",
  "email",
  "avatarUrl",
  "keepSidebarCollapsed",
  "chatBubbleColor",
  "chatBubbleTextColor",
  "customerBubbleColor",
  "customerBubbleTextColor",
  "chatBackgroundColor",
  "chatBackgroundMode",
] as const;
type PresentedSessionState = ReturnType<typeof useSession.getState>;
function setPresentedSessionState(
  update:
    | Partial<PresentedSessionState>
    | ((state: PresentedSessionState) => Partial<PresentedSessionState>),
) {
  if (!isUnifiedOperationalContextActive()) {
    useSession.setState(update);
    return;
  }
  const state = getPresentedSessionState();
  const patch = typeof update === "function" ? update(state) : update;
  if (!patch.user || !state.user || patch.user.id !== state.user.id) return;
  const operational = coordinator?.getOperationalSession();
  if (!operational) return;
  const mapping: Record<string, string> = { nome: "name" };
  for (const key of PRESENTATION_FIELDS) {
    if (key in patch.user) operational.user[mapping[key] ?? key] = patch.user[key];
  }
  useRuntimeState.setState({
    operationalSession: { ...operational, user: { ...operational.user } },
  });
}
/** Capture before awaiting an operation; late responses cannot write into another session. */
export function capturePresentedSessionUpdater() {
  const startedGeneration = generation;
  const startedMode = useRuntimeState.getState().mode;
  const startedScope = JSON.stringify(unifiedSessionCacheScope());
  const startedIdentity = useSession.getState().user?.id;
  return (update: Parameters<typeof setPresentedSessionState>[0]) => {
    if (
      generation !== startedGeneration ||
      useRuntimeState.getState().mode !== startedMode ||
      JSON.stringify(unifiedSessionCacheScope()) !== startedScope ||
      useSession.getState().user?.id !== startedIdentity
    )
      return;
    setPresentedSessionState(update);
  };
}
export const usePresentedSession = Object.assign(usePresentedSessionSelector, {
  getState: getPresentedSessionState,
  setState: setPresentedSessionState,
});

/** Refresh only authorization received from the authenticated profile, never a caller-supplied grant. */
export async function refreshPresentedSessionAuthorization(expected: {
  userId: string;
  tenantId: string;
}) {
  const current = getPresentedSessionUser();
  if (!current || current.id !== expected.userId || current.empresaId !== expected.tenantId)
    throw new DOMException(undefined, "AbortError");
  const assertCurrent = captureUnifiedSessionRequestGuard();
  const active = isUnifiedOperationalContextActive() ? runtimeCoordinator() : null;
  type AuthorizationProfile = {
    user: { id: string };
    tenant: { id: string };
    membership?: { id: string };
    portalAccess?: { id: string } | null;
    permissions: string[];
  };
  const result = active
    ? await requestUnifiedOperationalContext<AuthorizationProfile>("/auth/me")
    : await getUnifiedSessionTransport().centralRequest<AuthorizationProfile>("/auth/me");
  assertCurrent();
  if (
    result.user?.id !== current.id ||
    result.tenant?.id !== current.empresaId ||
    (result.portalAccess?.id ?? null) !== (current.portalAccessId ?? null) ||
    !Array.isArray(result.permissions) ||
    result.permissions.some((value) => typeof value !== "string")
  )
    throw new Error("AUTHORIZATION_CONTEXT_MISMATCH");
  const latest = getPresentedSessionUser();
  if (
    latest?.id !== current.id ||
    latest.empresaId !== current.empresaId ||
    (latest.portalAccessId ?? null) !== (current.portalAccessId ?? null)
  )
    throw new DOMException(undefined, "AbortError");
  const permissions = [...result.permissions];
  if (active) {
    const session = active.getOperationalSession();
    if (!session || session.membership.id !== result.membership?.id)
      throw new Error("AUTHORIZATION_CONTEXT_MISMATCH");
    if (JSON.stringify(session.permissions) !== JSON.stringify(permissions)) {
      session.permissions = permissions;
      useRuntimeState.setState({ operationalSession: { ...session } });
    }
  } else {
    const user = useSession.getState().user;
    if (user && JSON.stringify(user.permissions) !== JSON.stringify(permissions))
      useSession.setState({ user: { ...user, permissions } });
  }
}

/** New module queries share the shell context boundary, including Portal binding and generation. */
export function moduleSessionQueryKey(module: string, ...parts: readonly unknown[]) {
  if (!/^[a-z][a-z0-9-]*$/.test(module)) throw new Error("INVALID_MODULE_CACHE_KEY");
  return [
    "trixus-module",
    module,
    ...(unifiedSessionCacheScope() ?? ["anonymous"]),
    ...parts,
  ] as const;
}
