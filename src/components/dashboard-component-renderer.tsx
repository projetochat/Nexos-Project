import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { IndicatorCard } from "./indicator-card";
import { ChartNoAxesCombined } from "lucide-react";
import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/ui-kit";
import { useDashboardMaximized } from "@/components/dashboard-maximized-context";
import type {
  DashboardColumnCount,
  DashboardValueMode,
  DashboardVisualization,
} from "@/lib/dashboard-components";
import {
  DASHBOARD_CHART_MARGIN,
  DASHBOARD_CHART_TEXT_COLOR,
  dashboardCategoryAxisLayout,
  dashboardBarAxisLabelLines,
  dashboardColumnAxisLayout,
  dashboardColumnLabelGap,
  dashboardColumnAxisLabelLines,
  dashboardLabelWidth,
} from "@/lib/dashboard-chart-layout";
import {
  dashboardPieLegendItems,
  dashboardPieLegendValue,
  normalizeDashboardData,
  type DashboardVisualDatum,
} from "@/lib/dashboard-visual-data";
import { num } from "@/lib/format";

export type { DashboardVisualDatum } from "@/lib/dashboard-visual-data";

export function DashboardComponentRenderer({
  title,
  visualization,
  columns,
  valueMode,
  labelAngle = 0,
  autoLabelAngle = false,
  showLegendCounts = false,
  data,
  compact = false,
  fillAvailableHeight = false,
  indicatorColumns,
  preserveOrder = false,
  preserveAllItems = false,
  contactRanking = false,
  onDrillDown,
  drillDown,
  onDrillDownClose,
}: {
  title?: string;
  visualization: DashboardVisualization;
  columns: DashboardColumnCount;
  valueMode: DashboardValueMode;
  labelAngle?: number;
  autoLabelAngle?: boolean;
  showLegendCounts?: boolean;
  data: DashboardVisualDatum[];
  compact?: boolean;
  fillAvailableHeight?: boolean;
  indicatorColumns?: 2;
  preserveOrder?: boolean;
  preserveAllItems?: boolean;
  contactRanking?: boolean;
  /** Only supply when the source can resolve the exact segment with its current filters. */
  onDrillDown?: (datum: DashboardVisualDatum, context?: { maximized: boolean }) => void;
  drillDown?: React.ReactNode;
  onDrillDownClose?: () => void;
}) {
  const maximized = useDashboardMaximized();
  const drill = (datum: DashboardVisualDatum) => {
    if (visualization !== "cards" && visualization !== "line" && onDrillDown)
      onDrillDown(datum, { maximized });
  };
  const segmentInteraction = (datum: DashboardVisualDatum) =>
    visualization !== "cards" &&
    visualization !== "line" &&
    onDrillDown &&
    datum.id &&
    datum.total > 0
      ? {
          onClick: () => drill(datum),
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              drill(datum);
            }
          },
          role: "button" as const,
          tabIndex: 0,
          "aria-label": `Detalhar ${datum.nome}`,
          style: { cursor: "pointer" },
        }
      : {};

  const normalized = React.useMemo(
    () =>
      normalizeDashboardData(
        contactRanking ? data.slice(0, maximized ? 20 : 10) : data,
        valueMode,
        maximized && (visualization === "columns" || visualization === "bars") ? 4 : columns,
        visualization,
        preserveOrder,
        preserveAllItems,
      ),
    [
      columns,
      data,
      preserveAllItems,
      preserveOrder,
      valueMode,
      visualization,
      contactRanking,
      maximized,
    ],
  );
  const [tableSort, setTableSort] = React.useState<ColumnSortState>(null);
  const tableRows = sortTableRecords(normalized, tableSort, (item, field) =>
    field === "value"
      ? item.valor
      : field === "customer"
        ? item.cliente
        : field === "department"
          ? item.departamento
          : item.nome,
  );
  const height = compact ? 200 : 270;
  const valueSuffix = valueMode === "percentage" ? "%" : "";
  const barValueMarginRight = React.useMemo(() => {
    const longestValue = normalized.reduce(
      (length, item) => Math.max(length, formatValue(item.valor, valueSuffix).length),
      1,
    );
    return Math.min(72, Math.max(32, longestValue * 7 + 12));
  }, [normalized, valueSuffix]);
  const chartContainerRef = React.useRef<HTMLDivElement>(null);
  const tableHeaderRef = React.useRef<HTMLTableSectionElement>(null);
  const [tableHeaderHeight, setTableHeaderHeight] = React.useState(32);
  const [chartWidth, setChartWidth] = React.useState(0);
  const [viewportWidth, setViewportWidth] = React.useState(0);
  const columnLabelGap = dashboardColumnLabelGap(viewportWidth);
  const categoryAxisLayout = React.useMemo(
    () =>
      dashboardCategoryAxisLayout(
        normalized.map((item) => item.nome),
        chartWidth,
      ),
    [chartWidth, normalized],
  );
  const configuredLabelAngle = autoLabelAngle ? undefined : labelAngle;
  const columnAxisLayout = React.useMemo(() => {
    const layout = {
      ...dashboardColumnAxisLayout(
        normalized.map((item) => item.nome),
        chartWidth,
        configuredLabelAngle,
      ),
      ...(configuredLabelAngle === undefined
        ? {}
        : {
            angle: configuredLabelAngle,
            textAnchor:
              configuredLabelAngle < 0
                ? ("end" as const)
                : configuredLabelAngle > 0
                  ? ("start" as const)
                  : ("middle" as const),
            height:
              Math.ceil(
                Math.max(
                  0,
                  ...normalized.map((item) => {
                    const layout = dashboardColumnAxisLayout(
                      normalized.map((entry) => entry.nome),
                      chartWidth,
                      configuredLabelAngle,
                    );
                    const lines = dashboardColumnAxisLabelLines(item.nome, layout);
                    const radians = (Math.abs(configuredLabelAngle) * Math.PI) / 180;
                    const width =
                      (Math.max(0, ...lines.map((line) => dashboardLabelWidth(line))) *
                        layout.fontSize) /
                      10;
                    return (
                      width * Math.sin(radians) +
                      (Math.abs(configuredLabelAngle) >= 30 ? 1 : lines.length) *
                        layout.lineHeight *
                        Math.cos(radians)
                    );
                  }),
                ),
              ) + 4,
            marginBottom: 0,
          }),
    };
    return { ...layout, height: layout.height + columnLabelGap - 2, labelGap: columnLabelGap };
  }, [chartWidth, normalized, configuredLabelAngle, columnLabelGap]);

  React.useEffect(() => {
    const element = chartContainerRef.current;
    if (!element) return;

    const updateWidth = () => {
      setChartWidth(element.getBoundingClientRect().width);
      setViewportWidth(window.innerWidth);
    };
    updateWidth();
    window.addEventListener("resize", updateWidth);
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateWidth);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateWidth);
    };
  }, []);

  React.useEffect(() => {
    if (!contactRanking || visualization !== "table") return;
    const header = tableHeaderRef.current;
    if (!header) return;
    const measure = () => {
      const height = header.getBoundingClientRect().height;
      if (height > 0) setTableHeaderHeight(height);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [contactRanking, visualization, normalized.length]);

  React.useEffect(() => {
    if (!maximized && drillDown) onDrillDownClose?.();
  }, [maximized, drillDown, onDrillDownClose]);

  if (maximized && drillDown)
    return <Card className="flex h-full min-w-0 flex-col overflow-auto">{drillDown}</Card>;

  return (
    <Card
      className={`flex h-full min-w-0 flex-col !p-3 ${visualization === "cards" ? "dashboard-indicator-widget" : ""}`}
    >
      {title && (
        <p className="mb-3 text-xs uppercase tracking-widest text-muted-foreground">{title}</p>
      )}
      {onDrillDown &&
        visualization !== "cards" &&
        visualization !== "line" &&
        normalized.some((item) => item.id && item.total > 0) && (
          <div
            className="sr-only focus-within:not-sr-only focus-within:mb-2 focus-within:flex focus-within:flex-wrap focus-within:gap-2"
            aria-label="Detalhar segmentos"
          >
            {normalized
              .filter((item) => item.id && item.total > 0)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  onClick={() => drill(item)}
                >
                  {item.nome}
                </button>
              ))}
          </div>
        )}
      {normalized.length === 0 ? (
        <div className="flex min-h-52 flex-1 items-center justify-center text-xs text-muted-foreground">
          Sem dados para o período.
        </div>
      ) : (
        <div
          ref={chartContainerRef}
          className={`min-w-0 flex-1 ${fillAvailableHeight ? "min-h-0" : compact ? "min-h-[200px]" : "min-h-[270px]"} ${visualization === "table" && contactRanking ? "relative" : visualization === "columns" ? "" : maximized ? "flex items-center justify-center" : ""}`}
          data-testid={`dashboard-preview-${visualization}`}
          aria-label={`Visualização ${visualization}`}
        >
          {visualization === "columns" && (
            <ResponsiveContainer
              width="100%"
              height={compact && !fillAvailableHeight ? height : "100%"}
            >
              <BarChart
                data={normalized}
                margin={{
                  ...DASHBOARD_CHART_MARGIN,
                  top: 16,
                  bottom: columnAxisLayout.marginBottom,
                  left: columnAxisLayout.marginLeft,
                  right: columnAxisLayout.marginRight,
                }}
              >
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="nome"
                  stroke="var(--muted-foreground)"
                  tick={<DashboardColumnAxisTick layout={columnAxisLayout} />}
                  tickMargin={0}
                  fontSize={columnAxisLayout.fontSize}
                  interval={0}
                  height={columnAxisLayout.height}
                />
                <YAxis
                  stroke="var(--muted-foreground)"
                  tick={{ fill: DASHBOARD_CHART_TEXT_COLOR }}
                  fontSize={10}
                  allowDecimals={false}
                  width={36}
                  unit={valueSuffix}
                />
                <Tooltip content={<DashboardValueTooltip suffix={valueSuffix} />} />
                <Bar dataKey="valor" radius={[6, 6, 0, 0]}>
                  {normalized.map((item, index) => (
                    <Cell
                      key={`${item.nome}-${index}`}
                      fill={item.cor}
                      {...segmentInteraction(item)}
                    />
                  ))}
                  <LabelList
                    dataKey="valor"
                    content={(properties) => (
                      <DashboardBarValueLabel
                        {...(properties as DashboardBarValueLabelProperties)}
                        maxWidth={columnAxisLayout.slotWidth - 4}
                        orientation="column"
                        suffix={valueSuffix}
                      />
                    )}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}

          {visualization === "bars" && (
            <ResponsiveContainer
              width="100%"
              height={compact && !fillAvailableHeight ? height : "100%"}
            >
              <BarChart
                data={normalized}
                layout="vertical"
                margin={{
                  ...DASHBOARD_CHART_MARGIN,
                  right: barValueMarginRight,
                  left: 0,
                }}
              >
                <CartesianGrid stroke="var(--border)" horizontal={false} />
                <XAxis
                  type="number"
                  height={18}
                  domain={[0, (dataMax: number) => Math.max(1, dataMax)]}
                  stroke="var(--muted-foreground)"
                  tick={{ fill: DASHBOARD_CHART_TEXT_COLOR }}
                  fontSize={10}
                  allowDecimals={false}
                  unit={valueSuffix}
                />
                <YAxis
                  type="category"
                  dataKey="nome"
                  stroke="var(--muted-foreground)"
                  tick={
                    <DashboardBarAxisTick
                      maxWidth={Math.min(categoryAxisLayout.maxLabelWidth, 72)}
                      rowSlot={(height - 36) / Math.max(1, normalized.length)}
                      fontSize={Math.max(
                        9,
                        Math.min(10, (height - 36) / Math.max(1, normalized.length) - 1),
                      )}
                    />
                  }
                  tickMargin={0}
                  interval={0}
                  fontSize={10}
                  width={Math.min(categoryAxisLayout.width, 80)}
                />
                <Tooltip content={<DashboardValueTooltip suffix={valueSuffix} />} />
                <Bar dataKey="valor" radius={[0, 6, 6, 0]}>
                  {normalized.map((item, index) => (
                    <Cell
                      key={`${item.nome}-${index}`}
                      fill={item.cor}
                      {...segmentInteraction(item)}
                    />
                  ))}
                  <LabelList
                    dataKey="valor"
                    content={(properties) => (
                      <DashboardBarValueLabel
                        {...(properties as DashboardBarValueLabelProperties)}
                        maxWidth={barValueMarginRight - 6}
                        maxFontSize={Math.max(
                          9,
                          Math.min(11, (height - 36) / Math.max(1, normalized.length) - 1),
                        )}
                        orientation="bar"
                        suffix={valueSuffix}
                      />
                    )}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}

          {visualization === "line" && (
            <ResponsiveContainer
              width="100%"
              height={maximized ? "70%" : compact && !fillAvailableHeight ? height : "100%"}
            >
              <LineChart data={normalized} margin={DASHBOARD_CHART_MARGIN}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="nome"
                  angle={labelAngle}
                  textAnchor={labelAngle && labelAngle < 0 ? "end" : "middle"}
                  height={labelAngle ? 75 : 30}
                  stroke="var(--muted-foreground)"
                  tick={{ fill: DASHBOARD_CHART_TEXT_COLOR }}
                  fontSize={10}
                />
                <YAxis
                  stroke="var(--muted-foreground)"
                  tick={{ fill: DASHBOARD_CHART_TEXT_COLOR }}
                  fontSize={10}
                  allowDecimals={false}
                  unit={valueSuffix}
                />
                <Tooltip content={<DashboardValueTooltip suffix={valueSuffix} />} />
                <Line
                  type="monotone"
                  dataKey="valor"
                  name="Valor"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}

          {(visualization === "pie" || visualization === "donut") && (
            <div
              className={`w-full min-w-0 items-center gap-2 ${!compact && !maximized ? "h-full grid grid-rows-[minmax(0,1fr)_auto]" : ""} ${
                columns > 1
                  ? "grid sm:grid-cols-[minmax(0,1fr)_minmax(9rem,0.7fr)] sm:grid-rows-1"
                  : !compact && !maximized
                    ? ""
                    : "flex flex-col"
              }`}
              style={{ minHeight: fillAvailableHeight ? 0 : height }}
            >
              <div
                className={`min-h-0 min-w-0 self-stretch ${maximized ? "h-[clamp(22rem,58dvh,42rem)]" : ""}`}
              >
                <ResponsiveContainer width="100%" height={maximized || !compact ? "100%" : height}>
                  <PieChart>
                    <Tooltip content={<DashboardValueTooltip suffix={valueSuffix} />} />
                    <Pie
                      data={normalized}
                      dataKey="valor"
                      nameKey="nome"
                      innerRadius={visualization === "donut" ? "48%" : 0}
                      outerRadius="94%"
                      paddingAngle={2}
                      labelLine={false}
                      label={(properties) => (
                        <DashboardPieSliceLabel
                          {...(properties as DashboardPieSliceLabelProperties)}
                          suffix={valueSuffix}
                        />
                      )}
                    >
                      {normalized.map((item, index) => (
                        <Cell
                          key={`${item.nome}-${index}`}
                          fill={item.cor}
                          {...segmentInteraction(item)}
                        />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <DashboardPieLegend
                data={normalized}
                showCounts={showLegendCounts}
                besideChart={columns > 1}
                centered={maximized}
                onDrillDown={onDrillDown ? drill : undefined}
              />
            </div>
          )}

          {visualization === "gauge" && (
            <DashboardGauge
              data={normalized}
              height={maximized ? "clamp(22rem,62dvh,44rem)" : compact ? height : "100%"}
            />
          )}

          {visualization === "table" && (
            <div
              className={`w-full overflow-auto rounded-lg border border-border ${contactRanking ? "absolute inset-0" : maximized ? "max-h-[72dvh]" : compact ? "max-h-[270px]" : "h-full"}`}
              style={
                contactRanking
                  ? {
                      backgroundImage: `linear-gradient(to bottom, var(--surface-2) 0px, var(--surface-2) ${tableHeaderHeight}px, transparent ${tableHeaderHeight}px)`,
                    }
                  : undefined
              }
            >
              <table
                className={`w-full text-left text-xs ${!compact ? "h-full" : ""} ${contactRanking ? "table-fixed" : ""}`}
              >
                {contactRanking && (
                  <colgroup>
                    <col />
                    <col />
                    <col style={{ width: "3.5rem" }} />
                  </colgroup>
                )}
                <thead
                  ref={tableHeaderRef}
                  className="sticky top-0 bg-surface-2 text-muted-foreground"
                >
                  <tr>
                    <th
                      aria-sort={
                        tableSort?.field === "name"
                          ? tableSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-3 py-2 font-medium"
                    >
                      <ColumnSortButton
                        label={contactRanking ? "Nome contato" : "Categoria"}
                        direction={tableSort?.field === "name" ? tableSort.direction : undefined}
                        onClick={() => setTableSort((previous) => nextColumnSort(previous, "name"))}
                      />
                    </th>
                    {contactRanking && (
                      <>
                        <th
                          aria-sort={
                            tableSort?.field === "customer"
                              ? tableSort.direction === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-3 py-2 font-medium"
                        >
                          <ColumnSortButton
                            label="Cliente"
                            direction={
                              tableSort?.field === "customer" ? tableSort.direction : undefined
                            }
                            onClick={() =>
                              setTableSort((previous) => nextColumnSort(previous, "customer"))
                            }
                          />
                        </th>
                      </>
                    )}
                    <th
                      aria-sort={
                        tableSort?.field === "value"
                          ? tableSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-3 py-2 text-right font-medium"
                    >
                      <ColumnSortButton
                        label={contactRanking ? "Qtd." : "Valor"}
                        direction={tableSort?.field === "value" ? tableSort.direction : undefined}
                        onClick={() =>
                          setTableSort((previous) => nextColumnSort(previous, "value"))
                        }
                      />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {tableRows.map((item) => (
                    <tr key={item.id ?? item.nome}>
                      <td
                        className="break-words px-3 py-2"
                        title={contactRanking ? item.nome : undefined}
                      >
                        <span
                          className="mr-2 inline-block h-2 w-2 rounded-full"
                          style={{ background: item.cor }}
                        />
                        {onDrillDown && item.id && item.total > 0 ? (
                          <button
                            type="button"
                            className="text-left hover:text-primary focus-visible:outline focus-visible:outline-primary"
                            onClick={() => drill(item)}
                            aria-label={`Detalhar ${item.nome}`}
                          >
                            {contactRanking
                              ? item.nome.trim().split(/\s+/).slice(0, 2).join(" ")
                              : item.nome}
                          </button>
                        ) : contactRanking ? (
                          item.nome.trim().split(/\s+/).slice(0, 2).join(" ")
                        ) : (
                          item.nome
                        )}
                      </td>
                      {contactRanking && (
                        <>
                          <td className="break-words px-3 py-2">{item.cliente || "Sem cliente"}</td>
                        </>
                      )}
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {formatValue(item.valor, valueSuffix)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {visualization === "cards" && (
            <div
              data-card-grid
              className={`grid h-full w-full gap-3 ${indicatorColumns === 2 ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"}`}
            >
              {normalized.map((item) => (
                <IndicatorCard
                  key={item.nome}
                  label={item.nome}
                  value={formatValue(item.valor, valueSuffix)}
                  icon={<ChartNoAxesCombined style={{ color: item.cor }} />}
                  iconClassName="bg-info/15"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function DashboardPieLegend({
  data,
  besideChart,
  showCounts,
  centered,
  onDrillDown,
}: {
  data: Array<DashboardVisualDatum & { valor: number; cor: string }>;
  besideChart: boolean;
  showCounts: boolean;
  centered: boolean;
  onDrillDown?: (datum: DashboardVisualDatum) => void;
}) {
  const items = dashboardPieLegendItems(data);

  return (
    <ul
      className={
        showCounts
          ? "grid w-full min-w-0 shrink-0 grid-flow-col grid-cols-3 grid-rows-2 gap-x-3 gap-y-2 text-xs"
          : centered
            ? "mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-wrap justify-center gap-x-6 gap-y-2 text-xs"
            : `grid w-full min-w-0 shrink-0 grid-cols-2 gap-x-3 gap-y-2 text-xs ${besideChart ? "sm:grid-cols-1" : ""}`
      }
      aria-label="Legenda do gráfico"
    >
      {items.map((item) => {
        return (
          <li key={item.nome} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-2">
            <span
              className="mt-1 h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: item.cor }}
              aria-hidden="true"
            />
            {onDrillDown && item.id && item.total > 0 ? (
              <button
                type="button"
                className="truncate text-left text-muted-foreground hover:text-primary focus-visible:outline focus-visible:outline-primary"
                title={item.nome}
                onClick={() => onDrillDown(item)}
              >
                {item.nome}
                {showCounts ? ` (${dashboardPieLegendValue(item, "count")})` : ""}
              </button>
            ) : (
              <span className="truncate text-muted-foreground" title={item.nome}>
                {item.nome}
                {showCounts ? ` (${dashboardPieLegendValue(item, "count")})` : ""}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type DashboardBarValueLabelProperties = {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: number | string;
};

function DashboardBarValueLabel({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  value = 0,
  suffix,
  orientation,
  maxWidth,
  maxFontSize = 11,
}: DashboardBarValueLabelProperties & {
  suffix: string;
  orientation: "column" | "bar";
  maxWidth?: number;
  maxFontSize?: number;
}) {
  const numericX = Number(x);
  const numericY = Number(y);
  const numericWidth = Number(width);
  const numericHeight = Number(height);
  const numericValue = Number(value);
  if (![numericX, numericY, numericWidth, numericHeight, numericValue].every(Number.isFinite)) {
    return null;
  }

  const label = formatValue(numericValue, suffix);
  const fontSize = Math.max(
    9,
    Math.min(maxFontSize, ((maxWidth ?? Infinity) / Math.max(1, dashboardLabelWidth(label))) * 10),
  );
  const isColumn = orientation === "column";
  return (
    <text
      x={isColumn ? numericX + numericWidth / 2 : numericX + numericWidth + 6}
      y={isColumn ? numericY - 7 : numericY + numericHeight / 2}
      fill="var(--foreground)"
      textAnchor={isColumn ? "middle" : "start"}
      dominantBaseline="central"
      fontSize={fontSize}
      fontWeight={700}
      className="pointer-events-none"
    >
      {label}
    </text>
  );
}

type DashboardPieSliceLabelProperties = {
  cx?: number;
  cy?: number;
  midAngle?: number;
  innerRadius?: number;
  outerRadius?: number;
  percent?: number;
  value?: number;
};

function DashboardPieSliceLabel({
  cx = 0,
  cy = 0,
  midAngle = 0,
  innerRadius = 0,
  outerRadius = 0,
  percent = 0,
  value = 0,
  suffix,
}: DashboardPieSliceLabelProperties & { suffix: string }) {
  if (percent < 0.055) return null;
  const radius = innerRadius + (outerRadius - innerRadius) * 0.55;
  const radians = (-midAngle * Math.PI) / 180;
  const x = cx + radius * Math.cos(radians);
  const y = cy + radius * Math.sin(radians);
  const fontSize = percent < 0.09 ? 9 : percent < 0.15 ? 10 : 12;

  return (
    <text
      x={x}
      y={y}
      fill="#ffffff"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={fontSize}
      fontWeight={700}
      className="pointer-events-none"
    >
      {formatValue(value, suffix)}
    </text>
  );
}

function DashboardGauge({
  data,
  height,
}: {
  data: Array<DashboardVisualDatum & { valor: number; cor: string }>;
  height: number | string;
}) {
  const first = data[0];
  const total = data.reduce((sum, item) => sum + Math.max(0, item.valor), 0);
  const percentage =
    total > 0 ? Math.min(100, Math.round((Math.max(0, first.valor) / total) * 100)) : 0;
  const chart = [
    { nome: first.nome, valor: percentage, cor: first.cor },
    { nome: "Restante", valor: 100 - percentage, cor: "var(--surface-3)" },
  ];
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={chart}
            dataKey="valor"
            startAngle={180}
            endAngle={0}
            innerRadius="58%"
            outerRadius="82%"
            cx="50%"
            cy="72%"
          >
            {chart.map((item) => (
              <Cell key={item.nome} fill={item.cor} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 bottom-[18%] text-center">
        <p className="font-mono text-3xl font-semibold text-foreground">{percentage}%</p>
        <p className="mt-1 text-xs text-muted-foreground">{first.nome}</p>
      </div>
    </div>
  );
}

function DashboardValueTooltip({
  active,
  payload,
  suffix,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { nome?: string; valor?: number } }>;
  suffix: string;
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-card">
      <p className="font-medium">{item.nome}</p>
      <p className="mt-1 font-mono">{formatValue(item.valor ?? 0, suffix)}</p>
    </div>
  );
}

function formatValue(value: number, suffix: string) {
  return suffix
    ? `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value)}${suffix}`
    : num(value);
}

type DashboardColumnAxisTickProperties = {
  x?: number;
  y?: number;
  payload?: { value?: unknown };
  layout: Omit<ReturnType<typeof dashboardColumnAxisLayout>, "textAnchor"> & {
    textAnchor: "start" | "middle" | "end";
    labelGap?: number;
  };
};

export function DashboardColumnAxisTick({
  x = 0,
  y = 0,
  payload,
  layout,
}: DashboardColumnAxisTickProperties) {
  const label = String(payload?.value ?? "");
  const lines = dashboardColumnAxisLabelLines(label, layout);
  const radians = (layout.angle * Math.PI) / 180;
  const alignWordsToAxis = Math.abs(layout.angle) >= 30;
  // Project each word's endpoint onto the same line parallel to the category axis.
  const endpointOffset = alignWordsToAxis
    ? ((lines.length - 1) * layout.lineHeight) / (2 * Math.sin(radians))
    : layout.angle
      ? ((lines.length - 1) * layout.lineHeight * Math.sin(radians)) / 2
      : 0;
  return (
    <g transform={`translate(${x + endpointOffset},${y + (layout.labelGap ?? 2)})`}>
      <text
        fill={DASHBOARD_CHART_TEXT_COLOR}
        fontSize={layout.fontSize}
        textAnchor={layout.textAnchor}
        transform={layout.angle ? `rotate(${layout.angle})` : undefined}
        dominantBaseline="hanging"
        aria-label={label}
      >
        <title>{label}</title>
        {lines.map((line, index) => (
          <tspan
            key={index}
            x={alignWordsToAxis ? (-index * layout.lineHeight) / Math.tan(radians) : 0}
            dy={index === 0 ? 0 : layout.lineHeight}
          >
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

function DashboardBarAxisTick({
  x = 0,
  y = 0,
  payload,
  maxWidth,
  fontSize = 10,
  rowSlot,
}: {
  x?: number;
  y?: number;
  payload?: { value?: unknown };
  maxWidth: number;
  fontSize?: number;
  rowSlot: number;
}) {
  const label = String(payload?.value ?? "");
  const lines = dashboardBarAxisLabelLines(label, maxWidth, rowSlot, fontSize);
  const lineHeight = fontSize * 1.3;
  return (
    <text
      x={x}
      y={y}
      dominantBaseline="central"
      textAnchor="end"
      fill={DASHBOARD_CHART_TEXT_COLOR}
      fontSize={fontSize}
      aria-label={label}
    >
      <title>{label}</title>
      {lines.map((line, index) => (
        <tspan
          key={index}
          x={x}
          dy={index === 0 ? (-(lines.length - 1) * lineHeight) / 2 : lineHeight}
        >
          {line}
        </tspan>
      ))}
    </text>
  );
}
