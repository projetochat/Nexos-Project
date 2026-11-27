/** Call inside the configuration transaction after resolving current tenant memberships. */
export type RoutingConfigurationMember = {
  id: string;
  tenantId: string;
  active: boolean;
  departmentIds: readonly string[];
};

export function validateRoutingParticipants(
  tenantId: string,
  departmentId: string,
  ids: readonly string[],
  members: readonly RoutingConfigurationMember[],
): void {
  if (new Set(ids).size !== ids.length) throw new Error("Atendentes repetidos na fila.");
  for (const id of ids) {
    const member = members.find((item) => item.id === id && item.tenantId === tenantId);
    if (!member?.active || !member.departmentIds.includes(departmentId)) {
      throw new Error("Selecione atendentes ativos vinculados ao departamento desta empresa.");
    }
  }
}

export function validateVacationCoverage(
  tenantId: string,
  membershipId: string,
  plan: {
    enabled: boolean;
    startsAt: number;
    endsAt: number;
    substituteMembershipId: string | null;
  },
  members: readonly RoutingConfigurationMember[],
): void {
  if (!plan.enabled) return;
  if (
    !Number.isFinite(plan.startsAt) ||
    !Number.isFinite(plan.endsAt) ||
    plan.startsAt > plan.endsAt
  ) {
    throw new Error("Informe um período de férias válido.");
  }
  const owner = members.find((item) => item.id === membershipId && item.tenantId === tenantId);
  const substitute = members.find(
    (item) => item.id === plan.substituteMembershipId && item.tenantId === tenantId,
  );
  if (!owner?.active || !substitute?.active || substitute.id === owner.id) {
    throw new Error("Selecione outro atendente ativo desta empresa como suplente.");
  }
}
