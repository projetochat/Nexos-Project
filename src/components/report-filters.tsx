import { CustomerSearchSelect } from "@/components/customer-search-select";
import { FilterGrid } from "@/components/filter-grid";
import { FilterPeriodDateFields } from "@/components/filter-period-date-fields";
import { datesForOperationalPeriod } from "@/lib/operational-filters";
import { ClearFiltersButton } from "@/components/clear-filters-button";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, SearchInput, Select } from "@/components/ui-kit";
import {
  crmApi,
  organizationApi,
  type ApiConversationStatus,
  type OperationalPeriod,
} from "@/lib/trixus-api";
import type { OperationalReportFilters } from "@/lib/operational-filters";
import { sortByOptionLabel } from "@/lib/sort-options";

const PERIOD_OPTIONS: { value: OperationalPeriod; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "7d", label: "Ultimos 7 dias" },
  { value: "30d", label: "Ultimos 30 dias" },
];

const STATUS_OPTIONS: { value: ApiConversationStatus; label: string }[] = [
  { value: "aberta", label: "Aberta" },
  { value: "em_andamento", label: "Em atendimento" },
  { value: "aguardando", label: "Aguardando" },
  { value: "fechada", label: "Fechada" },
];

export function ReportFiltersBar({
  value,
  onChange,
}: {
  value: OperationalReportFilters;
  onChange: (patch: Partial<OperationalReportFilters>) => void;
}) {
  const { data: customers } = useQuery({
    queryKey: ["operations", "filters", "customers"],
    queryFn: () => crmApi.listCustomers({ pageSize: 100 }),
  });
  const { data: departments = [] } = useQuery({
    queryKey: ["operations", "filters", "departments"],
    queryFn: organizationApi.listChatDepartments,
  });
  const sortedCustomers = React.useMemo(
    () => sortByOptionLabel(customers?.items ?? [], (customer) => customer.nome),
    [customers?.items],
  );
  const sortedDepartments = React.useMemo(
    () => sortByOptionLabel(departments, (department) => department.name),
    [departments],
  );

  return (
    <Card className="mb-3 p-4">
      <FilterGrid className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <div>
          <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted-foreground">
            Status
          </label>
          <Select
            value={value.status ?? ""}
            onChange={(e) =>
              onChange({ status: (e.target.value || undefined) as ApiConversationStatus })
            }
          >
            <option value="">Todos</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted-foreground">
            Cliente
          </label>
          <CustomerSearchSelect
            value={value.customerId ?? ""}
            onChange={(id) => onChange({ customerId: id || undefined })}
            options={sortedCustomers.map((customer) => ({ id: customer.id, name: customer.nome }))}
            allLabel="Todos"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted-foreground">
            Departamento
          </label>
          <Select
            value={value.departmentId ?? ""}
            onChange={(e) => onChange({ departmentId: e.target.value || undefined })}
          >
            <option value="">Todos</option>
            {sortedDepartments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="col-span-2 xl:col-span-1">
          <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted-foreground">
            Busca
          </label>
          <SearchInput
            ariaLabel="Busca"
            value={value.q ?? ""}
            onChange={(q) => onChange({ q: q || undefined })}
            placeholder="Protocolo, contato..."
          />
        </div>
        <FilterPeriodDateFields
          period={value.period}
          start={
            value.start ??
            (value.period === "custom" ? "" : datesForOperationalPeriod(value.period).start)
          }
          end={
            value.end ??
            (value.period === "custom" ? "" : datesForOperationalPeriod(value.period).end)
          }
          onChange={onChange}
        />
        {(value.q?.trim() ||
          value.status ||
          value.customerId ||
          value.departmentId ||
          value.period !== "today") && (
          <div className="flex items-end">
            <ClearFiltersButton
              onClick={() =>
                onChange({
                  q: undefined,
                  status: undefined,
                  customerId: undefined,
                  departmentId: undefined,
                  start: undefined,
                  end: undefined,
                  period: "today",
                })
              }
            />
          </div>
        )}
      </FilterGrid>
    </Card>
  );
}
