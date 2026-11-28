import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { loadPlatformPages } from "@/lib/load-platform-pages";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { RecordCard } from "@/components/trixus-library";
import { CustomerSearchSelect } from "@/components/customer-search-select";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, Eye, Pencil, Files } from "lucide-react";
import { CatalogIcon } from "@/components/catalog-icon-picker";
import { ClearFiltersButton } from "@/components/trixus-library";
import { AppShell, PageContainer } from "@/components/app-shell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchInput,
  Select,
  SectionHeader,
  Textarea,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { crmApi } from "@/lib/trixus-api";
import { displayDateTime } from "@/lib/format";
import {
  subscriptionsApi,
  type CommercialKind,
  type CommercialRecord,
  type CommercialItem,
} from "./api";

const labels: Record<CommercialKind, string> = {
  products: "Produtos",
  plans: "Planos",
  contracts: "Contratos",
  invoices: "Financeiro",
};
const permissionGroup = (kind: CommercialKind) => (kind === "invoices" ? "finance" : kind);
const cents = (value: string) => {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value))
    throw new Error("Informe um valor com até duas casas decimais.");
  const [whole, decimals = ""] = value.replace(",", ".").split(".");
  const result = Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
  if (!Number.isSafeInteger(result) || result > 2147483647)
    throw new Error("Valor fora do limite permitido.");
  return result;
};
const amount = (value: number | undefined, currency = "BRL") =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: currency || "BRL" }).format(
    (value ?? 0) / 100,
  );
const statusLabel: Record<string, string> = {
  ACTIVE: "Ativo",
  INACTIVE: "Inativo",
  SUSPENDED: "Suspenso",
  CANCELLED: "Cancelado",
  OPEN: "Aberta",
  PAID: "Paga",
  VOID: "Anulada",
};
const statuses: Record<CommercialKind, string[]> = {
  products: ["ACTIVE", "INACTIVE", "SUSPENDED"],
  plans: ["ACTIVE", "INACTIVE"],
  contracts: ["ACTIVE", "CANCELLED"],
  invoices: ["OPEN", "PAID", "VOID"],
};

export function SubscriptionsPage(
  props: { section?: CommercialKind; onSectionChange?: (kind: CommercialKind) => void } = {},
) {
  const user = usePresentedSession((state) => state.user);
  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Assinaturas"
          subtitle="Produtos, planos, contratos e financeiro da sua empresa."
        />
        <SubscriptionsWorkspace key={`${user?.empresaId}:${user?.id}`} {...props} />
      </PageContainer>
    </AppShell>
  );
}
function SubscriptionsWorkspace({
  section,
  onSectionChange,
}: {
  section?: CommercialKind;
  onSectionChange?: (kind: CommercialKind) => void;
}) {
  const user = usePresentedSession((state) => state.user);
  const entitlements = useTenantEntitlements();
  const allowed = (permission: string) => Boolean(user?.permissions?.includes(permission));
  const tabs = (Object.keys(labels) as CommercialKind[]).filter((kind) =>
    allowed(`subscriptions.${permissionGroup(kind)}.read`),
  );
  const [localSelected, setSelected] = React.useState<CommercialKind>(tabs[0] ?? "products");
  const selected = section ?? localSelected;
  const kind = tabs.includes(selected) ? selected : tabs[0];
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [editing, setEditing] = React.useState<CommercialRecord | "new" | null>(null);
  const [detail, setDetail] = React.useState<CommercialRecord | null>(null);
  const [action, setAction] = React.useState<{ row: CommercialRecord; action: string } | null>(
    null,
  );
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState(false);
  React.useEffect(() => {
    setPage(1);
    setColumnSort(null);
    setSearch("");
    setStatusFilter("");
    setEditing(null);
    setDetail(null);
    setAction(null);
  }, [section]);
  const manualRefresh = useManualRefresh();
  const client = useQueryClient();
  const scope = ["subscriptions", user?.empresaId, user?.id];
  const enabled =
    entitlements.data?.features.subscriptions === true && user?.roleKey !== "customer_portal";
  const query = useQuery({
    queryKey: [...scope, kind, page, search, statusFilter, columnSort],
    queryFn: async () => {
      if (!columnSort)
        return subscriptionsApi.list(kind!, page, { q: search, status: statusFilter });
      const items = await loadPlatformPages(async (params) => {
        const response = await subscriptionsApi.list(
          kind!,
          params.page,
          { q: search, status: statusFilter },
          params.pageSize,
        );
        return {
          ...response,
          totalPages: Math.max(1, Math.ceil(response.total / response.pageSize)),
        };
      });
      return { items, total: items.length };
    },
    enabled: enabled && Boolean(kind),
  });
  const ordered = sortTableRecords(query.data?.items ?? [], columnSort, (row, field) => {
    switch (field) {
      case "Código":
        return row.code ?? row.number ?? "";
      case "Nome":
        return row.name ?? "—";
      case "Situação":
        return statusLabel[row.status] ?? row.status;
      case "Valor":
        return kind === "contracts" ? row.amountCents - row.discountCents : (row.totalCents ?? 0);
      default:
        return "";
    }
  });
  const visibleRows = columnSort ? ordered.slice((page - 1) * 25, page * 25) : ordered;
  const refresh = () => client.invalidateQueries({ queryKey: scope });
  async function perform(work: () => Promise<unknown>, done: () => void) {
    setPending(true);
    try {
      await work();
      await refresh();
      done();
      toast.success("Operação concluída.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível concluir a operação.");
    } finally {
      setPending(false);
    }
  }
  if (entitlements.isPending) return <Card>Carregando módulos...</Card>;
  if (entitlements.isError)
    return (
      <Card>
        <p>Não foi possível consultar os módulos.</p>
        <Button onClick={() => entitlements.refetch()}>Tentar novamente</Button>
      </Card>
    );
  if (!enabled || !kind) return <Card>Assinaturas não está disponível para este acesso.</Card>;
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Assinaturas">
        {tabs.map((tab) => (
          <Button
            key={tab}
            role="tab"
            aria-selected={kind === tab}
            variant={kind === tab ? "primary" : "secondary"}
            onClick={() => {
              setSelected(tab);
              onSectionChange?.(tab);
              setPage(1);
              setSearch("");
              setStatusFilter("");
            }}
          >
            {labels[tab]}
          </Button>
        ))}
      </div>
      <Card className="mb-3">
        <FilterGrid className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
          <div className="col-span-2 md:col-span-1">
            <Field label="Busca">
              <SearchInput
                type="search"
                maxLength={150}
                placeholder={
                  kind === "invoices"
                    ? "Buscar pelo número da fatura..."
                    : kind === "contracts"
                      ? "Buscar pelo código do contrato..."
                      : "Buscar por nome ou código..."
                }
                value={search}
                onChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
              />
            </Field>
          </div>
          <Field label="Situação">
            <Select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas</option>
              {statuses[kind].map((status) => (
                <option key={status} value={status}>
                  {statusLabel[status]}
                </option>
              ))}
            </Select>
          </Field>
          {(search.trim() || statusFilter) && (
            <ClearFiltersButton
              onClick={() => {
                setSearch("");
                setStatusFilter("");
                setPage(1);
              }}
            />
          )}
        </FilterGrid>
      </Card>
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">{labels[kind]}</h2>
          <div className="flex items-center justify-end gap-2">
            {allowed(`subscriptions.${permissionGroup(kind)}.create`) && (
              <Button onClick={() => setEditing("new")}>Novo registro</Button>
            )}
          </div>
        </div>
        <RefreshContent refreshing={manualRefresh.refreshing}>
          {query.isPending ? (
            <p>Carregando...</p>
          ) : query.isError ? (
            <div role="alert">
              <p>Não foi possível carregar os registros.</p>
              <Button onClick={() => query.refetch()}>Tentar novamente</Button>
            </div>
          ) : !query.data?.items.length ? (
            <EmptyState
              icon={<Files className="h-5 w-5" />}
              title="Nenhum registro encontrado"
              description={
                search || statusFilter
                  ? "Ajuste os filtros para consultar outros registros."
                  : "Cadastre um novo registro para começar."
              }
            />
          ) : (
            <>
              {kind === "products" || kind === "plans" ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {visibleRows.map((row) => (
                    <RecordCard key={row.id} className="flex min-w-0 flex-col">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="shrink-0 rounded-xl bg-muted p-3">
                          <CatalogIcon
                            name={kind === "products" ? (row.icon ?? "Package") : "Package"}
                            className="h-8 w-8"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="break-words font-semibold">{row.name ?? "—"}</h3>
                          {kind === "products" && row.description && (
                            <p className="mt-1 break-words text-sm text-muted-foreground">
                              {row.description}
                            </p>
                          )}
                          <p className="mt-2 break-words text-xs text-muted-foreground">
                            {row.code}
                          </p>
                        </div>
                        <Badge
                          tone={
                            row.status === "ACTIVE"
                              ? "success"
                              : row.status === "SUSPENDED"
                                ? "warning"
                                : "destructive"
                          }
                        >
                          {statusLabel[row.status] ?? row.status}
                        </Badge>
                      </div>
                      {kind === "plans" && (
                        <>
                          <p
                            className="my-3 text-right text-lg font-semibold tabular-nums"
                            aria-label="Preço do plano"
                          >
                            {amount(row.priceCents, row.currency)}
                          </p>
                          <div className="space-y-3 border-t border-border pt-3">
                            {row.composition?.length ? (
                              row.composition.map((product) => (
                                <div key={product.productId}>
                                  <h4 className="break-words text-sm font-semibold">
                                    {product.productName}
                                  </h4>
                                  <dl className="mt-1 space-y-1 text-sm text-muted-foreground">
                                    {product.items.map((item) => (
                                      <div
                                        key={item.id}
                                        className="flex items-start justify-between gap-3"
                                      >
                                        <dt className="min-w-0 break-words">{item.name}</dt>
                                        <dd className="shrink-0 tabular-nums">{item.quantity}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                </div>
                              ))
                            ) : (
                              <p className="text-sm text-muted-foreground">
                                Nenhum produto incluído.
                              </p>
                            )}
                          </div>
                        </>
                      )}
                      <div className="mt-auto pt-4">
                        <div
                          data-record-actions
                          className="flex flex-wrap justify-end gap-2 border-t border-border pt-3"
                        >
                          <RecordActionGroup>
                            <Button
                              variant="secondary"
                              title="Detalhes"
                              onClick={() =>
                                perform(
                                  async () =>
                                    setDetail(await subscriptionsApi.detail(kind, row.id)),
                                  () => {},
                                )
                              }
                            >
                              <Eye className="h-4 w-4" />
                              <span className="sr-only">Detalhes</span>
                            </Button>
                            {row.status !== "CANCELLED" &&
                              allowed(`subscriptions.${kind}.update`) && (
                                <Button
                                  variant="secondary"
                                  title="Editar"
                                  onClick={() => setEditing(row)}
                                >
                                  <Pencil className="h-4 w-4" />
                                  <span className="sr-only">Editar</span>
                                </Button>
                              )}
                            {allowed(`subscriptions.${kind}.archive`) && (
                              <Button
                                variant="secondary"
                                title="Arquivar"
                                onClick={() => {
                                  setReason("");
                                  setAction({ row, action: "archive" });
                                }}
                              >
                                <Archive className="h-4 w-4" />
                                <span className="sr-only">Arquivar</span>
                              </Button>
                            )}
                          </RecordActionGroup>
                        </div>
                      </div>
                    </RecordCard>
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <DataTable className="w-full text-left text-sm">
                    <DataTableHead>
                      <DataTableRow>
                        <DataTableHeaderCell
                          className="p-2"
                          aria-sort={columnSortAria(columnSort, "Código")}
                        >
                          <ColumnSortButton
                            label="Código"
                            direction={
                              columnSort?.field === "Código" ? columnSort.direction : undefined
                            }
                            onClick={() => {
                              setColumnSort((previous) => nextColumnSort(previous, "Código"));
                              setPage(1);
                            }}
                          />
                        </DataTableHeaderCell>
                        <DataTableHeaderCell
                          className="p-2"
                          aria-sort={columnSortAria(columnSort, "Nome")}
                        >
                          <ColumnSortButton
                            label="Nome"
                            direction={
                              columnSort?.field === "Nome" ? columnSort.direction : undefined
                            }
                            onClick={() => {
                              setColumnSort((previous) => nextColumnSort(previous, "Nome"));
                              setPage(1);
                            }}
                          />
                        </DataTableHeaderCell>
                        <DataTableHeaderCell
                          className="p-2"
                          aria-sort={columnSortAria(columnSort, "Situação")}
                        >
                          <ColumnSortButton
                            label="Situação"
                            direction={
                              columnSort?.field === "Situação" ? columnSort.direction : undefined
                            }
                            onClick={() => {
                              setColumnSort((previous) => nextColumnSort(previous, "Situação"));
                              setPage(1);
                            }}
                          />
                        </DataTableHeaderCell>
                        <DataTableHeaderCell
                          className="p-2"
                          aria-sort={columnSortAria(columnSort, "Valor")}
                        >
                          <ColumnSortButton
                            label="Valor"
                            direction={
                              columnSort?.field === "Valor" ? columnSort.direction : undefined
                            }
                            onClick={() => {
                              setColumnSort((previous) => nextColumnSort(previous, "Valor"));
                              setPage(1);
                            }}
                          />
                        </DataTableHeaderCell>
                        <RecordActionsHeader className="p-2">Ações</RecordActionsHeader>
                      </DataTableRow>
                    </DataTableHead>
                    <DataTableBody>
                      {visibleRows.map((row) => (
                        <DataTableRow key={row.id} className="border-t border-border">
                          <DataTableCell className="p-2">{row.code ?? row.number}</DataTableCell>
                          <DataTableCell className="p-2">{row.name ?? "—"}</DataTableCell>
                          <DataTableCell className="p-2">
                            {statusLabel[row.status] ?? row.status}
                          </DataTableCell>
                          {
                            <DataTableCell className="p-2">
                              {amount(
                                kind === "contracts"
                                  ? row.amountCents - row.discountCents
                                  : row.totalCents,
                                row.currency,
                              )}
                            </DataTableCell>
                          }
                          <DataTableCell data-record-actions className="flex flex-wrap gap-2 p-2">
                            <RecordActionGroup>
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  perform(
                                    async () =>
                                      setDetail(await subscriptionsApi.detail(kind, row.id)),
                                    () => {},
                                  )
                                }
                              >
                                Detalhes
                              </Button>
                              {kind !== "invoices" &&
                                row.status !== "CANCELLED" &&
                                allowed(`subscriptions.${kind}.update`) && (
                                  <Button variant="secondary" onClick={() => setEditing(row)}>
                                    Editar
                                  </Button>
                                )}
                              {kind === "contracts" &&
                                row.status !== "CANCELLED" &&
                                allowed("subscriptions.contracts.cancel") && (
                                  <Button
                                    variant="secondary"
                                    onClick={() => {
                                      setReason("");
                                      setAction({ row, action: "cancel" });
                                    }}
                                  >
                                    Cancelar
                                  </Button>
                                )}
                              {kind === "invoices" &&
                                row.status === "OPEN" &&
                                allowed("subscriptions.finance.settle") &&
                                ["PAID", "VOID"].map((status) => (
                                  <Button
                                    key={status}
                                    variant="secondary"
                                    onClick={() => {
                                      setReason("");
                                      setAction({ row, action: status });
                                    }}
                                  >
                                    {status === "PAID" ? "Baixar pagamento" : "Anular"}
                                  </Button>
                                ))}
                            </RecordActionGroup>
                          </DataTableCell>
                        </DataTableRow>
                      ))}
                    </DataTableBody>
                  </DataTable>
                </div>
              )}
              {!query.data?.items.length && (
                <p className="py-6 text-muted-foreground">
                  {search || statusFilter
                    ? "Nenhum registro encontrado para os filtros selecionados."
                    : "Nenhum registro cadastrado."}
                </p>
              )}
              <div data-listing-footer className="mt-3 flex items-center justify-between">
                <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Anterior
                </Button>
                <span>
                  Página {page} · {query.data?.total ?? 0} registros
                </span>
                <Button
                  variant="secondary"
                  disabled={page * 25 >= (query.data?.total ?? 0)}
                  onClick={() => setPage(page + 1)}
                >
                  Próxima
                </Button>
              </div>
            </>
          )}
        </RefreshContent>
      </Card>
      {editing && (
        <CommercialForm
          kind={kind}
          existing={editing === "new" ? null : editing}
          scope={scope}
          pending={pending}
          close={() => setEditing(null)}
          submit={(body) =>
            perform(
              () =>
                kind === "invoices"
                  ? subscriptionsApi.invoice(body)
                  : subscriptionsApi.save(kind, editing === "new" ? null : editing.id, body),
              () => setEditing(null),
            )
          }
        />
      )}
      <Modal
        open={Boolean(action)}
        onClose={() => !pending && setAction(null)}
        title="Confirmar operação"
        dismissible={!pending}
        footer={
          <Button
            disabled={pending || (action?.action !== "archive" && reason.trim().length < 3)}
            onClick={() =>
              action &&
              perform(
                () =>
                  subscriptionsApi.action(
                    kind,
                    action.row.id,
                    action.action === "PAID" || action.action === "VOID" ? "status" : action.action,
                    {
                      expectedRevision: action.row.revision,
                      ...(action.action === "cancel"
                        ? { confirm: true, reason }
                        : action.action === "archive"
                          ? {}
                          : { status: action.action, reason }),
                    },
                  ),
                () => setAction(null),
              )
            }
          >
            Confirmar
          </Button>
        }
      >
        <p className="mb-3">
          {action?.action === "cancel"
            ? "Cancelar este contrato? As faturas e o histórico serão preservados."
            : action?.action === "archive"
              ? "Arquivar este registro? Os contratos e históricos anteriores serão preservados."
              : "Confirme a alteração financeira desta fatura."}
        </p>
        {action?.action !== "archive" && (
          <Field label="Motivo *">
            <Textarea
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        )}
      </Modal>
      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title="Detalhes e histórico">
        {detail && <CommercialDetail key={`${kind}:${detail.id}`} kind={kind} detail={detail} />}
      </Modal>
    </>
  );
}

function CommercialDetail({ kind, detail }: { kind: CommercialKind; detail: CommercialRecord }) {
  const [tab, setTab] = React.useState<"general" | "history">("general");
  const date = (value?: string) => (value ? displayDateTime(value) : "—");
  const calendarDate = (value?: string | null) => {
    const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : "—";
  };
  const actions: Record<string, string> = {
    CREATED: "Criação",
    UPDATED: "Alteração",
    CANCELLED: "Cancelamento",
    PAID: "Pagamento registrado",
    VOID: "Anulação",
  };
  const composition = detail.compositionSnapshot ?? detail.composition ?? [];
  return (
    <>
      <div role="tablist" aria-label="Detalhes do registro" className="mb-3 flex gap-2">
        <Button
          role="tab"
          aria-selected={tab === "general"}
          variant={tab === "general" ? "primary" : "secondary"}
          onClick={() => setTab("general")}
        >
          Geral
        </Button>
        <Button
          role="tab"
          aria-selected={tab === "history"}
          variant={tab === "history" ? "primary" : "secondary"}
          onClick={() => setTab("history")}
        >
          Histórico
        </Button>
      </div>
      {tab === "general" ? (
        <div role="tabpanel" aria-label="Geral" className="space-y-3">
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-3 gap-y-2 text-sm [&>dd]:break-words">
            <dt>Código</dt>
            <dd>{detail.code ?? detail.number ?? "—"}</dd>
            {detail.name && (
              <>
                <dt>Nome</dt>
                <dd>{detail.name}</dd>
              </>
            )}
            {detail.description && (
              <>
                <dt>Descrição</dt>
                <dd>{detail.description}</dd>
              </>
            )}
            <dt>Situação</dt>
            <dd>{statusLabel[detail.status] ?? detail.status}</dd>
            <dt>Revisão</dt>
            <dd>{detail.revision}</dd>
            {detail.commercialSnapshot?.customer?.name && (
              <>
                <dt>Cliente contratado</dt>
                <dd>{detail.commercialSnapshot.customer.name}</dd>
              </>
            )}
            {detail.commercialSnapshot?.plan?.name && (
              <>
                <dt>Plano contratado</dt>
                <dd>{detail.commercialSnapshot.plan.name}</dd>
              </>
            )}
            {kind !== "products" && (
              <>
                <dt>Valor</dt>
                <dd>
                  {amount(
                    kind === "plans"
                      ? detail.priceCents
                      : kind === "contracts"
                        ? detail.amountCents - detail.discountCents
                        : detail.totalCents,
                    detail.currency,
                  )}
                </dd>
              </>
            )}
            {kind === "contracts" && (
              <>
                <dt>Início do período</dt>
                <dd>{calendarDate(detail.startsAt)}</dd>
                <dt>Fim do período</dt>
                <dd>{detail.endsAt ? calendarDate(detail.endsAt) : "Indeterminado"}</dd>
              </>
            )}
            {kind === "invoices" && (
              <>
                <dt>Vencimento</dt>
                <dd>{calendarDate(detail.dueAt)}</dd>
                <dt>Referência</dt>
                <dd>{calendarDate(detail.referenceAt)}</dd>
              </>
            )}
            <dt>Criado em</dt>
            <dd>{date(detail.createdAt)}</dd>
            <dt>Atualizado em</dt>
            <dd>{date(detail.updatedAt)}</dd>
          </dl>
          {detail.items?.length ? (
            <Card>
              <h3 className="mb-2 font-semibold">Itens do produto</h3>
              <ul className="space-y-2">
                {detail.items.map((item) => (
                  <li key={item.id}>{item.name}</li>
                ))}
              </ul>
            </Card>
          ) : null}
          {composition.length ? (
            <Card>
              <h3 className="mb-2 font-semibold">
                {kind === "plans" ? "Produtos do plano" : "Produtos contratados"}
              </h3>
              {composition.map((product) => (
                <div key={product.productId} className="mt-3">
                  <h4 className="font-medium">{product.productName}</h4>
                  <ul className="space-y-1 text-sm">
                    {product.items.map((item) => (
                      <li key={item.id} className="flex flex-wrap justify-between gap-2">
                        <span>
                          {item.name} · {item.quantity}
                        </span>
                        <span>{amount(item.unitPriceCents, detail.currency)} por unidade</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Card>
          ) : null}
        </div>
      ) : (
        <div role="tabpanel" aria-label="Histórico" className="space-y-3">
          {!detail.versions?.length && !detail.history?.length && (
            <p className="text-sm text-muted-foreground">
              Nenhum histórico disponível para este registro.
            </p>
          )}
          {detail.versions?.map((version) => (
            <Card key={version.id}>
              <p className="font-medium">Versão {version.number}</p>
              <p className="text-sm text-muted-foreground">{date(version.createdAt)}</p>
            </Card>
          ))}
          {detail.history?.map((entry) => (
            <Card key={entry.id}>
              <p className="font-medium">
                {actions[entry.action] ?? "Atualização do registro"} · Revisão {entry.number}
              </p>
              <p className="text-sm text-muted-foreground">{date(entry.createdAt)}</p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{entry.reason}</p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

type FormProps = {
  kind: CommercialKind;
  existing: CommercialRecord | null;
  scope: (string | undefined)[];
  pending: boolean;
  close: () => void;
  submit: (body: unknown) => Promise<void>;
};
function CommercialForm({ kind, existing, scope, pending, close, submit }: FormProps) {
  const formId = React.useId();
  const [code, setCode] = React.useState(existing?.code ?? "");
  const [name, setName] = React.useState(existing?.name ?? "");
  const [description, setDescription] = React.useState(existing?.description ?? "");
  const [status, setStatus] = React.useState(existing?.status ?? "ACTIVE");
  const [price, setPrice] = React.useState(
    existing ? ((existing.priceCents ?? existing.amountCents ?? 0) / 100).toFixed(2) : "",
  );
  const [discount, setDiscount] = React.useState(((existing?.discountCents ?? 0) / 100).toFixed(2));
  const [coin, setCoin] = React.useState(existing?.currency ?? "BRL");
  const [reason, setReason] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);
  const [items, setItems] = React.useState<Array<Partial<CommercialItem>>>(
    existing?.items ?? [{ name: "", kind: "USERS" }],
  );
  const [composition, setComposition] = React.useState<
    Array<{
      productId: string;
      items: Array<{ itemId: string; quantity: number; unitPriceCents: number }>;
    }>
  >(
    (existing?.composition ?? []).map((row) => ({
      productId: row.productId,
      items: row.items.map((item) => ({
        itemId: item.id,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
      })),
    })),
  );
  const [customer, setCustomer] = React.useState(existing?.customerId ?? "");
  const [plan, setPlan] = React.useState(existing?.planId ?? "");
  const [contract, setContract] = React.useState("");
  const [startsAt, setStartsAt] = React.useState(existing?.startsAt?.slice(0, 10) ?? "");
  const [endsAt, setEndsAt] = React.useState(existing?.endsAt?.slice(0, 10) ?? "");
  const [dueAt, setDueAt] = React.useState("");
  const [referenceAt, setReferenceAt] = React.useState("");
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());
  const [lookupPage, setLookupPage] = React.useState(1);
  const lookupKind = kind === "plans" ? "products" : kind === "contracts" ? "plans" : "contracts";
  const lookup = useQuery({
    queryKey: [...scope, "picker", lookupKind, lookupPage],
    queryFn: () => subscriptionsApi.list(lookupKind, lookupPage),
    enabled: kind !== "products",
  });
  const customers = useQuery({
    queryKey: [...scope, "customers", lookupPage],
    queryFn: () => crmApi.listCustomers({ page: lookupPage, pageSize: 25 }),
    enabled: kind === "contracts",
  });
  const [chosenPlan, setChosenPlan] = React.useState<CommercialRecord | null>(null);
  const planDetail = useQuery({
    queryKey: [...scope, "review-plan", plan],
    queryFn: () => subscriptionsApi.detail("plans", plan),
    enabled: kind === "contracts" && Boolean(plan),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  React.useEffect(() => {
    setChosenPlan((previous) => (previous?.id === plan ? previous : (planDetail.data ?? null)));
  }, [planDetail.data, plan]);
  const updateComposition = (product: CommercialRecord, checked: boolean) =>
    setComposition((previous) =>
      checked
        ? [
            ...previous,
            {
              productId: product.id,
              items: (product.items ?? []).map((item) => ({
                itemId: item.id,
                quantity: item.kind === "TENANT_LICENSE" ? 1 : 0,
                unitPriceCents: 0,
              })),
            },
          ]
        : previous.filter((row) => row.productId !== product.id),
    );
  async function save(event: React.FormEvent) {
    event.preventDefault();
    try {
      const revision = existing ? { expectedRevision: existing.revision } : {};
      if (kind === "products")
        await submit({ code, name, description, status, items, ...revision });
      if (kind === "plans")
        await submit({
          code,
          name,
          status,
          currency: coin,
          priceCents: cents(price),
          composition,
          reason,
          ...revision,
        });
      if (kind === "contracts") {
        if (!chosenPlan || chosenPlan.id !== plan) throw new Error("Selecione e revise o plano.");
        await submit({
          code,
          customerId: customer,
          planId: plan,
          expectedPlanRevision: chosenPlan.revision,
          startsAt,
          endsAt: endsAt || null,
          ...(price !== "" ? { amountCents: cents(price) } : {}),
          discountCents: cents(discount),
          confirmChange: confirmed,
          reason,
          ...revision,
        });
      }
      if (kind === "invoices")
        await submit({ contractId: contract, dueAt, referenceAt, idempotencyKey, reason });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Revise os campos.");
    }
  }
  return (
    <Modal
      open
      onClose={close}
      dismissible={!pending}
      title={`${existing ? "Editar" : "Novo registro"} · ${labels[kind]}`}
      size="lg"
      footer={
        <>
          <Button type="button" variant="secondary" disabled={pending} onClick={close}>
            Voltar
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || (kind === "contracts" && !chosenPlan)}
          >
            {pending ? "Salvando..." : registrationSaveLabel(Boolean(existing))}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={save} className="space-y-3">
        {kind !== "invoices" && (
          <Field label="Código *">
            <Input
              required
              maxLength={80}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
        )}
        {(kind === "products" || kind === "plans") && (
          <>
            <Field label="Nome *">
              <Input
                required
                maxLength={150}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Situação">
              <Select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="ACTIVE">Ativo</option>
                <option value="INACTIVE">Inativo</option>
                {kind === "products" && <option value="SUSPENDED">Suspenso</option>}
              </Select>
            </Field>
          </>
        )}
        {kind === "products" && (
          <>
            <Field label="Descrição *">
              <Textarea
                required
                maxLength={2000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <h3 className="font-medium">Itens do produto</h3>
            {items.map((item, index) => (
              <div
                key={item.id ?? index}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
              >
                <Input
                  className="col-span-2 min-w-0 sm:col-span-1"
                  aria-label={`Nome do item ${index + 1}`}
                  required
                  maxLength={150}
                  value={item.name}
                  onChange={(event) =>
                    setItems(
                      items.map((row, i) =>
                        i === index ? { ...row, name: event.target.value } : row,
                      ),
                    )
                  }
                />
                <Select
                  className="min-w-0"
                  aria-label={`Tipo do item ${index + 1}`}
                  disabled={Boolean(item.id)}
                  value={item.kind}
                  onChange={(event) =>
                    setItems(
                      items.map((row, i) =>
                        i === index
                          ? { ...row, kind: event.target.value as CommercialItem["kind"] }
                          : row,
                      ),
                    )
                  }
                >
                  <option value="USERS">Usuários</option>
                  <option value="CONNECTIONS">Conexões</option>
                  <option value="TENANT_LICENSE">Licença geral</option>
                </Select>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setItems(items.filter((_, i) => i !== index))}
                >
                  Remover
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              disabled={items.length >= 50}
              onClick={() => setItems([...items, { name: "", kind: "USERS" }])}
            >
              Adicionar item
            </Button>
          </>
        )}
        {kind === "plans" && (
          <>
            <Field label="Moeda *">
              <Input
                required
                pattern="[A-Z]{3}"
                maxLength={3}
                value={coin}
                onChange={(event) => setCoin(event.target.value.toUpperCase())}
              />
            </Field>
            <h3 className="font-medium">Composição do plano</h3>
            {lookup.data?.items
              .filter((product) => product.status === "ACTIVE")
              .map((product) => {
                const row = composition.find((row) => row.productId === product.id);
                return (
                  <fieldset key={product.id} className="rounded-lg border border-border p-3">
                    <label className="flex gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(row)}
                        onChange={(event) => updateComposition(product, event.target.checked)}
                      />
                      {product.name}
                    </label>
                    {row?.items.map((item) => (
                      <div key={item.itemId} className="mt-3 grid grid-cols-3 gap-2">
                        <span>
                          {product.items?.find((productItem) => productItem.id === item.itemId)
                            ?.name ?? "Item histórico"}
                        </span>
                        <NumberInput
                          aria-label="Quantidade"
                          min={0}
                          max={1000000}
                          required
                          value={item.quantity}
                          onChange={(event) =>
                            setComposition(
                              composition.map((group) =>
                                group.productId === product.id
                                  ? {
                                      ...group,
                                      items: group.items.map((value) =>
                                        value.itemId === item.itemId
                                          ? { ...value, quantity: Number(event.target.value) }
                                          : value,
                                      ),
                                    }
                                  : group,
                              ),
                            )
                          }
                        />
                        <Input
                          aria-label="Valor unitário"
                          inputMode="decimal"
                          pattern="[0-9]+([.,][0-9]{1,2})?"
                          required
                          defaultValue={(item.unitPriceCents / 100).toFixed(2)}
                          onChange={(event) => event.currentTarget.setCustomValidity("")}
                          onBlur={(event) => {
                            let valueCents: number;
                            try {
                              valueCents = cents(event.currentTarget.value);
                            } catch {
                              event.currentTarget.setCustomValidity(
                                "Informe um valor com até duas casas decimais.",
                              );
                              event.currentTarget.reportValidity();
                              return;
                            }
                            setComposition(
                              composition.map((group) =>
                                group.productId === product.id
                                  ? {
                                      ...group,
                                      items: group.items.map((value) =>
                                        value.itemId === item.itemId
                                          ? { ...value, unitPriceCents: valueCents }
                                          : value,
                                      ),
                                    }
                                  : group,
                              ),
                            );
                          }}
                        />
                      </div>
                    ))}
                  </fieldset>
                );
              })}
          </>
        )}
        {kind === "contracts" && (
          <>
            <Field label="Cliente *">
              <CustomerSearchSelect
                value={customer}
                onChange={setCustomer}
                options={(customers.data?.items ?? []).map((row) => ({
                  id: row.id,
                  name: row.nome,
                }))}
                required
              />
            </Field>
            <Field label="Plano *">
              <Select
                required
                value={plan}
                onChange={(event) => {
                  setPlan(event.target.value);
                  setChosenPlan(null);
                }}
              >
                <option value="">Selecione</option>
                {lookup.data?.items
                  .filter((row) => row.status === "ACTIVE")
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
              </Select>
            </Field>
            {chosenPlan && (
              <Card>
                <p>
                  Plano revisado: {chosenPlan.name} · versão {chosenPlan.version} ·{" "}
                  {amount(chosenPlan.priceCents, chosenPlan.currency)}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setPrice((chosenPlan.priceCents / 100).toFixed(2))}
                >
                  Usar valor do plano
                </Button>
              </Card>
            )}
            <Field label="Início *">
              <Input
                type="date"
                required
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
              />
            </Field>
            <Field label="Fim">
              <Input
                type="date"
                value={endsAt}
                onChange={(event) => setEndsAt(event.target.value)}
              />
            </Field>
            <Field label="Desconto *">
              <Input
                required
                inputMode="decimal"
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
              />
            </Field>
          </>
        )}
        {kind === "invoices" && (
          <>
            <Field label="Contrato *">
              <Select
                required
                value={contract}
                onChange={(event) => setContract(event.target.value)}
              >
                <option value="">Selecione</option>
                {lookup.data?.items
                  .filter((row) => row.status === "ACTIVE")
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.code}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Vencimento *">
              <Input
                required
                type="date"
                value={dueAt}
                onChange={(event) => setDueAt(event.target.value)}
              />
            </Field>
            <Field label="Competência *">
              <Input
                required
                type="date"
                value={referenceAt}
                onChange={(event) => setReferenceAt(event.target.value)}
              />
            </Field>
          </>
        )}
        {kind !== "products" && (
          <>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={lookupPage === 1}
                onClick={() => setLookupPage(lookupPage - 1)}
              >
                Opções anteriores
              </Button>
              <span>Página {lookupPage}</span>
              <Button
                type="button"
                variant="secondary"
                disabled={
                  lookupPage * 25 >= Math.max(lookup.data?.total ?? 0, customers.data?.total ?? 0)
                }
                onClick={() => setLookupPage(lookupPage + 1)}
              >
                Mais opções
              </Button>
            </div>
            {lookup.isError || customers.isError ? (
              <p role="alert">
                Não foi possível carregar as opções. Verifique suas permissões de leitura.
              </p>
            ) : null}
            <Field label="Motivo *">
              <Textarea
                required
                minLength={3}
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          </>
        )}
        {(kind === "plans" || kind === "contracts") && (
          <Field label="Valor contratado *">
            <Input
              required
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
          </Field>
        )}
        {existing && kind === "contracts" && (
          <label className="flex gap-2">
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Confirmo a alteração e a nova versão do contrato.
          </label>
        )}
      </form>
    </Modal>
  );
}
