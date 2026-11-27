import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import {
  productItemChoice,
  chooseProductItems,
  isChatProduct,
  type ProductItemChoice,
} from "@/lib/product-item-choice";
import { Switch } from "@/components/ui/switch";
import { RecordCard } from "@/components/trixus-library";
import { showRequiredFieldsToast } from "@/lib/required-fields";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import "@/components/product-editor.css";
import {
  Select as ProductStatusSelect,
  SelectTrigger as ProductStatusTrigger,
  SelectValue as ProductStatusValue,
  SelectContent as ProductStatusContent,
  SelectItem as ProductStatusItem,
} from "@/components/ui/select";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { ExportExcelButton } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { useRegistrationBackLink } from "@/hooks/use-app-shell-navigation";
import { registrationSaveLabel } from "@/lib/registration-button";
import { redirect as rootScreenRedirect } from "@tanstack/react-router";
import { usePlatformCapabilities } from "@/hooks/use-platform-capabilities";
import { catalogProductDraft } from "@/lib/product-catalog-api";
import { CatalogIcon as ProductIcon, CatalogIconPicker } from "@/components/catalog-icon-picker";
import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Copy,
  Eye,
  Pencil,
  Plus,
  Trash2,
  LayoutGrid,
  List,
  Package,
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
import { Modal, ConfirmDialog } from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { platformApi } from "@/lib/trixus-api";
import type {
  CatalogProduct,
  CatalogProductInput,
  CatalogItemKind,
} from "@/lib/product-catalog-api";

export const Route = createFileRoute("/admin/produtos")({
  beforeLoad: ({ search }) => {
    throw rootScreenRedirect({
      to: "/assinaturas/produtos",
      search: search as never,
      replace: true,
    });
  },
  component: ProductsPage,
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
});
const labels = { ACTIVE: "Ativo", INACTIVE: "Inativo", SUSPENDED: "Suspenso" };
const kinds: Record<CatalogItemKind, string> = {
  USERS: "Por usuário",
  CONNECTIONS: "Instâncias",
  TENANT_LICENSE: "Licença geral na tenant",
};
const blank = (): CatalogProductInput => ({
  name: "",
  description: "",
  icon: "Package",
  status: "ACTIVE",
  items: [{ name: "Usuários", icon: "Users", kind: "USERS" }],
});

export function ProductsPage() {
  const manualRefresh = useManualRefresh();
  const showRegistrationReturn = useRegistrationBackLink();
  const capabilities = usePlatformCapabilities();
  const canViewAdvanced =
    capabilities.can("platform.plans.read") ||
    capabilities.can("platform.plans.create") ||
    capabilities.can("platform.plans.update");
  const [viewMode, setViewMode] = React.useState<"cards" | "list">("cards");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [loading, setLoading] = React.useState(true);
  const [products, setProducts] = React.useState<CatalogProduct[]>([]);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [form, setForm] = React.useState<CatalogProductInput | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [viewing, setViewing] = React.useState<CatalogProduct | null>(null);
  const [archiving, setArchiving] = React.useState<CatalogProduct | null>(null);
  const [advancedEnabled, setAdvancedEnabled] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async (background = false, propagate = false) => {
    if (!background) setLoading(true);
    try {
      setProducts(await platformApi.products());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      if (propagate) throw e;
    } finally {
      setLoading(false);
    }
  }, []);
  React.useEffect(() => {
    void load();
  }, [load]);
  const visible = products.filter(
    (p) =>
      (!status || p.status === status) &&
      searchTextMatches(p.name.toLocaleLowerCase("pt-BR"), query.toLocaleLowerCase("pt-BR")),
  );
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  React.useEffect(() => setPage(1), [query, status, pageSize]);
  React.useEffect(() => setPage((current) => Math.min(current, totalPages)), [totalPages]);
  function open(product?: CatalogProduct, duplicate = false) {
    setAdvancedEnabled(Boolean(product?.moduleKey));
    setEditingId(product && !duplicate ? product.id : null);
    setForm(product ? catalogProductDraft(product, duplicate) : blank());
    setError(null);
    setRequiredAttempted(false);
  }
  const [requiredAttempted, setRequiredAttempted] = React.useState(false);
  async function save() {
    if (!form || saving) return;
    const pendingFields = [
      ...(!form.name.trim() ? ["Nome do produto"] : []),
      ...(!form.description.trim() ? ["Descrição do produto"] : []),
      ...(advancedEnabled && !form.moduleKey ? ["Vincular ao Módulo"] : []),
      ...(advancedEnabled &&
      (!productItemChoice(form) ||
        (isChatProduct(form.moduleKey) && productItemChoice(form) !== "USERS_CONNECTIONS"))
        ? ["Tipo da Licença"]
        : []),
      ...form.items.flatMap((item, index) =>
        !item.name.trim() ? [`Descrição do item ${index + 1}`] : [],
      ),
    ];
    if (pendingFields.length) {
      setRequiredAttempted(true);
      showRequiredFieldsToast(pendingFields);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingId) await platformApi.updateProduct(editingId, form);
      else await platformApi.createProduct(form);
      setForm(null);
      toast.success("Produto salvo.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const renderActions = (product: CatalogProduct) => (
    <div data-record-actions className="mt-auto flex justify-end gap-2 border-t border-border pt-3">
      <RecordActionGroup>
        {[
          {
            permission: "platform.plans.read",
            label: "Visualizar",
            Icon: Eye,
            action: () => setViewing(product),
          },
          {
            permission: "platform.plans.create",
            label: "Duplicar",
            Icon: Copy,
            action: () => open(product, true),
          },
          {
            permission: "platform.plans.update",
            label: "Editar",
            Icon: Pencil,
            action: () => open(product),
          },
          {
            permission: "platform.plans.archive",
            label: "Arquivar",
            Icon: Trash2,
            action: () => setArchiving(product),
          },
        ]
          .filter((item) => capabilities.can(item.permission))
          .map(({ label, Icon, action }) => (
            <RecordAction
              key={label}
              icon={<Icon />}
              label={label}
              danger={Icon === Trash2}
              className={Icon === Trash2 ? "trash-action action-hover-destructive" : ""}
              title={`${label} ${product.name}`}
              ariaLabel={`${label} ${product.name}`}
              onClick={action}
            />
          ))}
      </RecordActionGroup>
    </div>
  );
  const pagination = (
    <GridPaginationFooter
      visible={pageRows.length}
      total={visible.length}
      page={currentPage}
      totalPages={totalPages}
      pageSize={pageSize}
      onPage={setPage}
      onPageSize={setPageSize}
      ariaLabelPrefix="produtos"
    />
  );
  return (
    <AdminContainer>
      {showRegistrationReturn && (
        <Link
          to="/cadastros"
          className="mb-3 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Todos os cadastros
        </Link>
      )}
      <SectionHeader
        title="Produtos"
        subtitle={recordCountLabel(products.length)}
        actions={
          <>
            <Button
              variant="primary"
              disabled={!capabilities.can("platform.plans.create")}
              onClick={() => open()}
            >
              <Plus className="h-4 w-4" /> Novo produto
            </Button>
          </>
        }
      />
      <Card className="mb-3">
        <FilterGrid
          data-products-filters
          className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,0.4fr)_auto] items-end gap-3"
        >
          <Field label="Busca">
            <SearchInput value={query} onChange={setQuery} placeholder="Buscar produto..." />
          </Field>
          <Field label="Situação">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todos</option>
              {Object.entries(labels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {(query || status) && (
            <ClearFiltersButton
              onClick={() => {
                setQuery("");
                setStatus("");
              }}
            />
          )}
        </FilterGrid>
      </Card>
      {error && !form && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div data-listing-toolbar className="mb-3 flex justify-end gap-1">
        <ExportExcelButton
          fileName="produtos"
          headers={["Produto", "Descrição", "Situação"]}
          rows={pageRows.map((p) => [p.name, p.description, labels[p.status]])}
          disabled={loading || Boolean(error) || !capabilities.can("platform.plans.read")}
        />
        <PresentationToggleButton
          mode="cards"
          data-presentation-toggle
          size="icon"
          variant={viewMode === "cards" ? "primary" : "secondary"}
          title="Cards"
          aria-label="Visualizar produtos em cards"
          aria-pressed={viewMode === "cards"}
          onClick={() => setViewMode("cards")}
        />
        <PresentationToggleButton
          mode="list"
          data-presentation-toggle
          size="icon"
          variant={viewMode === "list" ? "primary" : "secondary"}
          title="Lista"
          aria-label="Visualizar produtos em lista"
          aria-pressed={false}
          disabled
        />
      </div>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {loading ? (
          <Card>
            <p role="status">Carregando produtos...</p>
          </Card>
        ) : viewMode === "list" && visible.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="overflow-x-auto">
              <DataTable className="w-full text-sm">
                <DataTableHead className="bg-surface-2 text-xs uppercase text-muted-foreground">
                  <DataTableRow>
                    <DataTableHeaderCell className="px-4 py-3 text-left">
                      Produto
                    </DataTableHeaderCell>
                    <DataTableHeaderCell className="px-4 py-3 text-left">
                      Descrição
                    </DataTableHeaderCell>
                    <DataTableHeaderCell className="px-4 py-3 text-left">
                      Situação
                    </DataTableHeaderCell>
                    <RecordActionsHeader className="px-4 py-3 text-center">
                      Ações
                    </RecordActionsHeader>
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody>
                  {pageRows.map((product) => (
                    <DataTableRow
                      key={product.id}
                      className="border-t border-border hover:bg-surface-1"
                    >
                      <DataTableCell className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ProductIcon name={product.icon} className="h-5 w-5 shrink-0" />
                          <span className="font-medium">
                            {product.name}
                            {product.registrationNumber != null && (
                              <span className="ml-2 text-xs text-muted-foreground">
                                Nº {product.registrationNumber}
                              </span>
                            )}
                          </span>
                        </div>
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">{product.description}</DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        <Badge
                          tone={
                            product.status === "ACTIVE"
                              ? "success"
                              : product.status === "SUSPENDED"
                                ? "warning"
                                : "destructive"
                          }
                        >
                          {labels[product.status]}
                        </Badge>
                      </DataTableCell>
                      <DataTableCell
                        data-record-actions
                        className="px-4 py-3 [&>div]:!mt-0 [&>div]:!border-0 [&>div]:!pt-0 [&>div]:!justify-center"
                      >
                        <RecordActionGroup>{renderActions(product)}</RecordActionGroup>
                      </DataTableCell>
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </div>
            {pagination}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pageRows.map((product) => (
              <RecordCard key={product.id} className="flex min-w-0 flex-col">
                <div className="flex items-start gap-3 pb-4">
                  <div className="rounded-xl bg-muted p-3">
                    <ProductIcon name={product.icon} className="h-8 w-8" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold">{product.name}</h2>
                    {product.registrationNumber != null && (
                      <p className="text-xs text-muted-foreground">
                        Nº {product.registrationNumber}
                      </p>
                    )}
                    <p className="mt-1 break-words text-sm text-muted-foreground">
                      {product.description}
                    </p>
                  </div>
                  <Badge
                    tone={
                      product.status === "ACTIVE"
                        ? "success"
                        : product.status === "SUSPENDED"
                          ? "warning"
                          : "destructive"
                    }
                  >
                    {labels[product.status]}
                  </Badge>
                </div>
                {canViewAdvanced && (product.moduleKey || product.items.length > 0) && (
                  <dl className="mb-3 flex items-center justify-between gap-2 whitespace-nowrap text-xs">
                    {product.moduleKey && (
                      <div className="flex items-center gap-1">
                        <dt className="text-muted-foreground">Módulo:</dt>
                        <dd>
                          {(
                            {
                              chat: "Chat",
                              campaigns: "Chat",
                              tickets: "Chamados",
                              telemetry: "Telemetria",
                              financial: "Financeiro",
                              subscriptions: "Assinaturas",
                            } as Record<string, string>
                          )[product.moduleKey] ?? product.moduleKey}
                        </dd>
                      </div>
                    )}
                    {product.items.length > 0 && (
                      <div className="flex items-center gap-1">
                        <dt className="text-muted-foreground">Tipo da Licença:</dt>
                        <dd>
                          {productItemChoice(product) === "USERS_CONNECTIONS"
                            ? "Usuário + Instância"
                            : [...new Set(product.items.map((item) => kinds[item.kind]))].join(
                                " / ",
                              )}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
                {renderActions(product)}
              </RecordCard>
            ))}
          </div>
        )}
        {!loading && viewMode === "cards" && visible.length > 0 && (
          <div className="mt-3 overflow-hidden rounded-xl border border-border">{pagination}</div>
        )}
        {!loading && !visible.length && !error && (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title="Nenhum produto encontrado"
            description="Ajuste os filtros ou cadastre um novo produto."
          />
        )}
      </RefreshContent>
      <Modal
        open={Boolean(form)}
        onClose={() => {
          if (!saving) setForm(null);
        }}
        title={editingId ? "Editar Produto" : "Novo Produto"}
        size="lg"
        className="product-editor-modal"
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void save()} disabled={saving}>
              {saving ? "Salvando..." : registrationSaveLabel(Boolean(editingId))}
            </Button>
          </>
        }
      >
        {form && (
          <div className="product-editor space-y-3">
            <section
              className="product-editor-information"
              aria-labelledby="product-information-title"
            >
              <h3 id="product-information-title" className="mb-3 text-sm font-semibold">
                Informações do produto
              </h3>
              <div className="product-editor-information-grid">
                <div className="product-editor-icon">
                  <CatalogIconPicker
                    preview
                    label="Alterar ícone"
                    value={form.icon}
                    onChange={(icon) => setForm({ ...form, icon })}
                  />
                </div>
                <div className="product-editor-name">
                  <Field label="Nome do produto *">
                    <Input
                      aria-label="Nome do produto"
                      aria-invalid={requiredAttempted && !form.name.trim()}
                      value={form.name}
                      maxLength={120}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="product-editor-status">
                  <Field label="Status *" asLabel={false}>
                    <ProductStatusSelect
                      value={form.status}
                      onValueChange={(value) =>
                        setForm({ ...form, status: value as CatalogProductInput["status"] })
                      }
                    >
                      <ProductStatusTrigger
                        aria-label="Status do produto"
                        className="h-10 rounded-lg border-border bg-surface-1 text-sm"
                      >
                        <ProductStatusValue />
                      </ProductStatusTrigger>
                      <ProductStatusContent className="z-[450]" position="popper">
                        {Object.entries(labels).map(([key, label]) => (
                          <ProductStatusItem key={key} value={key}>
                            <span className="inline-flex items-center gap-2">
                              <span
                                aria-hidden="true"
                                className={`h-2.5 w-2.5 shrink-0 rounded-full ${key === "ACTIVE" ? "bg-emerald-500" : key === "SUSPENDED" ? "bg-amber-500" : "bg-red-500"}`}
                              />
                              {label}
                            </span>
                          </ProductStatusItem>
                        ))}
                      </ProductStatusContent>
                    </ProductStatusSelect>
                  </Field>
                </div>
                <div className="product-editor-description">
                  <Field label="Descrição do produto *">
                    <Input
                      aria-label="Descrição do produto"
                      aria-invalid={requiredAttempted && !form.description.trim()}
                      value={form.description}
                      maxLength={1000}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
            </section>
            {canViewAdvanced && (
              <section
                aria-labelledby="product-advanced-title"
                className="space-y-3 border-t border-border pt-3"
              >
                <label className="flex items-center gap-2">
                  <Switch
                    aria-label="Configurações avançadas"
                    checked={advancedEnabled}
                    onCheckedChange={setAdvancedEnabled}
                  />
                  <span id="product-advanced-title" className="text-sm font-semibold">
                    Configurações avançadas
                  </span>
                </label>
                {advancedEnabled && (
                  <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                    <Field label="Vincular ao Módulo *">
                      <ProductStatusSelect
                        value={form.moduleKey === "campaigns" ? "chat" : (form.moduleKey ?? "")}
                        onValueChange={(moduleKey) => {
                          setForm({
                            ...form,
                            moduleKey,
                            items: isChatProduct(moduleKey)
                              ? chooseProductItems({ ...form, moduleKey }, "USERS_CONNECTIONS")
                              : productItemChoice(form) === "USERS_CONNECTIONS"
                                ? chooseProductItems(form, "USERS")
                                : form.items,
                          });
                        }}
                      >
                        <ProductStatusTrigger aria-label="Vincular ao Módulo">
                          <ProductStatusValue placeholder="Selecione..." />
                        </ProductStatusTrigger>
                        <ProductStatusContent
                          position="popper"
                          align="start"
                          className="z-[450] !min-w-0 !w-[var(--radix-select-trigger-width)] !max-w-[var(--radix-select-trigger-width)]"
                        >
                          <ProductStatusItem value="chat">Chat</ProductStatusItem>
                          <ProductStatusItem value="tickets">Chamados</ProductStatusItem>
                          <ProductStatusItem value="telemetry">Telemetria</ProductStatusItem>
                        </ProductStatusContent>
                      </ProductStatusSelect>
                    </Field>
                    <Field label="Tipo da Licença *">
                      <ProductStatusSelect
                        disabled={!form.moduleKey}
                        value={form.moduleKey ? productItemChoice(form) : ""}
                        onValueChange={(kind) =>
                          setForm({
                            ...form,
                            items: chooseProductItems(form, kind as ProductItemChoice),
                          })
                        }
                      >
                        <ProductStatusTrigger aria-label="Tipo da Licença">
                          <ProductStatusValue placeholder="Selecione..." />
                        </ProductStatusTrigger>
                        <ProductStatusContent className="z-[450]" position="popper">
                          {!isChatProduct(form.moduleKey) && (
                            <ProductStatusItem value="USERS">
                              <span className="inline-flex items-center gap-2">
                                <ProductIcon name="Users" className="h-4 w-4" />
                                Por usuário
                              </span>
                            </ProductStatusItem>
                          )}
                          {isChatProduct(form.moduleKey) && (
                            <ProductStatusItem value="USERS_CONNECTIONS">
                              <span className="inline-flex items-center gap-2">
                                <ProductIcon name="Users" className="h-4 w-4" />
                                <ProductIcon name="Layers3" className="h-4 w-4" />
                                Usuário + Instância
                              </span>
                            </ProductStatusItem>
                          )}
                          {!isChatProduct(form.moduleKey) && (
                            <ProductStatusItem value="TENANT_LICENSE">
                              <span className="inline-flex items-center gap-2">
                                <ProductIcon name="KeyRound" className="h-4 w-4" />
                                Licença geral na tenant
                              </span>
                            </ProductStatusItem>
                          )}
                        </ProductStatusContent>
                      </ProductStatusSelect>
                    </Field>
                  </div>
                )}
              </section>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title="Visualizar Produto"
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setViewing(null)}>
            Fechar
          </Button>
        }
      >
        {viewing && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <ProductIcon name={viewing.icon} />
              <h2 className="text-base font-semibold">{viewing.name}</h2>
              <Badge
                tone={
                  viewing.status === "ACTIVE"
                    ? "success"
                    : viewing.status === "SUSPENDED"
                      ? "warning"
                      : "destructive"
                }
              >
                {labels[viewing.status]}
              </Badge>
            </div>
            <p>{viewing.description}</p>
            <h3 className="border-t pt-4 font-semibold">Itens do produto</h3>
            {viewing.items.map((item) => (
              <div key={item.id} className="flex items-center gap-3 rounded-xl border p-3">
                <ProductIcon name={item.icon} />
                <div>
                  {item.name}
                  <p className="text-sm text-muted-foreground">{kinds[item.kind]}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        title="Arquivar produto?"
        description="O produto deixará de aparecer nas novas seleções. Seus itens e referências existentes serão preservados."
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await platformApi.archiveProduct(archiving.id);
            setArchiving(null);
            await load();
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </AdminContainer>
  );
}
