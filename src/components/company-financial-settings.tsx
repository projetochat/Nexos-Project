import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, CreditCard } from "lucide-react";
import { Badge, Card, Field, SearchInput, Select } from "@/components/ui-kit";
import { ClearFiltersButton } from "@/components/clear-filters-button";
import { organizationApi, type ApiFinancialPayment } from "@/lib/trixus-api";

export function FinanceiroSettings() {
  const [search, setSearch] = React.useState("");
  const [period, setPeriod] = React.useState("all");
  const hasFilters = Boolean(search.trim() || period !== "all");
  const clearFilters = () => {
    setSearch("");
    setPeriod("all");
  };
  const {
    data: payments = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["trixus", "financial-payments"],
    queryFn: organizationApi.listFinancialPayments,
  });
  const periods = React.useMemo(
    () => Array.from(new Set(payments.map((payment) => payment.referenceAt.slice(0, 7)))),
    [payments],
  );
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const records = React.useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return sortTableRecords(
      payments.filter((record) => {
        const matchesSearch =
          !normalizedSearch ||
          [
            record.paymentId,
            record.subscriptionId,
            record.service,
            formatReference(record.referenceAt),
            invoiceStatusLabel(record.status),
          ].some((value) => searchTextMatches(value.toLowerCase(), normalizedSearch));
        const matchesPeriod = period === "all" || record.referenceAt.startsWith(period);
        return matchesSearch && matchesPeriod;
      }),
      columnSort,
      (record, field) =>
        field === "status"
          ? invoiceStatusLabel(record.status)
          : record[field as keyof ApiFinancialPayment],
    );
  }, [payments, period, search, columnSort]);

  return (
    <Card className="overflow-hidden" padding={false}>
      <div className="flex items-center gap-3 border-b border-border px-4 py-4 sm:px-6">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <CreditCard className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Financeiro</h2>
          <p className="text-sm text-muted-foreground">
            Histórico de mensalidades e pagamentos da sua empresa.
          </p>
        </div>
      </div>

      <div className="space-y-3 p-4 sm:p-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,1fr)_220px_auto]">
          <div className="col-span-2 md:col-span-1">
            <Field label="Busca">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Pesquisar por serviço, ID, referência ou status..."
              />
            </Field>
          </div>
          <div className="col-span-2 md:col-span-1">
            <Field label="Período">
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Select
                  value={period}
                  onChange={(event) => setPeriod(event.target.value)}
                  className="pl-9"
                >
                  <option value="all">Todos os períodos</option>
                  {periods.map((item) => (
                    <option key={item} value={item}>
                      {formatReference(`${item}-01T00:00:00.000Z`)}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
          </div>
          {hasFilters && (
            <div className="flex items-end">
              <ClearFiltersButton onClick={clearFilters} />
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-surface-1 text-xs text-muted-foreground">
              <tr>
                <th
                  aria-sort={
                    columnSort?.field === "paymentId"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-left font-semibold"
                >
                  <ColumnSortButton
                    label="ID do pagamento"
                    direction={columnSort?.field === "paymentId" ? columnSort.direction : undefined}
                    onClick={() =>
                      setColumnSort((previous) => nextColumnSort(previous, "paymentId"))
                    }
                  />
                </th>
                <th
                  aria-sort={
                    columnSort?.field === "subscriptionId"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-left font-semibold"
                >
                  <ColumnSortButton
                    label="ID da assinatura"
                    direction={
                      columnSort?.field === "subscriptionId" ? columnSort.direction : undefined
                    }
                    onClick={() =>
                      setColumnSort((previous) => nextColumnSort(previous, "subscriptionId"))
                    }
                  />
                </th>
                <th
                  aria-sort={
                    columnSort?.field === "service"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-left font-semibold"
                >
                  <ColumnSortButton
                    label="Serviço"
                    direction={columnSort?.field === "service" ? columnSort.direction : undefined}
                    onClick={() => setColumnSort((previous) => nextColumnSort(previous, "service"))}
                  />
                </th>
                <th
                  aria-sort={
                    columnSort?.field === "referenceAt"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-left font-semibold"
                >
                  <ColumnSortButton
                    label="Mês de referência"
                    direction={
                      columnSort?.field === "referenceAt" ? columnSort.direction : undefined
                    }
                    onClick={() =>
                      setColumnSort((previous) => nextColumnSort(previous, "referenceAt"))
                    }
                  />
                </th>
                <th
                  aria-sort={
                    columnSort?.field === "paidAt"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-left font-semibold"
                >
                  <ColumnSortButton
                    label="Data de pagamento"
                    direction={columnSort?.field === "paidAt" ? columnSort.direction : undefined}
                    onClick={() => setColumnSort((previous) => nextColumnSort(previous, "paidAt"))}
                  />
                </th>
                <th
                  aria-sort={
                    columnSort?.field === "amountCents"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-right font-semibold"
                >
                  <ColumnSortButton
                    label="Valor"
                    direction={
                      columnSort?.field === "amountCents" ? columnSort.direction : undefined
                    }
                    onClick={() =>
                      setColumnSort((previous) => nextColumnSort(previous, "amountCents"))
                    }
                  />
                </th>
                <th
                  aria-sort={
                    columnSort?.field === "status"
                      ? columnSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-4 py-3 text-center font-semibold"
                >
                  <ColumnSortButton
                    label="Status"
                    direction={columnSort?.field === "status" ? columnSort.direction : undefined}
                    onClick={() => setColumnSort((previous) => nextColumnSort(previous, "status"))}
                  />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {records.map((record) => (
                <tr key={record.paymentId} className="transition hover:bg-surface-1/70">
                  <td className="px-4 py-3 font-mono text-xs font-medium">{record.paymentId}</td>
                  <td className="px-4 py-3 font-mono text-xs text-primary">
                    {record.subscriptionId}
                  </td>
                  <td className="px-4 py-3">{record.service}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {formatReference(record.referenceAt)}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {record.paidAt ? formatDate(record.paidAt) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right font-medium">
                    {(record.amountCents / 100).toLocaleString("pt-BR", {
                      style: "currency",
                      currency: record.currency,
                    })}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge tone={invoiceStatusTone(record.status)} dot={false}>
                      {invoiceStatusLabel(record.status)}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!isLoading && records.length === 0 && (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {isError
                ? "Não foi possível carregar o histórico financeiro."
                : "Nenhuma mensalidade encontrada para os filtros selecionados."}
            </p>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {isLoading
            ? "Carregando mensalidades..."
            : `Exibindo ${records.length} de ${payments.length} mensalidades.`}
        </p>
      </div>
    </Card>
  );
}

function formatReference(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(value));
}

function invoiceStatusLabel(status: ApiFinancialPayment["status"]) {
  return {
    DRAFT: "Rascunho",
    OPEN: "Em aberto",
    PAID: "Pago",
    VOID: "Cancelada",
    OVERDUE: "Vencida",
  }[status];
}

function invoiceStatusTone(
  status: ApiFinancialPayment["status"],
): "success" | "warning" | "destructive" | "default" {
  if (status === "PAID") return "success";
  if (status === "OVERDUE") return "destructive";
  if (status === "OPEN") return "warning";
  return "default";
}
