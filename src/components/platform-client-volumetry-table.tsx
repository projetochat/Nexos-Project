import * as React from "react";
import { ArrowUp, ArrowDown, Database, LogIn, Users, Wifi } from "lucide-react";
import { Card } from "@/components/ui-kit";
import type {
  PlatformClientVolumetryCounts,
  PlatformClientVolumetryRow,
  PlatformLoginAggregation,
  PlatformLoginEnvironments,
} from "@/lib/platform-dashboard-api";

type Metric = keyof PlatformClientVolumetryCounts;
type SortKey = "clientName" | Metric;

const columns: Array<{
  key: Metric;
  label: string;
  labelLines?: readonly [string, string];
  iconClassName: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "logins",
    label: "Logins",
    iconClassName: "text-lime-600 dark:text-lime-400",
    icon: LogIn,
  },
  {
    key: "instances",
    label: "Instâncias",
    iconClassName: "text-emerald-600 dark:text-emerald-400",
    icon: Wifi,
  },
  {
    key: "attendants",
    label: "Atendentes",
    iconClassName: "text-violet-600 dark:text-violet-400",
    icon: Users,
  },
  {
    key: "customFields",
    label: "Campos Adicionais",
    labelLines: ["Campos", "Adicionais"],
    iconClassName: "text-sky-600 dark:text-sky-400",
    icon: Database,
  },
];

export function PlatformClientVolumetryTable({
  title,
  rows,
  totals,
  loginAggregation,
  onMetricSelect,
  entityLabel = "Cliente",
}: {
  title: string;
  rows: PlatformClientVolumetryRow[];
  totals: PlatformClientVolumetryCounts & { loginEnvironments?: PlatformLoginEnvironments | null };
  loginAggregation?: PlatformLoginAggregation;
  onMetricSelect?: (row: PlatformClientVolumetryRow, metric: Metric, label: string) => void;
  entityLabel?: string;
}) {
  const aggregationStatus = loginAggregation?.status ?? "disabled";
  const loginsUnavailable =
    aggregationStatus === "unavailable" || aggregationStatus === "ambiguous";
  const [selectedSort, setSort] = React.useState<{
    key: SortKey;
    direction: "asc" | "desc";
  } | null>(null);
  const sort = React.useMemo(
    () => selectedSort ?? { key: "clientName" as const, direction: "asc" as const },
    [selectedSort],
  );
  const sortedRows = React.useMemo(
    () =>
      [...rows].sort((left, right) => {
        const byName =
          left.clientName.localeCompare(right.clientName, "pt-BR") ||
          (left.clientId ?? "").localeCompare(right.clientId ?? "");
        if (sort.key === "logins") {
          const leftValue = loginsUnavailable ? null : left.logins;
          const rightValue = loginsUnavailable ? null : right.logins;
          if (leftValue == null || rightValue == null) {
            if (leftValue == null && rightValue != null) return 1;
            if (rightValue == null && leftValue != null) return -1;
            return byName;
          }
        }
        const comparison =
          sort.key === "clientName"
            ? left.clientName.localeCompare(right.clientName, "pt-BR")
            : (left[sort.key] ?? 0) - (right[sort.key] ?? 0);
        return comparison ? (sort.direction === "asc" ? comparison : -comparison) : byName;
      }),
    [rows, sort, loginsUnavailable],
  );
  const toggleSort = (key: SortKey) =>
    setSort((current) =>
      current?.key !== key
        ? { key, direction: "asc" }
        : current.direction === "asc"
          ? { key, direction: "desc" }
          : null,
    );

  return (
    <Card className="platform-client-volumetry h-full min-w-0 overflow-hidden !p-3" padding={false}>
      <div>
        <p className="mb-3 text-xs uppercase tracking-widest text-muted-foreground">{title}</p>
      </div>
      {(aggregationStatus === "unavailable" || aggregationStatus === "ambiguous") && (
        <p className="pb-3 text-xs text-muted-foreground">
          {aggregationStatus === "unavailable"
            ? "Contagem de logins indisponível: não foi possível consultar todos os ambientes. Os demais indicadores permanecem disponíveis."
            : "Contagem de logins indisponível: há divergência na identificação dos clientes entre os ambientes. Os demais indicadores permanecem disponíveis."}
        </p>
      )}
      <div
        className="min-w-0 overflow-hidden rounded-lg border border-border"
        aria-label={`${title}: dados por cliente`}
      >
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="bg-surface-2 text-muted-foreground">
            <tr>
              <SortableHeader
                label={entityLabel}
                sortDirection={
                  selectedSort?.key === "clientName" ? selectedSort.direction : undefined
                }
                onClick={() => toggleSort("clientName")}
              />
              {columns.map(({ key, label, labelLines, iconClassName, icon: Icon }) => (
                <SortableHeader
                  key={key}
                  label={label}
                  labelLines={labelLines}
                  icon={Icon}
                  iconClassName={iconClassName}
                  numeric
                  sortDirection={selectedSort?.key === key ? selectedSort.direction : undefined}
                  onClick={() => toggleSort(key)}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <tr key={row.clientId ?? "without-client"} className="border-t border-border">
                <td className="break-words pl-3 pr-2 py-2 font-medium [overflow-wrap:anywhere]">
                  {row.clientName}
                </td>
                {columns.map(({ key, label }) => {
                  const enabled =
                    !!onMetricSelect &&
                    (row[key] ?? 0) > 0 &&
                    !(key === "logins" && loginsUnavailable);
                  const content =
                    key === "logins" ? (
                      <LoginCount
                        value={row.logins}
                        environments={row.loginEnvironments}
                        status={aggregationStatus}
                        focusable={!enabled}
                      />
                    ) : (
                      (row[key] ?? 0).toLocaleString("pt-BR")
                    );
                  return (
                    <td
                      key={key}
                      className="break-all px-1 py-2 text-center font-mono tabular-nums"
                    >
                      {enabled ? (
                        <button
                          type="button"
                          className="hover:text-primary focus-visible:outline focus-visible:outline-primary"
                          onClick={() => onMetricSelect!(row, key, label)}
                        >
                          <span className="sr-only">
                            {"Detalhar "}
                            {label}
                            {" de "}
                            {row.clientName}
                            {": "}
                          </span>
                          {content}
                        </button>
                      ) : (
                        content
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {!sortedRows.length && (
              <tr className="border-t border-border">
                <td
                  colSpan={columns.length + 1}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  Nenhum cliente encontrado para os filtros selecionados.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t border-border bg-primary/5 font-semibold">
            <tr>
              <td className="px-3 py-2">Total</td>
              {columns.map(({ key }) => (
                <td key={key} className="break-all px-1 py-2 text-center font-mono tabular-nums">
                  {key === "logins" ? (
                    <LoginCount
                      value={totals.logins}
                      environments={totals.loginEnvironments}
                      status={aggregationStatus}
                    />
                  ) : (
                    (totals[key] ?? 0).toLocaleString("pt-BR")
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}

function LoginCount({
  value,
  environments,
  status,
  focusable = true,
}: {
  focusable?: boolean;
  value: number | null;
  environments?: PlatformLoginEnvironments | null;
  status: PlatformLoginAggregation["status"];
}) {
  if (value == null || status === "unavailable" || status === "ambiguous")
    return <span className="font-sans text-muted-foreground">Indisponível</span>;
  const number = value.toLocaleString("pt-BR");
  const detail =
    status === "available" && environments
      ? `Localhost: ${environments.local.toLocaleString("pt-BR")} · HML: ${environments.homologation.toLocaleString("pt-BR")} · Produção: ${environments.production.toLocaleString("pt-BR")}`
      : status === "available"
        ? "Detalhamento por ambiente indisponível."
        : "Logins registrados somente neste ambiente.";
  return (
    <span
      title={detail}
      aria-label={`Logins: ${number}. ${detail}`}
      tabIndex={focusable ? 0 : undefined}
    >
      {number}
    </span>
  );
}

function SortableHeader({
  label,
  labelLines,
  icon: Icon,
  iconClassName,
  numeric = false,
  sortDirection,
  onClick,
}: {
  label: string;
  labelLines?: readonly [string, string];
  icon?: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  numeric?: boolean;
  sortDirection?: "asc" | "desc";
  onClick: () => void;
}) {
  return (
    <th
      className={`py-2 ${numeric ? "px-1 text-center" : "w-[30%] pl-3 pr-2 text-left"}`}
      scope="col"
      aria-sort={
        sortDirection === "asc" ? "ascending" : sortDirection === "desc" ? "descending" : "none"
      }
    >
      <button
        type="button"
        className={`relative inline-flex max-w-full whitespace-normal break-words [overflow-wrap:anywhere] font-medium leading-tight ${Icon ? "flex-col items-center gap-0.5" : "items-center gap-1"} ${numeric ? "w-full justify-center" : ""}`}
        onClick={onClick}
        aria-label={`Ordenar por ${label}`}
      >
        {Icon ? (
          <span className="flex items-center justify-center gap-1" data-header-icon-row aria-hidden>
            <Icon className={`h-[17px] w-[17px] shrink-0 ${iconClassName ?? ""}`} />
          </span>
        ) : null}
        {labelLines ? (
          <span className="flex flex-col text-center" data-header-label>
            <span>{labelLines[0]}</span> <span>{labelLines[1]}</span>
          </span>
        ) : (
          <span data-header-label>{label}</span>
        )}
        {sortDirection && (
          <span
            aria-hidden="true"
            className="absolute left-full top-1/2 ml-0.5 h-3 w-3 -translate-y-1/2"
          >
            {sortDirection === "asc" ? (
              <ArrowUp className="h-3 w-3" />
            ) : (
              <ArrowDown className="h-3 w-3" />
            )}
          </span>
        )}
      </button>
    </th>
  );
}
