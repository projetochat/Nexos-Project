import type { AuthenticatedUser } from "./auth.types";
import type { ChatScope } from "./auth.types";
import type { Prisma } from "../generated/prisma";

export function roleConnectionIds(role: { key: string; metadata?: unknown }): string[] | null {
  if (role.key === "tenant_admin") return null;
  const rawScopes = (role.metadata as { chatScopes?: unknown } | null)?.chatScopes;
  const scopes = roleChatScopes(role);
  if (Array.isArray(rawScopes)) return scopes.map((scope) => scope.connectionId);
  const ids = (role.metadata as { connectionIds?: unknown } | null)?.connectionIds;
  return Array.isArray(ids)
    ? [...new Set(ids.filter((id): id is string => typeof id === "string"))]
    : [];
}

/** Existing profiles remain controlled until migrated; new profiles persist false explicitly. */
export function roleControlsDepartmentsByInstance(role: { metadata?: unknown }): boolean {
  const metadata = role.metadata as {
    controlDepartmentsByInstance?: unknown;
    chatScopes?: unknown;
  } | null;
  if (typeof metadata?.controlDepartmentsByInstance === "boolean")
    return metadata.controlDepartmentsByInstance;
  return Array.isArray(metadata?.chatScopes) && metadata.chatScopes.length > 0;
}

export function roleChatDepartmentIds(role: { key: string; metadata?: unknown }): string[] | null {
  if (role.key === "tenant_admin") return null;
  if (
    (role.metadata as { controlDepartmentsByInstance?: unknown } | null)
      ?.controlDepartmentsByInstance === false
  )
    return null;
  const metadata = role.metadata as { departmentIds?: unknown; chatScopes?: unknown } | null;
  if (Array.isArray(metadata?.chatScopes) && metadata.chatScopes.length === 0) return [];
  if (!roleControlsDepartmentsByInstance(role) && Array.isArray(metadata?.departmentIds))
    return [
      ...new Set(metadata.departmentIds.filter((id): id is string => typeof id === "string")),
    ];
  if (Array.isArray(metadata?.chatScopes))
    return [...new Set(rawRoleChatScopes(role).flatMap((scope) => scope.departmentIds))];
  return Array.isArray(metadata?.departmentIds)
    ? [...new Set(metadata.departmentIds.filter((id): id is string => typeof id === "string"))]
    : [];
}

export function roleChatScopes(role: { key: string; metadata?: unknown }): ChatScope[] {
  if (role.key === "tenant_admin") return [];
  const scopes = rawRoleChatScopes(role);
  if (roleControlsDepartmentsByInstance(role)) return scopes;
  return scopes.map((scope) => ({
    ...scope,
    departmentIds:
      (role.metadata as { controlDepartmentsByInstance?: unknown } | null)
        ?.controlDepartmentsByInstance === false
        ? []
        : [...(roleChatDepartmentIds(role) ?? [])],
    ...((role.metadata as { controlDepartmentsByInstance?: unknown } | null)
      ?.controlDepartmentsByInstance === false
      ? { allDepartments: true }
      : {}),
    favoriteDepartmentId: null,
  }));
}

/** Compatibility helper for scope readers. Favorites belong to memberships, never roles. */
export function roleChatPreferences(role: { metadata?: unknown }): ChatScope[] {
  return roleChatScopes({ key: "custom", metadata: role.metadata });
}
function rawRoleChatScopes(role: { metadata?: unknown }): ChatScope[] {
  const metadata = role.metadata as {
    chatScopes?: unknown;
    connectionIds?: unknown;
    departmentIds?: unknown;
  } | null;
  if (!Array.isArray(metadata?.chatScopes)) {
    const connections = Array.isArray(metadata?.connectionIds)
      ? metadata.connectionIds.filter((id): id is string => typeof id === "string")
      : [];
    const departments = Array.isArray(metadata?.departmentIds)
      ? metadata.departmentIds.filter((id): id is string => typeof id === "string")
      : [];
    return [...new Set(connections)].map((connectionId) => ({
      connectionId,
      departmentIds: [...new Set(departments)],
      favoriteDepartmentId: null,
    }));
  }
  return metadata.chatScopes.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const raw = item as Record<string, unknown>;
    if (typeof raw.connectionId !== "string" || !Array.isArray(raw.departmentIds)) return [];
    return [
      {
        connectionId: raw.connectionId,
        departmentIds: [
          ...new Set(raw.departmentIds.filter((id): id is string => typeof id === "string")),
        ],
        favoriteDepartmentId: null,
      },
    ];
  });
}

export function conversationChatScopeAccess(
  current: Pick<
    AuthenticatedUser,
    "roleKey" | "chatScopes" | "connectionIds" | "chatDepartmentIds"
  >,
): Prisma.ConversationWhereInput {
  if (current.roleKey === "tenant_admin") return {};
  if (current.chatScopes === undefined) {
    return {
      connectionId: { in: current.connectionIds ?? [] },
      ...(current.chatDepartmentIds == null
        ? {}
        : { departmentId: { in: current.chatDepartmentIds ?? [] } }),
    };
  }
  // An empty OR can be discarded inside a Prisma AND. Use an explicit
  // impossible scalar predicate so empty scope stays denied in every caller.
  if (!current.chatScopes?.length) return { id: { in: [] } };
  return {
    OR: current.chatScopes.map((scope) => ({
      connectionId: { in: [scope.connectionId] },
      ...(scope.allDepartments
        ? {}
        : { OR: [{ departmentId: { in: scope.departmentIds } }, { departmentId: null }] }),
    })),
  };
}

export function connectionAccess(
  current: Pick<AuthenticatedUser, "roleKey" | "connectionIds">,
): Prisma.ConversationWhereInput {
  return current.roleKey === "tenant_admin"
    ? {}
    : { connectionId: { in: current.connectionIds ?? [] } };
}

export function connectionIdAccess(
  current: Pick<AuthenticatedUser, "roleKey" | "connectionIds">,
): Prisma.MessagingConnectionWhereInput {
  return current.roleKey === "tenant_admin" ? {} : { id: { in: current.connectionIds ?? [] } };
}

export function departmentAccess(
  current: Pick<AuthenticatedUser, "roleKey" | "chatDepartmentIds">,
): Prisma.ConversationWhereInput {
  return current.roleKey === "tenant_admin" || current.chatDepartmentIds === null
    ? {}
    : { departmentId: { in: current.chatDepartmentIds ?? [] } };
}

export function departmentIdAccess(
  current: Pick<AuthenticatedUser, "roleKey" | "chatDepartmentIds">,
): Prisma.DepartmentWhereInput {
  return current.roleKey === "tenant_admin" || current.chatDepartmentIds === null
    ? {}
    : { id: { in: current.chatDepartmentIds ?? [] } };
}

/** The permitted pair comes exclusively from the freshly resolved role policy. */
export function departmentForConnectionAccess(
  current: Pick<
    AuthenticatedUser,
    "roleKey" | "chatScopes" | "connectionIds" | "chatDepartmentIds"
  >,
  connectionId: string,
): Prisma.DepartmentWhereInput {
  if (current.roleKey === "tenant_admin") return {};
  if (current.chatScopes !== undefined) {
    const scope = current.chatScopes?.find((item) => item.connectionId === connectionId);
    return scope?.allDepartments ? {} : { id: { in: scope?.departmentIds ?? [] } };
  }
  if (!(current.connectionIds ?? []).includes(connectionId)) return { id: { in: [] } };
  return current.chatDepartmentIds === null ? {} : { id: { in: current.chatDepartmentIds ?? [] } };
}
