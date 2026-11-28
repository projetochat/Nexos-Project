import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { loadPlatformPages } from "@/lib/load-platform-pages";
import {
  Select as StatusSelect,
  SelectTrigger as StatusTrigger,
  SelectValue as StatusValue,
  SelectContent as StatusContent,
  SelectItem as StatusItem,
} from "@/components/ui/select";
import { CatalogIcon } from "@/components/catalog-icon-picker";
import { RecordCard } from "@/components/trixus-library";
import { RecordAction, RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { registrationSaveLabel } from "@/lib/registration-button";
import { redirect as rootScreenRedirect } from "@tanstack/react-router";
import { CentralAction } from "@/components/central-action";
import { planCompositionTotal, planCompositionValidationError } from "@/lib/plan-composition";
import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArchiveRestore,
  Copy,
  DollarSign,
  Eye,
  Layers3,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  Power,
  PowerOff,
  TicketCheck,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { AdminContainer } from "@/components/admin-shell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchInput,
  SectionHeader,
  Select,
} from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { ClearFiltersButton } from "@/components/trixus-library";
import { ConfirmDialog, Modal } from "@/components/trixus-library";
import { platformApi, type PlatformPlan, type PlatformPlanComposition } from "@/lib/trixus-api";
import {
  PlanCompositionEditor,
  PlanCompositionSummary,
} from "@/components/plan-composition-editor";
import type { CatalogProduct } from "@/lib/product-catalog-api";
import { DashboardDateInput } from "@/components/dashboard-filters";
import {
  formatPlatformCurrency,
  formatPlatformMoneyInput,
  maskPlatformMoney,
  parsePlatformMoneyToCents,
} from "@/lib/platform-field-formats";
import { sortByOptionLabel } from "@/lib/sort-options";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

export const Route = createFileRoute("/admin/planos")({
  beforeLoad: ({ search }) => {
    throw rootScreenRedirect({ to: "/assinaturas/planos", search: search as never, replace: true });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: PlanosAdmin,
});

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Ativo",
  SUSPENDED: "Suspenso",
  INACTIVE: "Inativo",
  DRAFT: "Rascunho",
  ARCHIVED: "Arquivado",
};

const PLAN_STATUS_OPTIONS = ["ACTIVE", "SUSPENDED", "INACTIVE", "ARCHIVED", "DRAFT"] as const;

const FEATURE_OPTIONS = [
  { key: "chat", label: "Chat", description: "Acesso ao módulo de chat", icon: MessageCircle },
  {
    key: "campaigns",
    label: "Campanhas do Chat",
    description: "Recurso de campanhas dentro do módulo Chat",
    icon: Megaphone,
  },
  {
    key: "tickets",
    label: "Chamados",
    description: "Acesso ao módulo de geração e gerenciamento de chamados",
    icon: TicketCheck,
  },
] as const;

type FeatureKey = (typeof FEATURE_OPTIONS)[number]["key"];

export function PlanosAdmin() {
  const manualRefresh = useManualRefresh();
  const [plans, setPlans] = React.useState<PlatformPlan[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [plansLoading, setPlansLoading] = React.useState(true);
  const [editing, setEditing] = React.useState<PlatformPlan | null>(null);
  const [viewing, setViewing] = React.useState<PlatformPlan | null>(null);
  const [duplicating, setDuplicating] = React.useState<PlatformPlan | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [planAction, setPlanAction] = React.useState<{
    plan: PlatformPlan;
    kind: "activate" | "deactivate" | "unarchive" | "delete";
  } | null>(null);
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");

  const load = React.useCallback((propagate = false, background = false) => {
    setError(null);
    if (!background) setPlansLoading(true);
    return loadPlatformPages((params) => platformApi.plans(params), 50)
      .then(setPlans)
      .catch((err) => {
        setError((err as Error).message);
        if (propagate) throw err;
      })
      .finally(() => setPlansLoading(false));
  }, []);

  React.useEffect(() => void load(), [load]);

  const filteredPlans = React.useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("pt-BR");
    return sortByOptionLabel(
      plans.filter((plan) => {
        const matchesQuery =
          !normalizedQuery ||
          searchTextMatches(plan.name.toLocaleLowerCase("pt-BR"), normalizedQuery) ||
          searchTextMatches(plan.code.toLocaleLowerCase("pt-BR"), normalizedQuery);
        return matchesQuery && (!statusFilter || plan.status === statusFilter);
      }),
      (plan) => plan.name,
    );
  }, [plans, query, statusFilter]);
  const hasActiveFilters = Boolean(query || statusFilter);

  function clearFilters() {
    setQuery("");
    setStatusFilter("");
  }

  return (
    <AdminContainer>
      <SectionHeader
        title="Planos"
        subtitle={recordCountLabel(plans.length)}
        actions={
          <>
            <CentralAction permission="platform.plans.create">
              <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" /> Novo plano
              </Button>
            </CentralAction>
          </>
        }
      />

      <Card className="mb-3" padding={false}>
        <FilterGrid
          className={`grid grid-cols-[minmax(0,1fr)_minmax(7rem,0.65fr)] gap-3 p-4 sm:gap-3 sm:p-5 ${
            hasActiveFilters
              ? "sm:grid-cols-[minmax(0,1fr)_220px_auto]"
              : "sm:grid-cols-[minmax(0,1fr)_220px]"
          }`}
          data-platform-filter-grid
        >
          <div className="min-w-0">
            <Field label="Busca">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Buscar por nome ou código..."
              />
            </Field>
          </div>
          <div className="min-w-0">
            <Field label="Status">
              <Select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="">Todos</option>
                {PLAN_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status] ?? status}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {hasActiveFilters && (
            <div className="col-span-2 flex justify-end sm:col-span-1 sm:items-end">
              <ClearFiltersButton onClick={clearFilters} />
            </div>
          )}
        </FilterGrid>
      </Card>

      <RefreshContent refreshing={manualRefresh.refreshing}>
        {error && <Card className="border-destructive/40 text-sm text-destructive">{error}</Card>}

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredPlans.map((plan, index) => {
            const enabledFeatures = FEATURE_OPTIONS.filter(({ key }) => plan.features[key]);
            return (
              <RecordCard
                key={plan.id}
                className="flex min-w-0 flex-col sm:min-h-[320px] overflow-hidden"
              >
                <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                  <div className="min-w-0">
                    <h3 className="break-words text-lg font-semibold">
                      {index + 1}. {plan.name}
                    </h3>
                    <div className="mt-1">
                      <Badge tone={statusTone(plan.status)}>
                        {STATUS_LABELS[plan.status] ?? plan.status}
                      </Badge>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {plan.priceCents != null && (
                      <p className="rounded-lg bg-control px-3 py-1 text-base font-semibold text-foreground sm:py-2 sm:text-lg">
                        {formatPlatformCurrency(plan.priceCents)}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground sm:hidden">
                      {plan._count?.subscriptions ?? 0}{" "}
                      {(plan._count?.subscriptions ?? 0) === 1
                        ? "assinatura vinculada."
                        : "assinaturas vinculadas."}
                    </p>
                  </div>
                </div>
                {plan.composition?.length ? (
                  <div className="mb-3">
                    {plan.composition.map((product) => (
                      <section
                        key={product.productId}
                        className="grid min-w-0 grid-cols-[minmax(0,0.72fr)_minmax(0,1.78fr)] items-center border-b border-border py-3"
                      >
                        <div className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 self-center pr-3 text-center font-semibold">
                          <CatalogIcon name={product.icon} className="h-7 w-7 shrink-0" />
                          <span className="break-words text-sm leading-5">
                            {product.productName}
                          </span>
                        </div>
                        <div className="flex min-h-[52px] min-w-0 flex-col justify-center gap-3 border-l border-border pl-3 pr-3">
                          {product.items.map((item) => (
                            <div
                              key={item.itemId}
                              className="flex min-w-0 items-center gap-2 text-sm"
                            >
                              <CatalogIcon name={item.icon} className="h-5 w-5 shrink-0" />
                              <span className="min-w-0 flex-1 break-words text-muted-foreground">
                                {item.itemName}
                              </span>
                              <span className="shrink-0 tabular-nums">
                                {item.quantity.toLocaleString("pt-BR")}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  <div className="mb-3 grid grid-cols-[minmax(0,0.72fr)_minmax(0,1.78fr)] items-center border-b border-border py-3">
                    <div className="space-y-3 pr-3">
                      {enabledFeatures.map(({ key, label, icon: Icon }) => (
                        <div
                          key={key}
                          className="flex min-h-[52px] flex-col items-center justify-center gap-1 text-center text-sm font-semibold"
                        >
                          <Icon className="h-7 w-7 shrink-0" />
                          <span className="leading-5">{label}</span>
                        </div>
                      ))}
                      {!enabledFeatures.length && (
                        <span className="text-xs text-muted-foreground">
                          Nenhum módulo habilitado.
                        </span>
                      )}
                    </div>
                    <div className="space-y-3 border-l border-border pl-3 pr-3">
                      <Limit icon={Layers3} label="Instâncias" value={plan.limits.maxConnections} />
                      <Limit icon={Users} label="Usuários" value={plan.limits.maxUsers} />
                      <Limit icon={Megaphone} label="Campanhas" value={plan.limits.maxCampaigns} />
                    </div>
                  </div>
                )}
                <p className="mt-auto hidden pb-2 pt-3 text-xs text-muted-foreground sm:block">
                  {plan._count?.subscriptions ?? 0}{" "}
                  {(plan._count?.subscriptions ?? 0) === 1
                    ? "assinatura vinculada."
                    : "assinaturas vinculadas."}
                </p>

                <div
                  data-record-actions
                  className="flex justify-end gap-1.5 border-t border-border pt-2"
                  aria-label={`Ações do plano ${plan.name}`}
                >
                  <RecordActionGroup>
                    <RecordAction
                      icon={<Eye />}
                      label={`Visualizar plano ${plan.name}`}
                      onClick={() => setViewing(plan)}
                      success
                    />
                    <CentralAction permission="platform.plans.create">
                      <RecordAction
                        icon={<Copy />}
                        label={`Duplicar plano ${plan.name}`}
                        onClick={() => setDuplicating(plan)}
                      />
                    </CentralAction>
                    <CentralAction permission="platform.plans.update">
                      <RecordAction
                        icon={<Pencil />}
                        label={`Editar plano ${plan.name}`}
                        onClick={() => setEditing(plan)}
                        className="action-hover-warning"
                      />
                    </CentralAction>
                    {plan.status === "ARCHIVED" && (
                      <CentralAction permission="platform.plans.archive">
                        <RecordAction
                          icon={<ArchiveRestore />}
                          label={`Desarquivar plano ${plan.name}`}
                          onClick={() => setPlanAction({ plan, kind: "unarchive" })}
                        />
                      </CentralAction>
                    )}
                    {plan.status === "INACTIVE" && (
                      <CentralAction permission="platform.plans.update">
                        <RecordAction
                          icon={<Power />}
                          label={`Ativar plano ${plan.name}`}
                          onClick={() => setPlanAction({ plan, kind: "activate" })}
                        />
                      </CentralAction>
                    )}
                    {(plan._count?.subscriptions ?? 0) > 0 &&
                      plan.status !== "ARCHIVED" &&
                      plan.status !== "INACTIVE" && (
                        <CentralAction permission="platform.plans.update">
                          <RecordAction
                            icon={<PowerOff />}
                            label={`Desabilitar plano ${plan.name}`}
                            onClick={() => setPlanAction({ plan, kind: "deactivate" })}
                            danger
                          />
                        </CentralAction>
                      )}
                    {(plan._count?.subscriptions ?? 0) === 0 && (
                      <CentralAction permission="platform.plans.archive">
                        <RecordAction
                          icon={<Trash2 />}
                          label={`Excluir plano ${plan.name}`}
                          onClick={() => setPlanAction({ plan, kind: "delete" })}
                          danger
                        />
                      </CentralAction>
                    )}
                  </RecordActionGroup>
                </div>
              </RecordCard>
            );
          })}
        </div>

        {plansLoading && <Card>Carregando planos...</Card>}
        {!plansLoading && !error && filteredPlans.length === 0 && (
          <EmptyState
            icon={<Layers3 className="h-5 w-5" />}
            title="Nenhum plano encontrado"
            description="Ajuste os filtros ou cadastre um novo plano."
          />
        )}
      </RefreshContent>
      <PlanForm
        open={creating || Boolean(editing) || Boolean(duplicating)}
        initial={editing ?? duplicating ?? undefined}
        forceCreate={Boolean(duplicating)}
        onClose={() => {
          setCreating(false);
          setEditing(null);
          setDuplicating(null);
        }}
        onSaved={() => {
          setCreating(false);
          setEditing(null);
          setDuplicating(null);
          load();
        }}
      />

      <PlanView plan={viewing} onClose={() => setViewing(null)} />

      <ConfirmDialog
        open={Boolean(planAction)}
        title={
          planAction?.kind === "delete"
            ? "Excluir plano?"
            : planAction?.kind === "unarchive"
              ? "Desarquivar plano?"
              : planAction?.kind === "activate"
                ? "Ativar plano?"
                : "Desabilitar plano?"
        }
        description={
          planAction?.kind === "delete"
            ? "Esta exclusão é definitiva e só é permitida porque o plano nunca foi utilizado em uma assinatura."
            : planAction?.kind === "unarchive"
              ? "O plano voltará como inativo e poderá ser editado antes de uma nova ativação."
              : planAction?.kind === "activate"
                ? "O plano voltará a ficar disponível para novas assinaturas."
                : "O plano ficará inativo para novas assinaturas. Assinaturas e Tenants existentes não serão alterados."
        }
        destructive={planAction?.kind === "delete"}
        confirmLabel={
          planAction?.kind === "delete"
            ? "Excluir"
            : planAction?.kind === "unarchive"
              ? "Desarquivar"
              : planAction?.kind === "activate"
                ? "Ativar"
                : "Desabilitar"
        }
        onClose={() => setPlanAction(null)}
        onConfirm={() => {
          if (!planAction) return;
          const request =
            planAction.kind === "delete"
              ? platformApi.deletePlan(planAction.plan.id)
              : planAction.kind === "unarchive"
                ? platformApi.unarchivePlan(planAction.plan.id)
                : planAction.kind === "activate"
                  ? platformApi.activatePlan(planAction.plan.id)
                  : platformApi.deactivatePlan(planAction.plan.id);
          request
            .then(() => {
              if (planAction.kind !== "delete")
                toast.success(
                  planAction.kind === "unarchive"
                    ? "Plano desarquivado."
                    : planAction.kind === "activate"
                      ? "Plano ativado."
                      : "Plano desabilitado.",
                );
              setPlanAction(null);
              load();
            })
            .catch((error) => toast.error((error as Error).message));
        }}
      />
    </AdminContainer>
  );
}

function PlanView({ plan, onClose }: { plan: PlatformPlan | null; onClose: () => void }) {
  const enabledFeatures = plan ? FEATURE_OPTIONS.filter(({ key }) => plan.features[key]) : [];

  return (
    <Modal
      open={Boolean(plan)}
      onClose={onClose}
      title="Visualizar Plano"
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {plan && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
            <PlanReadOnlyDetail label="Nome do plano" value={plan.name} />
            <PlanReadOnlyDetail label="Código" value={plan.code} />
            <PlanReadOnlyDetail label="Status" value={STATUS_LABELS[plan.status] ?? plan.status} />
            <PlanReadOnlyDetail label="Dias de trial" value={plan.trialDays ?? 0} />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
            <PlanReadOnlyDetail
              label="Preço do plano"
              value={
                plan.priceCents == null ? "Não informado" : formatPlatformCurrency(plan.priceCents)
              }
            />
            <PlanReadOnlyDetail label="Versão" value={plan.version ?? "Legado"} />
          </div>
          {Boolean(plan.composition?.length) && (
            <PlanCompositionSummary value={plan.composition!} />
          )}
          <div className="border-t border-border pt-5">
            <h3 className="text-base font-semibold">Limites do plano</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <PlanReadOnlyDetail
                label="Instâncias"
                value={(plan.limits.maxConnections ?? 0).toLocaleString("pt-BR")}
              />
              <PlanReadOnlyDetail
                label="Usuários"
                value={(plan.limits.maxUsers ?? 0).toLocaleString("pt-BR")}
              />
              <PlanReadOnlyDetail
                label="Campanhas"
                value={(plan.limits.maxCampaigns ?? 0).toLocaleString("pt-BR")}
              />
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <h3 className="text-base font-semibold">Módulos e funcionalidades</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {enabledFeatures.length ? (
                enabledFeatures.map(({ key, label }) => (
                  <Badge key={key} tone="success">
                    {label}
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">Nenhum módulo habilitado.</span>
              )}
            </div>
          </div>

          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            {(plan._count?.subscriptions ?? 0).toLocaleString("pt-BR")}{" "}
            {(plan._count?.subscriptions ?? 0) === 1
              ? "assinatura vinculada."
              : "assinaturas vinculadas."}
          </p>
        </div>
      )}
    </Modal>
  );
}

function PlanReadOnlyDetail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface-2 px-3 py-2.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-sm font-medium">{value}</p>
    </div>
  );
}

const DEFAULT_FEATURES: Record<string, boolean> = {
  chat: true,
  campaigns: true,
  tickets: true,
};

const DEFAULT_LIMITS: Record<string, number> = {
  maxUsers: 3,
  maxConnections: 1,
  maxCampaigns: 0,
};

export function PlanForm({
  open,
  initial,
  forceCreate = false,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial?: PlatformPlan;
  forceCreate?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = React.useState("");
  const [status, setStatus] = React.useState<"ACTIVE" | "SUSPENDED" | "INACTIVE">("ACTIVE");
  const [trialDays, setTrialDays] = React.useState(0);
  const [features, setFeatures] = React.useState<Record<string, boolean>>(DEFAULT_FEATURES);
  const [limits, setLimits] = React.useState<Record<string, number>>(DEFAULT_LIMITS);
  const [errors, setErrors] = React.useState<Record<string, boolean>>({});
  const [saving, setSaving] = React.useState(false);
  const [composition, setComposition] = React.useState<PlatformPlanComposition[]>([]);
  const [products, setProducts] = React.useState<CatalogProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = React.useState(false);
  const [catalogError, setCatalogError] = React.useState<string | null>(null);
  const [effectiveAt, setEffectiveAt] = React.useState("");
  const [price, setPrice] = React.useState("");
  const [billingPeriod, setBillingPeriod] = React.useState<"MONTHLY" | "YEARLY" | "MANUAL">(
    "MONTHLY",
  );

  React.useEffect(() => {
    setErrors({});
    setName(forceCreate && initial ? `${initial.name} - Cópia` : (initial?.name ?? ""));
    setStatus(normalizeEditablePlanStatus(initial?.status));
    setTrialDays(initial?.trialDays ?? 0);
    setFeatures({ ...DEFAULT_FEATURES, ...(initial?.features ?? {}) });
    setLimits({ ...DEFAULT_LIMITS, ...(initial?.limits ?? {}) });
    setComposition(initial?.composition ? structuredClone(initial.composition) : []);
    setEffectiveAt(initial?.effectiveAt?.slice(0, 10) ?? "");
    setPrice(initial?.priceCents == null ? "" : formatPlatformMoneyInput(initial.priceCents));
    setBillingPeriod(
      initial?.billingPeriod === "YEARLY"
        ? "YEARLY"
        : initial?.billingPeriod === "MANUAL"
          ? "MANUAL"
          : "MONTHLY",
    );
  }, [forceCreate, initial, open]);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    setCatalogLoading(true);
    setCatalogError(null);
    platformApi
      .products()
      .then((items) => {
        if (active) setProducts(items);
      })
      .catch((error) => {
        if (active)
          setCatalogError((error as Error).message || "Não foi possível carregar os produtos.");
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  React.useEffect(() => {
    if (!name.trim()) return;
    setErrors((current) => {
      const next = { ...current };
      delete next.name;
      return next;
    });
  }, [name]);
  React.useEffect(() => {
    if (!price.trim()) return;
    setErrors((current) => {
      const next = { ...current };
      delete next.price;
      return next;
    });
  }, [price]);

  function setLimit(key: string, value: string) {
    const parsed = Number(value);
    setLimits((current) => ({ ...current, [key]: Number.isFinite(parsed) ? parsed : 0 }));
  }

  function setFeature(key: FeatureKey, enabled: boolean) {
    setFeatures((current) => ({ ...current, [key]: enabled }));
  }

  async function save() {
    try {
      const visibleLimits = [limits.maxUsers, limits.maxConnections, limits.maxCampaigns];
      const missingName = !name.trim();
      const missingPrice = (!initial || composition.length > 0) && !price.trim();
      if (missingName || missingPrice) {
        setErrors({
          ...(missingName ? { name: true } : {}),
          ...(missingPrice ? { price: true } : {}),
        });
        showRequiredFieldsToast([
          ...(missingName ? ["Nome do plano"] : []),
          ...(missingPrice ? ["Preço do plano"] : []),
        ]);
        return;
      }
      if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 90) {
        throw new Error("Informe uma quantidade válida de dias de trial.");
      }
      if (visibleLimits.some((value) => !Number.isInteger(value) || value < 0)) {
        throw new Error("Os limites devem ser números inteiros iguais ou maiores que zero.");
      }

      const compositionError = planCompositionValidationError(composition);
      if (compositionError) throw new Error(compositionError);
      const priceCents = price.trim() ? parsePlatformMoneyToCents(price) : undefined;
      if (priceCents != null && !Number.isSafeInteger(priceCents))
        throw new Error("Preço do plano inválido.");
      const compositionInput = (value: PlatformPlanComposition[]) =>
        value.map((product) => ({
          productId: product.productId,
          items: product.items.map(({ itemId, quantity, referencePriceCents }) => ({
            itemId,
            quantity,
            referencePriceCents,
          })),
        }));
      const nextComposition = compositionInput(composition);
      const compositionChanged =
        JSON.stringify(nextComposition) !==
        JSON.stringify(compositionInput(initial?.composition ?? []));
      const payload = {
        name: name.trim(),
        status,
        trialDays,
        features,
        limits,
        billingPeriod,
        ...(priceCents == null ? {} : { priceCents }),
        ...(effectiveAt ? { effectiveAt: new Date(`${effectiveAt}T12:00:00`).toISOString() } : {}),
        ...(compositionChanged || (forceCreate && composition.length)
          ? { composition: nextComposition }
          : {}),
      };
      setSaving(true);
      if (initial && !forceCreate) {
        await platformApi.updatePlan(
          initial.id,
          payload as Parameters<typeof platformApi.updatePlan>[1],
        );
      } else {
        await platformApi.createPlan({
          ...payload,
          status: status as "ACTIVE",
        });
      }
      toast.success(initial && !forceCreate ? "Plano atualizado." : "Plano criado.");
      onSaved();
    } catch (error) {
      toast.error((error as Error).message || "Configuração do plano inválida.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial && !forceCreate ? "Editar Plano" : "Novo Plano"}
      size="lg"
      className="!w-full !max-w-none h-[calc(100dvh-1rem)] sm:!w-[93.5%] sm:!max-w-[628.32px] sm:h-auto"
      footer={
        <div className="w-full">
          <div className="mb-3 grid grid-cols-2 gap-3 rounded-xl border border-border bg-control p-3">
            <div className="flex min-w-0 items-end gap-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <DollarSign className="h-[18px] w-[18px] sm:h-6 sm:w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <Field label="Total do Plano (referência)">
                  <Input
                    readOnly
                    value={formatPlatformCurrency(planCompositionTotal(composition))}
                    aria-label="Total do Plano (referência)"
                  />
                </Field>
              </div>
            </div>
            <div className="flex min-w-0 items-end gap-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                <DollarSign className="h-[18px] w-[18px] sm:h-6 sm:w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <Field label="Preço do Plano *">
                  <Input
                    inputMode="decimal"
                    aria-label="Preço do plano"
                    className="!bg-white text-slate-900"
                    placeholder="0,00"
                    value={price}
                    aria-invalid={Boolean(errors.price)}
                    onChange={(event) => {
                      setPrice(maskPlatformMoney(event.target.value));
                      setErrors((current) => ({ ...current, price: false }));
                    }}
                  />
                </Field>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              className="save-action-button"
              disabled={saving}
              onClick={save}
            >
              {saving ? "Salvando..." : registrationSaveLabel(Boolean(initial) && !forceCreate)}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-[125px_minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,30fr)_minmax(0,70fr)]">
        <Field label="Status *">
          <PlanStatusSelect value={status} onChange={setStatus} />
        </Field>
        <Field label="Nome do plano *">
          <Input
            value={name}
            placeholder="Ex.: Basic, Profissional..."
            onChange={(event) => setName(event.target.value)}
            className={requiredFieldClassName(Boolean(errors.name))}
            aria-invalid={Boolean(errors.name)}
          />
        </Field>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label="Dias de trial">
          <NumberInput
            min={0}
            max={90}
            step={1}
            value={trialDays}
            onChange={(event) => setTrialDays(Number(event.target.value))}
          />
        </Field>
        <Field label="Data de vigor do plano">
          <DashboardDateInput value={effectiveAt} readOnly={false} onChange={setEffectiveAt} />
        </Field>
      </div>

      <PlanCompositionEditor
        value={composition}
        products={products}
        loading={catalogLoading}
        error={catalogError}
        onChange={(next) => {
          setComposition(next);
          const chat = next.find(
            (product) => product.moduleKey === "chat" || product.moduleKey === "campaigns",
          );
          const connections = chat?.items.find((item) => item.kind === "CONNECTIONS");
          if (connections) setLimit("maxConnections", String(connections.quantity));
        }}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        Alterações neste plano valem para novas contratações. Contratos existentes preservam a
        composição vendida.
      </p>
    </Modal>
  );
}

function LimitField({
  icon: Icon,
  label,
  value,
  onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-3 rounded-xl border border-border bg-surface-1 p-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>
        <NumberInput
          min={0}
          step={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
    </label>
  );
}

type EditablePlanStatus = "ACTIVE" | "SUSPENDED" | "INACTIVE";

function PlanStatusSelect({
  value,
  onChange,
}: {
  value: EditablePlanStatus;
  onChange: (value: EditablePlanStatus) => void;
}) {
  return (
    <StatusSelect value={value} onValueChange={(next) => onChange(next as EditablePlanStatus)}>
      <StatusTrigger aria-label="Status" className="h-10 min-h-10">
        <StatusValue />
      </StatusTrigger>
      <StatusContent position="popper" className="z-[450]">
        {(
          [
            ["ACTIVE", "Ativo", "bg-success"],
            ["SUSPENDED", "Suspenso", "bg-warning"],
            ["INACTIVE", "Inativo", "bg-destructive"],
          ] as const
        ).map(([status, label, color]) => (
          <StatusItem key={status} value={status}>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${color}`} />
              {label}
            </span>
          </StatusItem>
        ))}
      </StatusContent>
    </StatusSelect>
  );
}

function normalizeEditablePlanStatus(status?: string): EditablePlanStatus {
  if (status === "SUSPENDED") return "SUSPENDED";
  if (["INACTIVE", "DRAFT", "ARCHIVED"].includes(status ?? "")) return "INACTIVE";
  return "ACTIVE";
}

function Limit({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number | undefined;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-2 text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </span>
      <span className="font-mono text-xs">{(value ?? 0).toLocaleString("pt-BR")}</span>
    </div>
  );
}

function statusTone(status: string): "success" | "warning" | "destructive" | "default" {
  if (status === "ACTIVE") return "success";
  if (status === "SUSPENDED") return "warning";
  if (["INACTIVE", "DRAFT", "ARCHIVED"].includes(status)) return "destructive";
  return "default";
}
