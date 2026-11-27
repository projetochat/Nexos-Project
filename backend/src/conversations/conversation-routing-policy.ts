/** Pure routing decisions. Callers must resolve tenant-scoped eligibility and persist under a lock. */
export type RoutingMember = {
  id: string;
  tenantId: string;
  eligible: boolean;
  online: boolean;
  activeCount: number;
  vacation?: {
    start: number;
    end: number;
    substituteId: string | null;
    redirect: boolean;
    preserveSignature: boolean;
  };
};
export type RoutingMode = "free" | "sequential" | "availability" | "manual";
export type RoutingInput = {
  tenantId: string;
  now: number;
  mode: RoutingMode;
  onlineOnly: boolean;
  participants: string[];
  cursor: string | null;
  members: RoutingMember[];
  preferredId: string | null;
  allowSubstitution: boolean;
  current?: { started: boolean; assignedId: string | null };
};
export type RoutingDecision = {
  assigneeId: string | null;
  reason:
    | "preserved"
    | "preferred"
    | "substitution"
    | "waiting-preferred"
    | "sequential"
    | "availability"
    | "free"
    | "manual"
    | "waiting";
  signatureId: string | null;
  nextCursor: string | null;
};
export const vacationActive = (member: RoutingMember, now: number) =>
  !!member.vacation && now >= member.vacation.start && now <= member.vacation.end;
export function decideConversationRouting(input: RoutingInput): RoutingDecision {
  const member = (id: string | null) =>
    input.members.find((m) => m.id === id && m.tenantId === input.tenantId);
  const result = (
    assigneeId: string | null,
    reason: RoutingDecision["reason"],
    signatureId: string | null = null,
    nextCursor = input.cursor,
  ): RoutingDecision => ({ assigneeId, reason, signatureId, nextCursor });
  // Changing a contact rule must not seize an already started conversation with an owner.
  if (input.current?.started && input.current.assignedId)
    return result(input.current.assignedId, "preserved");
  if (input.preferredId) {
    const preferred = member(input.preferredId);
    if (!preferred?.eligible) return result(null, "waiting-preferred");
    if (vacationActive(preferred, input.now)) {
      const substitute = member(preferred.vacation!.substituteId);
      if (
        input.allowSubstitution &&
        preferred.vacation!.redirect &&
        substitute?.eligible &&
        substitute.id !== preferred.id &&
        !vacationActive(substitute, input.now) &&
        (!input.onlineOnly || substitute.online)
      )
        return result(
          substitute.id,
          "substitution",
          preferred.vacation!.preserveSignature ? preferred.id : null,
        );
      return result(null, "waiting-preferred");
    }
    // Offline preference never falls through into the department's round-robin.
    return preferred.online ? result(preferred.id, "preferred") : result(null, "waiting-preferred");
  }
  if (input.mode === "free" || input.mode === "manual") return result(null, input.mode);
  const eligible = input.participants
    .map(member)
    .filter(
      (m): m is RoutingMember =>
        !!m && m.eligible && !vacationActive(m, input.now) && (!input.onlineOnly || m.online),
    );
  const unique = [...new Map(eligible.map((m) => [m.id, m])).values()];
  if (!unique.length) return result(null, "waiting");
  if (input.mode === "availability") {
    const next = [...unique].sort(
      (a, b) =>
        a.activeCount - b.activeCount ||
        input.participants.indexOf(a.id) - input.participants.indexOf(b.id),
    )[0];
    return result(next.id, "availability");
  }
  const index = unique.findIndex((m) => m.id === input.cursor);
  const next = unique[(index + 1) % unique.length];
  return result(next.id, "sequential", null, next.id);
}
/** A saved conversation grant survives vacation expiry, not closure or current access revocation. */
export function coverageConversationOperators({
  tenantId,
  closed,
  preferredId,
  substituteId,
  members,
  reason,
}: {
  tenantId: string;
  reason: string;
  closed: boolean;
  preferredId: string;
  substituteId: string;
  members: RoutingMember[];
}) {
  if (closed || reason !== "substitution" || preferredId === substituteId) return [];
  return [...new Set([preferredId, substituteId])].filter((id) =>
    members.some((m) => m.id === id && m.tenantId === tenantId && m.eligible),
  );
}
