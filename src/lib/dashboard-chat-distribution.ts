import type { DashboardVisualDatum } from "./dashboard-visual-data";

/** Chat tab order and colors belong to the BI, independently of queue controls. */
export const CHAT_DISTRIBUTION_GROUPS = [
  { id: "ativas", nome: "Ativas", cor: "#16a34a" },
  { id: "standby", nome: "Stand By", cor: "#eab308" },
  { id: "fila", nome: "Fila", cor: "#3b82f6" },
  { id: "leads", nome: "Leads", cor: "#ef4444" },
  { id: "fechadas", nome: "Fechadas", cor: "#1e40af" },
] as const;

export function chatDistributionData(
  counts: Partial<Record<(typeof CHAT_DISTRIBUTION_GROUPS)[number]["id"], number>>,
): DashboardVisualDatum[] {
  return CHAT_DISTRIBUTION_GROUPS.map((group) => ({
    ...group,
    total: Math.max(0, counts[group.id] ?? 0),
  }));
}
