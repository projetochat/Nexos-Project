import { BadRequestException } from "@nestjs/common";
export type DashboardComponentConfiguration = {
  id: string;
  title: string;
  visible: boolean;
  visualization: "columns" | "bars" | "line" | "pie" | "donut" | "gauge" | "table" | "cards";
  columns: 1 | 2 | 3 | 4;
  dataSource: "records";
  groupBy: string;
  valueMode: "count" | "percentage";
  labelAngle?: number;
};
export function validateDashboardComponents(
  value: unknown,
  metrics: readonly string[],
): DashboardComponentConfiguration[] {
  const fail = () =>
    new BadRequestException(
      "Configuração de componentes inválida. Mantenha ao menos um componente visível.",
    );
  if (!Array.isArray(value) || !value.length || value.length > 50) throw fail();
  const ids = new Set<string>();
  const result = value.map((input) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw fail();
    const v = input as Record<string, unknown>;
    if (
      Object.keys(v).some(
        (k) =>
          ![
            "id",
            "title",
            "visible",
            "visualization",
            "columns",
            "dataSource",
            "groupBy",
            "valueMode",
            "labelAngle",
          ].includes(k),
      ) ||
      (v.labelAngle !== undefined &&
        (typeof v.labelAngle !== "number" ||
          !Number.isFinite(v.labelAngle) ||
          Math.abs(v.labelAngle) > 90)) ||
      typeof v.id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(v.id) ||
      ids.has(v.id) ||
      typeof v.title !== "string" ||
      !v.title.trim() ||
      v.title.length > 120 ||
      typeof v.visible !== "boolean" ||
      !["columns", "bars", "line", "pie", "donut", "gauge", "table", "cards"].includes(
        String(v.visualization),
      ) ||
      ![1, 2, 3, 4].includes(v.columns as number) ||
      v.dataSource !== "records" ||
      !metrics.includes(String(v.groupBy)) ||
      !["count", "percentage"].includes(String(v.valueMode))
    )
      throw fail();
    ids.add(v.id);
    return { ...v, title: v.title.trim() } as DashboardComponentConfiguration;
  });
  if (!result.some((v) => v.visible)) throw fail();
  return result;
}
