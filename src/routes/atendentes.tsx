import { useSelectorDismiss } from "@/components/trixus-library/use-selector-dismiss";
import { EmailInput } from "@/components/trixus-library/typed-inputs";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { ReadonlySection, ReadonlyRecordModal } from "@/components/trixus-library";
import { MembershipVacationEditor } from "@/modules/directory/membership-vacation-editor";
import type { ApiVacationDraft } from "@/lib/trixus-api";
import { RecordStatusFilter, type RecordStatusFilterValue } from "@/components/trixus-library";
import { RecordAuditFooter as EntityFormLog } from "@/components/trixus-library";
import { SearchableSelect } from "@/components/searchable-select";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { RecordCard, RecordCardSection, RecordCardFooter } from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { ExportExcelButton } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { redirect as registrationRedirect } from "@tanstack/react-router";
import { sortAtendentes } from "@/lib/attendant-sort";
import { usePhotoCropper } from "@/hooks/use-photo-cropper";
import * as React from "react";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { isChatOnlyTenant } from "@/lib/registration-catalog";
import { createPortal } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import {
  SectionHeader,
  Card,
  Button,
  Avatar,
  Badge,
  Field,
  Input,
  SearchInput,
  Select,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { useDisclosure } from "@/hooks/use-disclosure";
import { num } from "@/lib/format";
import {
  capturePresentedSessionUpdater,
  usePresentedSession as useSession,
} from "@/lib/unified-session-runtime";
import { sortByOptionLabel } from "@/lib/sort-options";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
import { organizationApi, type ApiUserMembership } from "@/lib/trixus-api";

export const Route = createFileRoute("/atendentes")({
  beforeLoad: ({ search }) => {
    throw registrationRedirect({
      to: "/cadastros/atendentes",
      search: search as never,
      replace: true,
    });
  },
  component: AtendentesPage,
});

const TONE = { online: "success", ausente: "warning", offline: "default" } as const;
const DEFAULT_PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
type AttendantViewMode = "cards" | "list";

type Atendente = {
  vacationEnabled?: boolean;
  vacation?: ApiVacationDraft;
  id: string;
  userId: string;
  nome: string;
  email: string;
  cargo: string;
  perfilId: string;
  perfilKey: string;
  status: keyof typeof TONE;
  csat: number;
  emAtendimento: number;
  resolvidas: number;
  ativo: boolean;
  senha?: string;
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  lastAccessAt?: string | null;
};

function normalizeAtendenteName(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");
}

export function AtendentesPage() {
  const manualRefresh = useManualRefresh();
  const qc = useQueryClient();
  const sessionUser = useSession((state) => state.user);
  const entitlements = useTenantEntitlements();
  const attendantOnly = isChatOnlyTenant(
    tenantModules(entitlements.data?.features, entitlements.isSuccess),
    sessionUser?.permissions,
  );
  const canCreate = sessionUser?.permissions?.includes("users.create") ?? false;
  const canUpdate = sessionUser?.permissions?.includes("users.update") ?? false;
  const canDelete = sessionUser?.permissions?.includes("users.delete") ?? false;
  const canView = sessionUser?.permissions?.includes("users.read") ?? false;
  const {
    data: memberships = [],
    isLoading,
    isFetching,
    isError,
  } = useQuery({
    queryKey: ["trixus", "users", "vacation-status"],
    queryFn: organizationApi.listUsers,
  });
  const { data: perfis = [] } = useQuery({
    queryKey: ["trixus", "roles"],
    queryFn: organizationApi.listRoles,
  });

  const { data: userCapabilities } = useQuery({
    queryKey: ["trixus", "administrator-assignment", sessionUser?.empresaId, sessionUser?.id],
    queryFn: organizationApi.userCapabilities,
    enabled: !!sessionUser?.empresaId && (canCreate || canUpdate),
    staleTime: 0,
  });
  const canAssignAdministrator =
    userCapabilities?.capabilities.canAssignAdministratorProfile === true;

  const perfisAtribuiveis = React.useMemo(
    () =>
      perfis.filter(
        (perfil) =>
          (perfil.key !== "tenant_admin" || canAssignAdministrator) && perfil.active !== false,
      ),
    [perfis, canAssignAdministrator],
  );

  const atendentes = React.useMemo(
    () =>
      sortAtendentes(
        memberships
          .filter((membership) => membership.role.key !== "customer_portal")
          .map(toAtendente),
      ),
    [memberships],
  );
  const [query, setQuery] = React.useState("");
  const [perfilFilter, setPerfilFilter] = React.useState("");
  const [ativoFilter, setAtivoFilter] = React.useState("");
  const [viewMode, setViewMode] = React.useState<AttendantViewMode>("list");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(DEFAULT_PAGE_SIZE);
  const [editing, setEditing] = React.useState<Atendente | null>(null);
  const [viewing, setViewing] = React.useState<Atendente | null>(null);
  const [duplicating, setDuplicating] = React.useState<Atendente | null>(null);
  const [removing, setRemoving] = React.useState<Atendente | null>(null);
  const hasFilters = Boolean(query.trim() || perfilFilter || ativoFilter);
  const clearFilters = () => {
    setQuery("");
    setPerfilFilter("");
    setAtivoFilter("");
    setPage(1);
  };
  const novo = useDisclosure();

  const create = useMutation({
    mutationFn: (data: Partial<Atendente>) =>
      organizationApi.createUser({
        email: data.email ?? "",
        name: data.nome ?? "",
        password: data.senha ?? "",
        roleId: data.perfilId,
        membershipStatus: data.ativo === false ? "DISABLED" : "ACTIVE",
        avatarUrl: data.avatarUrl ?? null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["trixus", "users"] });
      toast.success("Atendente cadastrado");
      novo.hide();
      setDuplicating(null);
    },
    onError: (error) => toast.error((error as Error).message),
  });

  const update = useMutation({
    mutationFn: async ({
      id,
      data,
      reactivating,
    }: {
      id: string;
      data: Partial<Atendente>;
      reactivating: boolean;
    }) => {
      const updateSession = capturePresentedSessionUpdater();
      const previous = atendentes.find((attendant) => attendant.id === id);
      const membership = await organizationApi.updateUser(id, {
        ...(data.email?.trim().toLowerCase() !== previous?.email.trim().toLowerCase()
          ? { email: data.email }
          : {}),
        name: data.nome,
        password: data.senha || undefined,
        vacation: data.vacation,
        ...(reactivating ? { status: "ACTIVE" as const } : {}),
        roleId: data.perfilId,
        ...((data.avatarUrl ?? null) !== (previous?.avatarUrl ?? null)
          ? { avatarUrl: data.avatarUrl ?? null }
          : {}),
        membershipStatus: data.ativo === false ? "DISABLED" : "ACTIVE",
      });
      return { membership, updateSession };
    },
    onSuccess: ({ membership, updateSession }) => {
      qc.invalidateQueries({ queryKey: ["trixus", "users"] });
      qc.invalidateQueries({ queryKey: ["trixus", "membership-vacation"] });
      syncSessionUserFromMembership(membership, sessionUser?.id, updateSession);
      toast.success("Atendente atualizado");
      setEditing(null);
    },
    onError: (error) => toast.error((error as Error).message),
  });

  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const filtered = sortTableRecords(
    atendentes.filter((a) => {
      if (perfilFilter && a.perfilId !== perfilFilter) return false;
      if (ativoFilter === "active" && !a.ativo) return false;
      if (ativoFilter === "inactive" && a.ativo) return false;
      if (query)
        return searchTextMatches((a.nome + a.email + a.cargo).toLowerCase(), query.toLowerCase());
      return true;
    }),
    columnSort,
    (a, field) =>
      field === "profile"
        ? (perfis.find((p) => p.id === a.perfilId)?.name ?? "")
        : field === "active"
          ? a.ativo
            ? "Ativo"
            : "Inativo"
          : field === "vacation"
            ? a.vacationEnabled === undefined
              ? null
              : a.vacationEnabled
                ? "Ativado"
                : "Desativado"
            : field === "lastAccess"
              ? a.lastAccessAt
                ? new Date(a.lastAccessAt).getTime()
                : null
              : field === "email"
                ? a.email
                : a.nome,
  );
  const toggleColumnSort = (field: string) => {
    setColumnSort((previous) => nextColumnSort(previous, field));
    setPage(1);
  };
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const paginated = filtered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);

  React.useEffect(() => {
    setPage(1);
  }, [ativoFilter, perfilFilter, query, pageSize]);

  const renderAttendantCard = (a: Atendente) => {
    const perfil = perfis.find((p) => p.id === a.perfilId);
    const isCurrentUser = a.userId === sessionUser?.id;

    return (
      <RecordCard key={a.id} padding={false} className="overflow-hidden">
        <RecordCardSection className="flex min-w-0 items-center gap-3 p-4">
          <Avatar name={a.nome} src={a.avatarUrl} size={40} />
          <div className="min-w-0">
            <p className="truncate font-semibold">{a.nome}</p>
            <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <RoleName role={perfil} />
            </p>
            <p className="truncate text-xs text-muted-foreground">{a.email}</p>
          </div>
          <div className="ml-auto shrink-0 self-start">
            <Badge tone={a.ativo ? "success" : "destructive"}>
              {a.ativo ? "Ativo" : "Inativo"}
            </Badge>
          </div>
        </RecordCardSection>
        {
          <RecordCardFooter
            data-record-actions
            className="mx-4 flex justify-end gap-1 border-t border-border py-2"
          >
            <RecordActionGroup>
              {
                <RecordAction
                  icon={<Eye />}
                  label="Visualizar"
                  disabled={!canView}
                  ariaLabel={`Visualizar ${a.nome}`}
                  onClick={() => setViewing(a)}
                  success
                />
              }
              {
                <RecordAction
                  icon={<Copy />}
                  label="Duplicar"
                  disabled={
                    !canCreate ||
                    (a.perfilKey === "tenant_admin" && sessionUser?.roleKey !== "tenant_admin")
                  }
                  ariaLabel={`Duplicar ${a.nome}`}
                  onClick={() => setDuplicating(a)}
                />
              }
              {
                <RecordAction
                  icon={<Pencil />}
                  label="Editar"
                  disabled={
                    !canUpdate ||
                    (a.perfilKey === "tenant_admin" && sessionUser?.roleKey !== "tenant_admin")
                  }
                  ariaLabel={`Editar ${a.nome}`}
                  onClick={() => setEditing(a)}
                  className="action-hover-warning"
                />
              }
              {
                <RecordAction
                  icon={<Trash2 />}
                  label="Excluir"
                  ariaLabel={`Excluir ${a.nome}`}
                  disabled={
                    !canDelete ||
                    isCurrentUser ||
                    (a.id === userCapabilities?.capabilities.originalAdministratorMembershipId &&
                      !canAssignAdministrator)
                  }
                  onClick={() => {
                    setRemoving(a);
                  }}
                  danger
                />
              }
            </RecordActionGroup>
          </RecordCardFooter>
        }
      </RecordCard>
    );
  };

  const paginationControls = (
    <GridPaginationFooter
      visible={num(paginated.length)}
      total={num(filtered.length)}
      page={pageSafe}
      totalPages={totalPages}
      pageSize={pageSize}
      pageSizeOptions={PAGE_SIZE_OPTIONS}
      onPage={(next) => setPage(Math.max(1, Math.min(totalPages, next)))}
      onPageSize={setPageSize}
      ariaLabelPrefix="atendentes"
      pageSizeLabel="Registros por página"
    />
  );

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title={attendantOnly ? "Atendentes" : "Usuários/Atendentes"}
          subtitle={recordCountLabel(atendentes.length)}
          subtitleClassName="hidden sm:block"
          actions={
            <>
              {canCreate ? (
                <Button variant="primary" size="sm" onClick={novo.show}>
                  <Plus className="h-3.5 w-3.5" /> Novo Atendente
                </Button>
              ) : null}
            </>
          }
        />

        <Card className="mb-3 p-4">
          <FilterGrid
            clearFilters={{ active: hasFilters, onClear: clearFilters }}
            className="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(140px,0.7fr))_auto]"
          >
            <div className="col-span-2 xl:col-span-1">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Busca</label>
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Buscar por nome, e-mail ou perfil..."
              />
            </div>
            <FilterSelect label="Perfil" value={perfilFilter} onChange={setPerfilFilter}>
              <option value="">Todos</option>
              {sortByOptionLabel(perfisAtribuiveis, (p) => p.name).map((perfil) => (
                <option key={perfil.id} value={perfil.id}>
                  {perfil.name}
                </option>
              ))}
            </FilterSelect>
            <RecordStatusFilter
              allLabel="Todos"
              activeLabel="Ativos"
              inactiveLabel="Inativos"
              value={(ativoFilter || "all") as RecordStatusFilterValue}
              onChange={(value) => setAtivoFilter(value === "all" ? "" : value)}
            />
          </FilterGrid>
        </Card>

        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div
            data-listing-toolbar
            className="mb-3 hidden items-center justify-end gap-1 md:flex"
            aria-label="Visualização de atendentes"
          >
            <ExportExcelButton
              fileName="usuarios-atendentes"
              headers={["Nome", "Perfil", "E-mail", "Situação"]}
              rows={paginated.map((row) => [
                row.nome,
                perfis.find((p) => p.id === row.perfilId)?.name ?? "—",
                row.email,
                row.ativo ? "Ativo" : "Inativo",
              ])}
              disabled={isLoading || isFetching || isError || !canView}
            />
            <PresentationToggleButton
              mode="cards"
              data-presentation-toggle
              type="button"
              variant={viewMode === "cards" ? "primary" : "secondary"}
              size="icon"
              onClick={() => setViewMode("cards")}
              aria-label="Visualizar atendentes em cards"
              aria-pressed={viewMode === "cards"}
              title="Cards"
            />
            <PresentationToggleButton
              mode="list"
              data-presentation-toggle
              type="button"
              variant={viewMode === "list" ? "primary" : "secondary"}
              size="icon"
              onClick={() => setViewMode("list")}
              aria-label="Visualizar atendentes em lista"
              aria-pressed={viewMode === "list"}
              title="Lista"
            />
          </div>

          <div className="space-y-3 md:hidden">
            {isLoading && (
              <Card className="p-8 text-center text-sm text-muted-foreground">Carregando...</Card>
            )}
            {!isLoading && paginated.map(renderAttendantCard)}
            {!isLoading && filtered.length === 0 && (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                Nenhum resultado.
              </Card>
            )}
            <div className="overflow-hidden rounded-xl border border-border">
              {paginationControls}
            </div>
          </div>

          {viewMode === "cards" && (
            <div className="hidden space-y-3 md:block">
              <div className="grid gap-3 md:grid-cols-3 2xl:grid-cols-4">
                {isLoading && (
                  <Card className="p-8 text-center text-sm text-muted-foreground md:col-span-2 xl:col-span-3">
                    Carregando...
                  </Card>
                )}
                {!isLoading && paginated.map(renderAttendantCard)}
                {!isLoading && filtered.length === 0 && (
                  <Card className="p-8 text-center text-sm text-muted-foreground md:col-span-2 xl:col-span-3">
                    Nenhum resultado.
                  </Card>
                )}
              </div>
              <div className="overflow-hidden rounded-xl border border-border">
                {paginationControls}
              </div>
            </div>
          )}

          <Card
            padding={false}
            className={viewMode === "list" ? "hidden overflow-hidden p-0 md:block" : "hidden"}
          >
            <div className="overflow-x-auto">
              <DataTable className="w-full min-w-[1100px] table-fixed text-sm">
                <DataTableHead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-widest text-muted-foreground">
                  <DataTableRow>
                    <DataTableHeaderCell
                      aria-sort={
                        columnSort?.field === "name"
                          ? columnSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="w-[22%] rounded-tl-lg px-3 py-3 font-medium sm:px-4"
                    >
                      <ColumnSortButton
                        label="Atendente"
                        direction={columnSort?.field === "name" ? columnSort.direction : undefined}
                        onClick={() => toggleColumnSort("name")}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      aria-sort={
                        columnSort?.field === "profile"
                          ? columnSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="w-[16%] px-3 py-3 font-medium sm:px-4"
                    >
                      <ColumnSortButton
                        label="Perfil"
                        direction={
                          columnSort?.field === "profile" ? columnSort.direction : undefined
                        }
                        onClick={() => toggleColumnSort("profile")}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      aria-sort={
                        columnSort?.field === "email"
                          ? columnSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="w-[22%] px-3 py-3 font-medium sm:px-4"
                    >
                      <ColumnSortButton
                        label="E-mail"
                        direction={columnSort?.field === "email" ? columnSort.direction : undefined}
                        onClick={() => toggleColumnSort("email")}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      aria-sort={
                        columnSort?.field === "vacation"
                          ? columnSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="w-[10%] px-3 py-3 font-medium sm:px-4"
                    >
                      <ColumnSortButton
                        label="Modo férias"
                        direction={
                          columnSort?.field === "vacation" ? columnSort.direction : undefined
                        }
                        onClick={() => toggleColumnSort("vacation")}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      aria-sort={
                        columnSort?.field === "lastAccess"
                          ? columnSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="w-[16%] px-3 py-3 font-medium sm:px-4"
                    >
                      <ColumnSortButton
                        label="Último acesso"
                        direction={
                          columnSort?.field === "lastAccess" ? columnSort.direction : undefined
                        }
                        onClick={() => toggleColumnSort("lastAccess")}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      aria-sort={
                        columnSort?.field === "active"
                          ? columnSort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="w-[8%] px-3 py-3 font-medium sm:px-4"
                    >
                      <ColumnSortButton
                        label="Ativo"
                        direction={
                          columnSort?.field === "active" ? columnSort.direction : undefined
                        }
                        onClick={() => toggleColumnSort("active")}
                      />
                    </DataTableHeaderCell>
                    <RecordActionsHeader className="w-[16%] rounded-tr-lg px-2 py-3 text-center font-medium">
                      Ações
                    </RecordActionsHeader>
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody className="divide-y divide-border">
                  {isLoading && (
                    <DataTableRow>
                      <DataTableCell
                        colSpan={7}
                        className="px-4 py-12 text-center text-muted-foreground"
                      >
                        Carregando...
                      </DataTableCell>
                    </DataTableRow>
                  )}
                  {!isLoading &&
                    paginated.map((a) => {
                      const perfil = perfis.find((p) => p.id === a.perfilId);
                      const isCurrentUser = a.userId === sessionUser?.id;
                      return (
                        <DataTableRow key={a.id} className="transition hover:bg-surface-1">
                          <DataTableCell className="px-3 py-3 sm:px-4">
                            <div className="flex items-center gap-3">
                              <Avatar name={a.nome} src={a.avatarUrl} size={30} />
                              <p className="truncate font-medium">{a.nome}</p>
                            </div>
                          </DataTableCell>
                          <DataTableCell className="px-3 py-3 text-muted-foreground sm:px-4">
                            <span className="flex min-w-0 items-center gap-2">
                              <RoleName role={perfil} />
                            </span>
                          </DataTableCell>
                          <DataTableCell className="px-3 py-3 text-muted-foreground sm:px-4">
                            <span className="block truncate">{a.email}</span>
                          </DataTableCell>
                          <DataTableCell className="px-3 py-3 sm:px-4">
                            {a.vacationEnabled === undefined ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <Badge tone={a.vacationEnabled ? "success" : "default"}>
                                {a.vacationEnabled ? "Ativado" : "Desativado"}
                              </Badge>
                            )}
                          </DataTableCell>
                          <DataTableCell className="px-3 py-3 text-muted-foreground sm:px-4">
                            <span className="whitespace-nowrap">
                              {formatDateTime(a.lastAccessAt)}
                            </span>
                          </DataTableCell>
                          <DataTableCell className="px-3 py-3 sm:px-4">
                            <Badge tone={a.ativo ? "success" : "destructive"}>
                              {a.ativo ? "Ativo" : "Inativo"}
                            </Badge>
                          </DataTableCell>
                          <DataTableCell className="px-2 py-3">
                            {
                              <div className="mx-auto flex w-full max-w-[156px] justify-end gap-1">
                                <RecordActionGroup>
                                  {
                                    <RecordAction
                                      icon={<Eye />}
                                      label="Visualizar"
                                      disabled={!canView}
                                      ariaLabel={`Visualizar ${a.nome}`}
                                      onClick={() => setViewing(a)}
                                      success
                                    />
                                  }
                                  {
                                    <RecordAction
                                      icon={<Copy />}
                                      label="Duplicar"
                                      disabled={
                                        !canCreate ||
                                        (a.perfilKey === "tenant_admin" &&
                                          sessionUser?.roleKey !== "tenant_admin")
                                      }
                                      ariaLabel="Duplicar"
                                      onClick={() => setDuplicating(a)}
                                    />
                                  }
                                  {
                                    <RecordAction
                                      icon={<Pencil />}
                                      label="Editar"
                                      disabled={
                                        !canUpdate ||
                                        (a.perfilKey === "tenant_admin" &&
                                          sessionUser?.roleKey !== "tenant_admin")
                                      }
                                      ariaLabel="Editar"
                                      onClick={() => setEditing(a)}
                                      className="action-hover-warning"
                                    />
                                  }
                                  {
                                    <RecordAction
                                      icon={<Trash2 />}
                                      label="Excluir"
                                      ariaLabel={`Excluir ${a.nome}`}
                                      disabled={
                                        !canDelete ||
                                        isCurrentUser ||
                                        (a.id ===
                                          userCapabilities?.capabilities
                                            .originalAdministratorMembershipId &&
                                          !canAssignAdministrator)
                                      }
                                      onClick={() => {
                                        setRemoving(a);
                                      }}
                                      danger
                                    />
                                  }
                                </RecordActionGroup>
                              </div>
                            }
                          </DataTableCell>
                        </DataTableRow>
                      );
                    })}
                  {!isLoading && filtered.length === 0 && (
                    <DataTableRow>
                      <DataTableCell
                        colSpan={7}
                        className="px-4 py-12 text-center text-muted-foreground"
                      >
                        Nenhum resultado.
                      </DataTableCell>
                    </DataTableRow>
                  )}
                </DataTableBody>
              </DataTable>
            </div>
            <div className="overflow-hidden">{paginationControls}</div>
          </Card>
        </RefreshContent>
        {canCreate && (
          <AtendenteForm
            open={novo.open}
            atendentes={atendentes}
            perfis={sortByOptionLabel(perfisAtribuiveis, (p) => p.name).map((p) => ({
              id: p.id,
              nome: p.name,
            }))}
            onClose={novo.hide}
            onSubmit={(data) => create.mutate(data)}
          />
        )}
        {
          <AtendenteForm
            open={!!viewing}
            atendentes={atendentes}
            perfis={sortByOptionLabel(
              perfis.filter(
                (p) =>
                  p.active !== false && (p.key !== "tenant_admin" || p.id === viewing?.perfilId),
              ),
              (p) => p.name,
            ).map((p) => ({
              id: p.id,
              nome: p.name,
            }))}
            initial={viewing ?? undefined}
            readOnly
            onClose={() => setViewing(null)}
            onSubmit={() => undefined}
          />
        }
        {canUpdate && (
          <AtendenteForm
            open={!!editing}
            atendentes={atendentes}
            perfis={sortByOptionLabel(
              perfis.filter(
                (p) =>
                  p.active !== false &&
                  (p.key !== "tenant_admin" ||
                    canAssignAdministrator ||
                    p.id === editing?.perfilId),
              ),
              (p) => p.name,
            ).map((p) => ({
              id: p.id,
              nome: p.name,
            }))}
            initial={editing ?? undefined}
            protectOwnAccess={editing?.userId === sessionUser?.id}
            onClose={() => setEditing(null)}
            onSubmit={(data) =>
              editing &&
              update.mutate({
                id: editing.id,
                data,
                reactivating: !editing.ativo && data.ativo === true,
              })
            }
          />
        )}
        {canCreate && (
          <AtendenteForm
            open={!!duplicating}
            atendentes={atendentes}
            perfis={sortByOptionLabel(perfisAtribuiveis, (p) => p.name).map((p) => ({
              id: p.id,
              nome: p.name,
            }))}
            initial={duplicating ?? undefined}
            clone
            onClose={() => setDuplicating(null)}
            onSubmit={(data) => create.mutate(data)}
          />
        )}
        <DeletionConfirmDialog
          open={!!removing}
          resourceKey={removing?.id ?? "attendant"}
          onOpenChange={(open) => {
            if (!open) setRemoving(null);
          }}
          loadImpact={(signal) => {
            if (!removing) return Promise.reject(new Error("Atendente não selecionado."));
            return organizationApi.userDeletionPreview(removing.id, signal);
          }}
          onConfirm={({ snapshotToken, signal }) => {
            if (!removing) return Promise.reject(new Error("Atendente não selecionado."));
            return organizationApi.deleteUser(removing.id, snapshotToken, signal);
          }}
          onDeleted={() => {
            qc.invalidateQueries({ queryKey: ["trixus", "users"] });

            setRemoving(null);
          }}
          formatError={(error) => (error as Error).message}
        />
      </PageContainer>
    </AppShell>
  );
}

export function AtendenteForm({
  open,
  onClose,
  onSubmit,
  initial,
  clone = false,
  atendentes,
  perfis,
  protectOwnAccess = false,
  readOnly = false,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (d: Partial<Atendente>) => void;
  initial?: Atendente;
  clone?: boolean;
  atendentes: Atendente[];
  perfis: { id: string; nome: string }[];
  protectOwnAccess?: boolean;
  readOnly?: boolean;
}) {
  const { data: emailCapabilities } = useQuery({
    queryKey: ["trixus", "administrator-email-edit", initial?.id],
    queryFn: organizationApi.userCapabilities,
    enabled: open && initial?.perfilKey === "tenant_admin",
  });
  const administratorEmailProtected = Boolean(
    initial?.perfilKey === "tenant_admin" &&
    !clone &&
    emailCapabilities?.capabilities.canEditAdministratorEmail !== true,
  );
  const [form, setForm] = React.useState<Partial<Atendente>>({});
  const entitlements = useTenantEntitlements(open);
  const [vacationValid, setVacationValid] = React.useState(true);
  const [vacationError, setVacationError] = React.useState<string>();
  React.useEffect(() => {
    setVacationValid(true);
  }, [open, initial?.id]);
  const [profileQuery, setProfileQuery] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [showPassword, setShowPassword] = React.useState(false);
  const [passwordUnlocked, setPasswordUnlocked] = React.useState(false);
  const isEditing = Boolean(initial && !clone);
  const passwordRequired = !isEditing || passwordUnlocked;
  const passwordLocked = isEditing && !passwordUnlocked;
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const [photoMenuOpen, setPhotoMenuOpen] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const photoButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const duplicateName = (value: string) =>
    atendentes.some(
      (atendente) =>
        atendente.id !== (initial && !clone ? initial.id : undefined) &&
        normalizeAtendenteName(atendente.nome) === normalizeAtendenteName(value),
    );
  const duplicateEmail = (value: string) =>
    atendentes.some(
      (atendente) =>
        atendente.id !== (initial && !clone ? initial.id : undefined) &&
        atendente.email.trim().toLocaleLowerCase("pt-BR") ===
          value.trim().toLocaleLowerCase("pt-BR"),
    );
  React.useEffect(() => {
    setForm(
      initial
        ? clone
          ? {
              ...initial,
              id: undefined,
              nome: `${initial.nome} - Cópia`,
              email: initial.email.toLocaleLowerCase("en-US"),
              senha: "",
              perfilId: perfis.some((p) => p.id === initial.perfilId)
                ? initial.perfilId
                : undefined,
            }
          : { ...initial, email: initial.email.toLocaleLowerCase("en-US"), senha: "" }
        : {
            cargo: "Atendente",
            perfilId: undefined,
            status: "online",
            ativo: true,
          },
    );
    setProfileQuery("");
    setErrors({});
    setShowPassword(false);
    setPasswordUnlocked(false);
    setPhotoMenuOpen(false);
    setCameraOpen(false);
    setPhotoPreviewOpen(false);
  }, [clone, initial, open, perfis]);

  const photoCrop = usePhotoCropper(
    (avatarUrl) => setForm((current) => ({ ...current, avatarUrl })),
    open,
  );
  const onPickFile = (file?: File | null) => {
    photoCrop.choose(file);
    setPhotoMenuOpen(false);
  };

  const showPhoto = () => {
    setPhotoMenuOpen(false);
    if (!form.avatarUrl) {
      toast.info("Nenhuma foto cadastrada para este atendente.");
      return;
    }
    setPhotoPreviewOpen(true);
  };

  const submit = () => {
    const errs: Record<string, string> = {};
    const requiredFields: string[] = [];
    if (!form.nome || form.nome.trim().length < 3) {
      errs.nome = "Informe o nome.";
      requiredFields.push("Nome");
    } else if (duplicateName(form.nome)) errs.nome = "Já existe um atendente com este nome.";
    if (!form.perfilId) {
      errs.perfilId = "Selecione um perfil.";
      requiredFields.push("Perfil de acesso");
    }
    if (!form.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) {
      errs.email = "E-mail inválido.";
      requiredFields.push("E-mail (login)");
    } else if (duplicateEmail(form.email)) errs.email = "Já existe um atendente com este e-mail.";
    if (passwordRequired && (!form.senha?.trim() || form.senha.length < 6)) {
      errs.senha = "Senha mínima de 6 caracteres.";
      requiredFields.push("Senha");
    }
    if (form.senha && form.senha.length > 0 && form.senha.length < 6)
      errs.senha = "Senha mínima de 6 caracteres.";
    if (form.vacation?.enabled) {
      if (!form.vacation.substituteMembershipId) requiredFields.push("Atendente substituto");
      if (!form.vacation.startsAt) requiredFields.push("Período inicial");
      if (!form.vacation.endsAt) requiredFields.push("Período final");
    }
    if (Object.keys(errs).length || requiredFields.length) {
      setErrors(errs);
      if (requiredFields.length) showRequiredFieldsToast(requiredFields);
      else toast.error("Revise os campos inválidos.");
      return;
    }
    if (!vacationValid) {
      toast.error(vacationError ?? "Revise o período e o atendente substituto.");
      return;
    }
    onSubmit({ ...form, senha: passwordLocked ? undefined : form.senha });
  };

  const canShowPassword = !passwordLocked;
  if (readOnly)
    return (
      <ReadonlyRecordModal
        open={open}
        onClose={onClose}
        title="Visualizar Atendente"
        createdAt={initial?.createdAt}
        updatedAt={initial?.updatedAt}
      >
        <ReadonlySection
          title="Dados gerais"
          rows={[
            [
              "Foto",
              form.avatarUrl ? (
                <img
                  src={form.avatarUrl}
                  alt={form.nome}
                  className="h-20 w-20 rounded-full object-cover"
                />
              ) : (
                <Avatar name={form.nome ?? "?"} size={80} />
              ),
            ],
            ["Situação", form.ativo !== false ? "Ativo" : "Inativo"],
            ["Nome", form.nome || "-"],
            [
              "Perfil de acesso",
              perfis.find((profile) => profile.id === form.perfilId)?.nome || "-",
            ],
            ["E-mail", form.email || "-"],
          ]}
        />
        {initial && entitlements.data?.features.chat === true && (
          <MembershipVacationEditor membershipId={initial.id} readOnly onChange={() => {}} />
        )}
      </ReadonlyRecordModal>
    );

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={
          readOnly
            ? "Visualizar Atendente"
            : initial && !clone
              ? "Editar Atendente"
              : clone
                ? "Duplicar Atendente"
                : "Novo Atendente"
        }
        size="lg"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <EntityFormLog
              show={!!initial && !clone}
              createdAt={initial && !clone ? initial.createdAt : undefined}
              updatedAt={initial && !clone ? initial.updatedAt : undefined}
            />
            <div className="flex shrink-0 justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose}>
                {readOnly ? "Fechar" : "Cancelar"}
              </Button>
              {!readOnly && (
                <Button
                  variant="primary"
                  size="sm"
                  className="save-action-button"
                  onClick={submit}
                  disabled={Boolean(errors.nome || errors.email)}
                >
                  {registrationSaveLabel(Boolean(initial) && !clone)}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <fieldset disabled={readOnly} className="contents">
          <div className="grid gap-5 md:grid-cols-[150px_minmax(0,1fr)]">
            <div className="relative flex min-h-full items-center justify-center self-stretch">
              <button
                ref={photoButtonRef}
                type="button"
                className="relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-1 text-center text-sm font-semibold text-muted-foreground"
                onClick={() => setPhotoMenuOpen((current) => !current)}
                aria-label="Opções da foto"
              >
                {form.avatarUrl ? (
                  <img
                    src={form.avatarUrl}
                    alt="Foto do atendente"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Avatar name={form.nome ?? "?"} size={112} />
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white opacity-0 transition hover:opacity-100">
                  <Camera className="h-8 w-8" />
                </span>
              </button>
              <FloatingPhotoMenu
                open={photoMenuOpen}
                anchorRef={photoButtonRef}
                onClose={() => setPhotoMenuOpen(false)}
              >
                <PhotoMenuButton icon={<Eye className="h-4 w-4" />} onClick={showPhoto}>
                  Mostrar foto
                </PhotoMenuButton>
                <PhotoMenuButton
                  icon={<Camera className="h-4 w-4" />}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    setCameraOpen(true);
                  }}
                >
                  Tirar foto
                </PhotoMenuButton>
                <PhotoMenuButton
                  icon={<Upload className="h-4 w-4" />}
                  onClick={() => fileRef.current?.click()}
                >
                  Carregar foto
                </PhotoMenuButton>
                <div className="my-1 border-t border-border" />
                <PhotoMenuButton
                  className="trash-action"
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setForm({ ...form, avatarUrl: undefined });
                    setPhotoMenuOpen(false);
                  }}
                >
                  Remover foto
                </PhotoMenuButton>
              </FloatingPhotoMenu>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  onPickFile(event.target.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
            </div>

            <div className="space-y-3">
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                <Switch
                  checked={form.ativo !== false}
                  disabled={protectOwnAccess}
                  onCheckedChange={(checked) => setForm({ ...form, ativo: checked })}
                  aria-label="Ativo"
                />
                <span>Ativo</span>
              </label>
              <div className="grid gap-3 md:grid-cols-2">
                <Field
                  label="Nome *"
                  error={errors.nome?.startsWith("Já existe") ? errors.nome : undefined}
                >
                  <Input
                    value={form.nome ?? ""}
                    onChange={(e) => {
                      const nome = e.target.value;
                      setForm({ ...form, nome });
                      setErrors((current) => ({
                        ...current,
                        nome:
                          nome.trim().length < 3
                            ? current.nome
                            : duplicateName(nome)
                              ? "Já existe um atendente com este nome."
                              : "",
                      }));
                    }}
                    aria-invalid={Boolean(errors.nome)}
                    className={requiredFieldClassName(Boolean(errors.nome))}
                  />
                </Field>
                <Field label="Perfil de acesso *">
                  <SearchableSelect
                    portal
                    label="Perfil de acesso"
                    value={form.perfilId ?? ""}
                    selectedName={perfis.find((perfil) => perfil.id === form.perfilId)?.nome}
                    options={perfis
                      .filter((perfil) =>
                        searchTextMatches(
                          perfil.nome.toLocaleLowerCase("pt-BR"),
                          profileQuery.toLocaleLowerCase("pt-BR"),
                        ),
                      )
                      .map((perfil) => ({ id: perfil.id, name: perfil.nome }))}
                    query={profileQuery}
                    onQuery={setProfileQuery}
                    defaultOpen={!initial && !readOnly}
                    disabled={protectOwnAccess || readOnly}
                    placeholder="Escolha um perfil"
                    required
                    invalid={Boolean(errors.perfilId)}
                    onChange={(perfilId) => {
                      setForm((current) => ({ ...current, perfilId }));
                      setErrors((current) => ({ ...current, perfilId: "" }));
                    }}
                  />
                </Field>
                <Field
                  label="E-mail (login) *"
                  error={errors.email?.startsWith("Já existe") ? errors.email : undefined}
                >
                  <EmailInput
                    disabled={administratorEmailProtected}
                    title={
                      administratorEmailProtected
                        ? "Alteração disponível somente na tenant raiz."
                        : undefined
                    }
                    value={form.email ?? ""}
                    onChange={(e) => {
                      const email = e.target.value.toLocaleLowerCase("en-US");
                      setForm({ ...form, email });
                      setErrors((current) => ({
                        ...current,
                        email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
                          ? duplicateEmail(email)
                            ? "Já existe um atendente com este e-mail."
                            : ""
                          : current.email,
                      }));
                    }}
                    aria-invalid={Boolean(errors.email)}
                    className={requiredFieldClassName(Boolean(errors.email))}
                  />
                </Field>
                <Field
                  label={passwordRequired ? "Senha *" : "Senha"}
                  asLabel={false}
                  labelSuffix={
                    <span
                      className="ml-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border text-[10px]"
                      title="Clique no cadeado p/ alterar a senha"
                      aria-label="Clique no cadeado p/ alterar a senha"
                    >
                      i
                    </span>
                  }
                >
                  <div
                    className="relative"
                    title={isEditing ? "Clique no cadeado p/ alterar a senha" : undefined}
                  >
                    <Input
                      ref={passwordRef}
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      aria-label="Senha do atendente"
                      disabled={passwordLocked}
                      aria-required={passwordRequired}
                      placeholder={
                        passwordLocked ? "Senha protegida" : isEditing ? "Digite a nova senha" : ""
                      }
                      value={form.senha ?? ""}
                      onChange={(e) => {
                        if (initial && !clone && !e.target.value) setShowPassword(false);
                        setForm({ ...form, senha: e.target.value });
                        if (e.target.value.length >= 6)
                          setErrors((current) => ({ ...current, senha: "" }));
                      }}
                      className={`${isEditing ? "pr-20" : "pr-10"} ${requiredFieldClassName(Boolean(errors.senha))}`}
                      aria-invalid={Boolean(errors.senha)}
                    />
                    {isEditing && (
                      <button
                        type="button"
                        aria-label={
                          passwordLocked
                            ? "Desbloquear alteração de senha"
                            : "Bloquear alteração de senha"
                        }
                        title={
                          passwordLocked
                            ? "Desbloquear alteração de senha"
                            : "Bloquear alteração de senha"
                        }
                        onClick={() => {
                          setPasswordUnlocked(passwordLocked);
                          setShowPassword(false);
                          setForm((current) => ({ ...current, senha: "" }));
                          setErrors((current) => ({ ...current, senha: "" }));
                          if (passwordLocked)
                            requestAnimationFrame(() => passwordRef.current?.focus());
                        }}
                        className={`absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-muted-foreground transition ${passwordLocked ? "hover:text-blue-600" : "hover:text-red-600"}`}
                      >
                        {passwordLocked ? (
                          <Lock className="h-4 w-4" />
                        ) : (
                          <LockOpen className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    {canShowPassword && (
                      <button
                        type="button"
                        onClick={() => setShowPassword((current) => !current)}
                        className={`absolute ${isEditing ? "right-11" : "right-3"} top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-muted-foreground transition hover:text-foreground`}
                        aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                        title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    )}
                  </div>
                </Field>
              </div>
            </div>
          </div>
        </fieldset>
        {initial && !clone && entitlements.data?.features.chat === true && (
          <div className="mt-4">
            <MembershipVacationEditor
              membershipId={initial.id}
              readOnly={readOnly}
              onChange={(vacation, valid, error) => {
                setForm((current) => ({ ...current, vacation }));
                setVacationValid(valid);
                setVacationError(error);
              }}
            />
          </div>
        )}
      </Modal>
      {photoCrop.dialog}
      <AtendenteCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(avatarUrl) => {
          photoCrop.choose(avatarUrl);
          setCameraOpen(false);
        }}
      />
      <PhotoPreviewModal
        open={photoPreviewOpen}
        title={form.nome ? `Foto de ${form.nome}` : "Foto do Atendente"}
        src={form.avatarUrl}
        onClose={() => setPhotoPreviewOpen(false)}
      />
    </>
  );
}

function PhotoMenuButton({
  icon,
  onClick,
  children,
  className = "",
}: {
  icon: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={
        "flex w-full items-center gap-3 px-4 py-2 text-left text-foreground transition hover:bg-surface-1 " +
        className
      }
      onClick={onClick}
    >
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </button>
  );
}

function FloatingPhotoMenu({
  open,
  anchorRef,
  onClose,
  children,
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = React.useState({ top: 0, left: 0 });

  React.useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      setPosition({
        top: Math.min(window.innerHeight - 220, rect.bottom + 8),
        left: Math.max(12, Math.min(window.innerWidth - 204, rect.left)),
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, open]);

  useSelectorDismiss(open, [menuRef, anchorRef], onClose);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[260] w-48 rounded-lg border border-border bg-card py-2 text-sm shadow-xl"
      style={{ top: position.top, left: position.left }}
    >
      {children}
    </div>,
    document.body,
  );
}

function AtendenteCameraModal({
  open,
  onClose,
  onCapture,
}: {
  open: boolean;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError(null);

    const stopCamera = () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      })
      .catch(() => {
        setError("Não foi possível acessar a câmera neste dispositivo.");
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("A câmera ainda não está pronta.");
      return;
    }
    const maxSize = 2048;
    const ratio = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Não foi possível capturar a imagem.");
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    onCapture(canvas.toDataURL("image/jpeg", 0.82));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tirar Foto"
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" onClick={capture} disabled={!!error}>
            Capturar
          </Button>
        </>
      }
    >
      {error ? (
        <div className="rounded-lg border border-border bg-surface-1 p-6 text-center text-sm text-muted-foreground">
          {error}
        </div>
      ) : (
        <video
          ref={videoRef}
          playsInline
          muted
          className="aspect-video w-full rounded-lg border border-border bg-black object-cover"
        />
      )}
    </Modal>
  );
}

function PhotoPreviewModal({
  open,
  title,
  src,
  onClose,
}: {
  open: boolean;
  title: string;
  src?: string | null;
  onClose: () => void;
}) {
  return (
    <Modal open={open && !!src} onClose={onClose} title={title} size="md">
      <div className="flex justify-center">
        {src && (
          <img
            src={src}
            alt={title}
            className="max-h-[70vh] w-full max-w-sm rounded-xl border border-border object-contain"
          />
        )}
      </div>
    </Modal>
  );
}

function syncSessionUserFromMembership(
  membership: ApiUserMembership,
  currentUserId: string | undefined,
  updateSession: ReturnType<typeof capturePresentedSessionUpdater>,
) {
  if (!currentUserId || membership.user.id !== currentUserId) return;
  updateSession((state) => ({
    user: state.user
      ? {
          ...state.user,
          nome: membership.user.name,
          email: membership.user.email,
          avatarUrl: membership.user.avatarUrl ?? undefined,
        }
      : state.user,
  }));
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </Select>
    </label>
  );
}

function toAtendente(membership: ApiUserMembership): Atendente {
  const active = membership.status === "ACTIVE" && membership.user.status === "ACTIVE";
  return {
    id: membership.id,
    userId: membership.user.id,
    nome:
      membership.presentationName?.trim() ||
      membership.user.presentationName?.trim() ||
      membership.user.name,
    email: membership.user.email,
    cargo: membership.role.name,
    perfilId: membership.role.id,
    perfilKey: membership.role.key,
    status: active ? "online" : "offline",
    csat: 0,
    emAtendimento: 0,
    resolvidas: 0,
    ativo: active,
    avatarUrl: membership.user.avatarUrl ?? undefined,
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt,
    lastAccessAt: membership.lastAccessAt,
    vacationEnabled: membership.vacationEnabled,
  };
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(new Date(value))
    .replace(",", "");
}

function RoleName({ role }: { role?: { name: string; metadata?: unknown } }) {
  const color = (role?.metadata as { color?: string } | null)?.color ?? "#3B82F6";
  return (
    <>
      {role && (
        <span
          aria-hidden="true"
          data-profile-color
          style={{ backgroundColor: color }}
          className="h-2 w-2 shrink-0 rounded-full"
        />
      )}
      <span className="truncate">{role?.name ?? "-"}</span>
    </>
  );
}
