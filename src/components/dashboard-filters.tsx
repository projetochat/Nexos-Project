import { DateInput as DashboardDateInput } from "./trixus-library/date-input";
export { DateInput as DashboardDateInput } from "./trixus-library/date-input";
import { CustomerSearchSelect } from "@/components/customer-search-select";
import { FilterGrid } from "@/components/filter-grid";
import { selectableConnections } from "@/lib/connection-options";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays } from "lucide-react";
import {
  Button,
  Card,
  Input,
  InstanceFilterSelect,
  SearchInput,
  Select,
} from "@/components/ui-kit";
import { connectionsApi, crmApi, organizationApi, type OperationalPeriod } from "@/lib/trixus-api";
import {
  DASHBOARD_PERIOD_OPTIONS,
  datesForOperationalPeriod,
  type OperationalReportFilters,
} from "@/lib/operational-filters";
import { sortByOptionLabel } from "@/lib/sort-options";
import type { PlatformDashboardFilters } from "@/lib/platform-dashboard-api";
import {
  platformAvailableTenants,
  platformClientSelectionPatch,
  platformTenantSelectionPatch,
} from "@/lib/platform-dashboard-filters";

export function DashboardFiltersBar({
  value,
  onChange,
  showDepartment = true,
  showConversationType = false,
  showCustomer = true,
  customerLabel = "Cliente",
  showInstance = true,
  historicalInstances = false,
  extraFilters,
  extraFiltersApplied = false,
  closedByOptions,
  singleLine = false,
  search,
  onClear,
  className = "mb-3",
}: {
  value: OperationalReportFilters;
  onChange: (patch: Partial<OperationalReportFilters>) => void;
  showDepartment?: boolean;
  showConversationType?: boolean;
  showCustomer?: boolean;
  customerLabel?: string;
  showInstance?: boolean;
  historicalInstances?: boolean;
  extraFilters?: React.ReactNode;
  extraFiltersApplied?: boolean;
  closedByOptions?: Array<{ membershipId: string; name: string }>;
  singleLine?: boolean;
  search?: { value: string; onChange: (value: string) => void; placeholder: string };
  onClear?: () => void;
  className?: string;
}) {
  const { data: customers } = useQuery({
    queryKey: ["operations", "filters", "customers"],
    queryFn: () => crmApi.listCustomers({ pageSize: 100 }),
    enabled: showCustomer,
  });
  const { data: departments = [] } = useQuery({
    queryKey: ["operations", "filters", "departments"],
    queryFn: organizationApi.listChatDepartments,
    enabled: showDepartment,
  });
  const { data: connections = [], isSuccess: connectionsReady } = useQuery({
    queryKey: ["operations", "filters", "connections", historicalInstances],
    queryFn: historicalInstances
      ? connectionsApi.listHistoricalScope
      : connectionsApi.listChatScope,
    enabled: showInstance,
  });
  const sortedCustomers = React.useMemo(
    () => sortByOptionLabel(customers?.items ?? [], (customer) => customer.nome),
    [customers?.items],
  );
  const sortedDepartments = React.useMemo(
    () => sortByOptionLabel(departments, (department) => department.name),
    [departments],
  );
  const sortedConnections = React.useMemo(
    () =>
      sortByOptionLabel(
        historicalInstances ? connections : selectableConnections(connections),
        (connection) => connection.name,
      ),
    [connections, historicalInstances],
  );
  React.useEffect(() => {
    if (
      showInstance &&
      connectionsReady &&
      value.connectionId &&
      !connections.some((item) => item.id === value.connectionId)
    ) {
      onChange({ connectionId: undefined });
    }
  }, [showInstance, connectionsReady, connections, value.connectionId, onChange]);
  const automaticDates = datesForOperationalPeriod(value.period);
  const isCustom = value.period === "custom";
  const start = value.start ?? automaticDates.start;
  const end = value.end ?? automaticDates.end;
  const showClear = Boolean(
    onClear &&
    (extraFiltersApplied ||
      search?.value.trim() ||
      value.q?.trim() ||
      value.connectionId ||
      value.customerId ||
      value.departmentId ||
      value.closedByMembershipId ||
      (showConversationType && value.conversationType && value.conversationType !== "all") ||
      value.period !== "today"),
  );
  const gridClass = closedByOptions
    ? "xl:grid-cols-[repeat(4,minmax(0,1fr))]"
    : search && !showDepartment && showConversationType
      ? showClear
        ? "xl:grid-cols-[minmax(220px,2.5fr)_0.9fr_0.9fr_0.9fr_1fr_0.9fr_0.9fr_auto]"
        : "xl:grid-cols-[minmax(220px,2.5fr)_0.9fr_0.9fr_0.9fr_1fr_0.9fr_0.9fr]"
      : search && !showDepartment
        ? showClear
          ? "xl:grid-cols-[minmax(220px,3fr)_1fr_1fr_1.1fr_1fr_1fr_auto]"
          : "xl:grid-cols-[minmax(220px,3fr)_1fr_1fr_1.1fr_1fr_1fr]"
        : showClear
          ? "lg:grid-cols-[1.1fr_1.1fr_1.1fr_1.15fr_0.82fr_0.82fr_auto]"
          : "lg:grid-cols-[1.1fr_1.1fr_1.1fr_1.15fr_0.82fr_0.82fr]";

  return (
    <Card
      className={`p-4 ${singleLine ? "min-w-0 max-h-[50dvh] overflow-y-auto lg:max-h-none lg:overflow-y-visible" : ""} ${className}`}
    >
      <FilterGrid
        clearFilters={{ active: showClear, onClear: () => onClear?.() }}
        className={
          singleLine
            ? `grid min-w-0 w-full grid-cols-2 gap-3 lg:grid-flow-col lg:grid-rows-1 lg:auto-cols-[minmax(128px,1fr)] lg:overflow-x-auto lg:pb-1 ${search ? "lg:grid-cols-[minmax(220px,1.6fr)]" : "lg:grid-cols-none"}`
            : `grid grid-cols-2 gap-3 ${gridClass}`
        }
      >
        {search && (
          <FilterField
            label="Busca"
            className={singleLine ? "min-w-0" : "col-span-2 min-w-0 xl:col-span-1"}
          >
            <SearchInput {...search} />
          </FilterField>
        )}
        {showConversationType && (
          <FilterField label="Tipo">
            <Select
              value={value.conversationType ?? "all"}
              onChange={(event) =>
                onChange({
                  conversationType: event.target.value as "all" | "contacts" | "groups",
                })
              }
            >
              <option value="all">Todos</option>
              <option value="contacts">Contatos</option>
              <option value="groups">Grupos</option>
            </Select>
          </FilterField>
        )}
        {showInstance && (
          <FilterField label="Instância">
            <InstanceFilterSelect
              value={value.connectionId ?? ""}
              onChange={(connectionId) => onChange({ connectionId: connectionId || undefined })}
              options={sortedConnections.map((connection) => ({
                value: connection.id,
                label: connection.name,
                color: connection.color,
              }))}
            />
          </FilterField>
        )}
        {showCustomer && (
          <FilterField label={customerLabel}>
            <CustomerSearchSelect
              value={value.customerId ?? ""}
              onChange={(id) => onChange({ customerId: id || undefined })}
              options={sortedCustomers.map((customer) => ({
                id: customer.id,
                name: customer.nome,
              }))}
              allLabel="Todos"
            />
          </FilterField>
        )}
        {extraFilters}
        {closedByOptions && (
          <FilterField label="Encerrado por">
            <Select
              aria-label="Encerrado por"
              value={value.closedByMembershipId ?? ""}
              onChange={(event) =>
                onChange({ closedByMembershipId: event.target.value || undefined })
              }
            >
              <option value="">Todos</option>
              {value.closedByMembershipId &&
                !closedByOptions.some(
                  (option) => option.membershipId === value.closedByMembershipId,
                ) && <option value={value.closedByMembershipId}>Atendente selecionado</option>}
              {sortByOptionLabel(closedByOptions, (option) => option.name).map((option) => (
                <option key={option.membershipId} value={option.membershipId}>
                  {option.name}
                </option>
              ))}
            </Select>
          </FilterField>
        )}
        {showDepartment && (
          <FilterField label="Departamento">
            <Select
              value={value.departmentId ?? ""}
              onChange={(event) => onChange({ departmentId: event.target.value || undefined })}
            >
              <option value="">Todos</option>
              {sortedDepartments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </FilterField>
        )}
        <FilterField label="Período">
          <Select
            value={value.period}
            onChange={(event) => {
              const period = event.target.value as OperationalPeriod;
              const dates =
                period === "custom" ? { start, end } : datesForOperationalPeriod(period);
              onChange({ period, start: dates.start, end: dates.end });
            }}
          >
            {DASHBOARD_PERIOD_OPTIONS.map((period) => (
              <option key={period.value} value={period.value}>
                {period.label}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Dt. Inicial" className="min-w-0">
          <DashboardDateInput
            value={start}
            readOnly={!isCustom}
            onChange={(date) => onChange({ start: date })}
          />
        </FilterField>
        <FilterField label="Dt. Final" className="min-w-0">
          <DashboardDateInput
            value={end}
            readOnly={!isCustom}
            onChange={(date) => onChange({ end: date })}
          />
        </FilterField>
      </FilterGrid>
    </Card>
  );
}

export function PlatformDashboardFiltersBar({
  value,
  clients,
  tenants,
  onChange,
  onClear,
  className = "mb-3",
}: {
  value: PlatformDashboardFilters;
  clients: Array<{ id: string; name: string; tenantId: string | null }>;
  tenants: Array<{ id: string; name: string; clientId: string | null; clientName: string | null }>;
  onChange: (patch: Partial<PlatformDashboardFilters>) => void;
  onClear: () => void;
  className?: string;
}) {
  const automaticDates = datesForOperationalPeriod(value.period);
  const isCustom = value.period === "custom";
  const start = value.start ?? automaticDates.start;
  const end = value.end ?? automaticDates.end;
  const showClear = Boolean(value.clientId || value.tenantId || value.period !== "today");
  const sortedClients = React.useMemo(
    () => sortByOptionLabel(clients, (client) => client.name),
    [clients],
  );
  const sortedTenants = React.useMemo(
    () => sortByOptionLabel(tenants, (tenant) => tenant.name),
    [tenants],
  );
  const availableTenants = platformAvailableTenants(sortedTenants, value.clientId);

  return (
    <Card className={`p-4 ${className}`}>
      <FilterGrid
        clearFilters={{ active: showClear, onClear }}
        className={`grid grid-cols-2 gap-3 ${
          showClear
            ? "lg:grid-cols-[1.2fr_1.2fr_1.05fr_0.9fr_0.9fr_auto]"
            : "lg:grid-cols-[1.2fr_1.2fr_1.05fr_0.9fr_0.9fr]"
        }`}
      >
        <FilterField label="Cliente">
          <Select
            value={value.clientId ?? ""}
            onChange={(event) =>
              onChange(
                platformClientSelectionPatch(event.target.value, value.tenantId, sortedTenants),
              )
            }
          >
            <option value="">Todos</option>
            {sortedClients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Tenant">
          <Select
            value={value.tenantId ?? ""}
            onChange={(event) =>
              onChange(
                platformTenantSelectionPatch(event.target.value, value.clientId, sortedTenants),
              )
            }
          >
            <option value="">Todas</option>
            {availableTenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
                {tenant.clientName ? ` — ${tenant.clientName}` : " — Sem cliente"}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Período" className="col-span-2 lg:col-span-1">
          <Select
            value={value.period}
            onChange={(event) => {
              const period = event.target.value as OperationalPeriod;
              const dates =
                period === "custom" ? { start, end } : datesForOperationalPeriod(period);
              onChange({ period, start: dates.start, end: dates.end });
            }}
          >
            {DASHBOARD_PERIOD_OPTIONS.map((period) => (
              <option key={period.value} value={period.value}>
                {period.label}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Dt. Inicial" className="min-w-0">
          <DashboardDateInput
            value={start}
            readOnly={!isCustom}
            onChange={(date) => onChange({ start: date })}
          />
        </FilterField>
        <FilterField label="Dt. Final" className="min-w-0">
          <DashboardDateInput
            value={end}
            readOnly={!isCustom}
            onChange={(date) => onChange({ end: date })}
          />
        </FilterField>
      </FilterGrid>
    </Card>
  );
}

function useMobileViewport() {
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return isMobile;
}

function FilterField({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div data-filter-field className={className}>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}
