import { PhoneInput, EmailInput, NumberInput } from "@/components/trixus-library/typed-inputs";
import { ColorInput } from "@/components/trixus-library/color-input";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { RecordCard, RecordCardSection, RecordCardFooter } from "@/components/trixus-library";
import { RecordAction, PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/record-actions-header";
import { FilterGrid } from "@/components/filter-grid";
import { recordCountLabel } from "@/lib/record-count-label";
import { RefreshButton, RefreshLoading, RefreshContent } from "@/components/refresh-button";
import { useManualRefresh } from "@/hooks/use-manual-refresh";
import { ClearFiltersButton } from "@/components/clear-filters-button";
import { ExportExcelButton } from "@/components/export-excel-button";
import { registrationSaveLabel } from "@/lib/registration-button";
import { DashboardEditorModal } from "@/components/dashboard-editor-modal";
import { CountryCodeSelect } from "@/modules/directory/contacts";
import {
  ProfilePhotoMenu,
  ProfilePhotoMenuButton,
  ProfilePhotoPreviewModal,
  ProfileCameraModal,
} from "@/components/profile-photo-controls";
import { usePhotoCropper } from "@/hooks/use-photo-cropper";
import * as React from "react";
import {
  Eye,
  EyeOff,
  Copy,
  Pencil,
  Trash2,
  Plus,
  Camera,
  Search,
  FilterX,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Building2,
  Users,
  MessageSquare,
  Ticket,
  Settings,
  Menu,
  Home,
  MapPin,
  Upload,
  Paperclip,
  Send,
  CheckCheck,
  GripVertical,
  RotateCcw,
  Loader2,
  Check,
  Info,
  AlertTriangle,
  FileText,
  Bell,
  Lock,
  Car,
  Download,
  Maximize2,
} from "lucide-react";
import {
  Button,
  Card,
  Field,
  Input,
  Select,
  Textarea,
  SearchInput,
  Badge,
  Avatar,
  Alert,
  Skeleton,
  KPI,
  SectionHeader,
} from "@/components/ui-kit";
import { Modal, ConfirmDialog } from "@/components/modal";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import { DashboardComponentRenderer } from "@/components/dashboard-component-renderer";
import {
  DASHBOARD_VISUALIZATIONS,
  type DashboardVisualization,
  type DashboardComponentConfig,
} from "@/lib/dashboard-components";
import { maskCnpj, maskBrazilPhone, onlyDigits } from "@/lib/input-masks";
import { toast } from "sonner";

export const ELEMENT_CONTEXTS = [
  {
    id: "fundamentos",
    label: "Fundamentos",
    description: "Cores, tipografia, bordas, espaçamentos e medidas.",
  },
  {
    id: "campos",
    label: "Campos",
    description: "Texto, pesquisa, seleção, máscaras e estados de formulário.",
  },
  {
    id: "botoes",
    label: "Botões e estados",
    description: "Ações, tamanhos, normal, hover, foco e desabilitado.",
  },
  {
    id: "listagens",
    label: "Tabelas e cards",
    description: "Duas apresentações de cadastros, com registros, ações e paginação.",
  },
  {
    id: "filtros",
    label: "Filtros",
    description: "Painéis sem filtros e com filtros aplicados, com limpeza na mesma linha.",
  },
  {
    id: "modais",
    label: "Modais",
    description: "Novo, visualizar, duplicar, editar, confirmar e excluir.",
  },
  {
    id: "dashboard",
    label: "Dashboard e BI",
    description: "Indicadores, gráficos, análise e configuração local.",
  },
  {
    id: "navegacao",
    label: "Sidebar e menus",
    description: "Agrupadores, submenus, abas, breadcrumbs e menus de ação.",
  },
  {
    id: "feedback",
    label: "Feedback e estados",
    description: "Alertas, badges, vazio, erro, carregamento e progresso.",
  },
  {
    id: "midia",
    label: "Arquivos e mídia",
    description: "Avatar, prévia, envio, anexos e remoção local.",
  },
  {
    id: "chat",
    label: "Chat e histórico",
    description: "Conversas, mensagem, composição, anexos e linha do tempo.",
  },
  {
    id: "dicionario",
    label: "Dicionário",
    description: "Catálogo visual dos elementos, seus nomes e explicações, sem ações.",
  },
] as const;
type ContextId = (typeof ELEMENT_CONTEXTS)[number]["id"];
export function ElementDictionary() {
  const [context, setContext] = React.useState<ContextId>("fundamentos");
  const [search, setSearch] = React.useState("");
  const tablistRef = React.useRef<HTMLDivElement>(null);
  const [tabEdges, setTabEdges] = React.useState({ left: false, right: false });
  React.useEffect(() => {
    const list = tablistRef.current;
    if (!list) return;
    list
      .querySelector<HTMLElement>(`#dictionary-tab-${context}`)
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    const update = () => {
      const next = {
        left: list.scrollLeft > 1,
        right: list.scrollLeft + list.clientWidth < list.scrollWidth - 1,
      };
      setTabEdges((old) => (old.left === next.left && old.right === next.right ? old : next));
    };
    update();
    list.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(list);
    return () => {
      list.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [context, search]);
  const current = ELEMENT_CONTEXTS.find((x) => x.id === context)!;
  const contexts = React.useMemo(
    () =>
      ELEMENT_CONTEXTS.filter((x) =>
        searchTextMatches(
          `${x.label} ${x.description}`
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .toLowerCase(),
          search
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .toLowerCase(),
        ),
      ),
    [search],
  );
  React.useEffect(() => {
    if (contexts.length && !contexts.some((x) => x.id === context)) setContext(contexts[0].id);
  }, [contexts, context]);
  return (
    <div data-element-dictionary className="min-w-0 space-y-5">
      <Card>
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <p className="font-semibold">Dicionário de Elementos</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Referência interativa do padrão visual Trixus. Passe o mouse, use Tab e experimente os
              controles.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Todos os dados são fictícios. As alterações são temporárias e não modificam sua
              empresa ou seus cadastros.
            </p>
          </div>
          <Badge tone="info">Demonstração</Badge>
        </div>
      </Card>
      <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Field label="Pesquisar contexto">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Buscar campos, sidebar, cards, modais..."
          />
        </Field>
        <Field label="Ir para contexto">
          <Select
            aria-label="Ir para contexto"
            value={context}
            onChange={(event) => {
              setSearch("");
              setContext(event.target.value as ContextId);
            }}
          >
            {ELEMENT_CONTEXTS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          className="!h-9 !w-9 shrink-0 !p-0"
          aria-label="Abas anteriores"
          title="Abas anteriores"
          disabled={!tabEdges.left}
          onClick={() => tablistRef.current?.scrollBy({ left: -300, behavior: "smooth" })}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Contextos do dicionário"
          className="flex min-w-0 max-w-full flex-1 gap-1 overflow-x-auto border-b border-border"
        >
          {contexts.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`dictionary-tab-${item.id}`}
              aria-controls={`dictionary-panel-${item.id}`}
              aria-selected={context === item.id}
              tabIndex={context === item.id ? 0 : -1}
              onKeyDown={(event) => {
                const at = contexts.findIndex((x) => x.id === item.id);
                const next =
                  event.key === "ArrowRight"
                    ? (at + 1) % contexts.length
                    : event.key === "ArrowLeft"
                      ? (at - 1 + contexts.length) % contexts.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? contexts.length - 1
                          : -1;
                if (next >= 0) {
                  event.preventDefault();
                  setContext(contexts[next].id);
                  document.getElementById(`dictionary-tab-${contexts[next].id}`)?.focus();
                }
              }}
              className="shrink-0 border-b-2 border-transparent px-4 py-3 text-sm text-muted-foreground transition hover:bg-surface-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary aria-selected:border-primary aria-selected:text-primary"
              onClick={() => setContext(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="!h-9 !w-9 shrink-0 !p-0"
          aria-label="Próximas abas"
          title="Próximas abas"
          disabled={!tabEdges.right}
          onClick={() => tablistRef.current?.scrollBy({ left: 300, behavior: "smooth" })}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      {!contexts.length && (
        <p role="status" className="text-sm text-muted-foreground">
          {"Nenhum contexto encontrado. "}
          <button type="button" className="text-primary underline" onClick={() => setSearch("")}>
            Limpar pesquisa
          </button>
        </p>
      )}
      {contexts.some((x) => x.id === context) && (
        <section
          key={context}
          role="tabpanel"
          id={`dictionary-panel-${context}`}
          aria-labelledby={`dictionary-tab-${context}`}
          className="min-w-0 space-y-5"
        >
          <div>
            <h2 className="text-lg font-semibold">{current.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{current.description}</p>
          </div>
          {context === "fundamentos" ? (
            <Foundations />
          ) : context === "campos" ? (
            <FieldsDemo />
          ) : context === "botoes" ? (
            <ButtonsDemo />
          ) : context === "listagens" ? (
            <RegistryPresentations />
          ) : context === "filtros" ? (
            <FiltersDemo />
          ) : context === "modais" ? (
            <ModalsDemo />
          ) : context === "dashboard" ? (
            <DashboardDemo />
          ) : context === "navegacao" ? (
            <NavigationDemo />
          ) : context === "feedback" ? (
            <FeedbackDemo />
          ) : context === "midia" ? (
            <MediaDemo />
          ) : context === "dicionario" ? (
            <ElementGlossary />
          ) : (
            <ChatDemo />
          )}
        </section>
      )}
    </div>
  );
}
function Group({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="min-w-0 space-y-3">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </Card>
  );
}
function Foundations() {
  return (
    <>
      <Group
        title="Cores do sistema"
        description="Tokens compartilhados: acompanham o tema claro ou escuro do sistema."
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {[
            ["Fundo", "bg-background"],
            ["Superfície 1", "bg-surface-1"],
            ["Superfície 2", "bg-surface-2"],
            ["Card", "bg-card"],
            ["Primária", "bg-primary"],
            ["Sucesso", "bg-success"],
            ["Atenção", "bg-warning"],
            ["Erro", "bg-destructive"],
          ].map(([label, color]) => (
            <div key={label} className="overflow-hidden rounded-lg border border-border">
              <div className={`h-12 ${color}`} />
              <p className="p-2 text-xs">{label}</p>
            </div>
          ))}
        </div>
      </Group>
      <Group title="Tipografia e hierarquia">
        <p className="text-2xl font-semibold tracking-tight">Título de tela</p>
        <p className="text-lg font-semibold">Agrupador e seção</p>
        <p className="text-base font-semibold">Título de card</p>
        <p className="text-sm">Texto, campos e registros</p>
        <p className="text-xs text-muted-foreground">Descrição auxiliar e legenda</p>
        <p className="font-mono text-sm tabular-nums">001 · 1.250,00 · 13/11/2026</p>
      </Group>
      <Group title="Dimensões e acabamento">
        <div className="grid gap-3 md:grid-cols-3">
          {[
            ["Espaçamento", "4 / 8 / 12 / 16 / 24 px"],
            ["Ações", "36 × 36 px · ícone 16 px"],
            ["Campos", "Altura mínima 40 px"],
            ["Cards", "Padding 16 px · ações com linha interna"],
            ["Grade", "3 desktop · 2 tablet · 1 celular"],
            ["Rodapé", "Contagem, seletor e paginação sem quebra"],
          ].map(([name, value]) => (
            <div key={name} className="rounded-lg border border-border bg-surface-1 p-3">
              <p className="text-sm font-medium">{name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{value}</p>
            </div>
          ))}
        </div>
      </Group>
    </>
  );
}
function FieldsDemo() {
  const [color, setColor] = React.useState("#2563EB");
  const phoneRef = React.useRef<HTMLInputElement>(null);
  const [countryCode, setCountryCode] = React.useState("55");
  const [text, setText] = React.useState(""),
    [password, setPassword] = React.useState(false),
    [on, setOn] = React.useState(true),
    [checked, setChecked] = React.useState(false),
    [phone, setPhone] = React.useState(""),
    [cnpj, setCnpj] = React.useState(""),
    [choice, setChoice] = React.useState("cliente-a"),
    [query, setQuery] = React.useState(""),
    [selected, setSelected] = React.useState("");
  return (
    <>
      <Group
        title="Campos e estados"
        description="Os exemplos são editáveis e não consultam serviços externos."
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Texto normal">
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Digite um nome..."
            />
          </Field>
          <Field label="Obrigatório *">
            <Input required placeholder="Preenchimento obrigatório" />
          </Field>
          <Field label="Somente leitura">
            <Input readOnly value="Valor protegido" />
          </Field>
          <Field label="Desabilitado">
            <Input disabled value="Indisponível" />
          </Field>
          <Field label="Com erro *">
            <Input
              aria-invalid="true"
              aria-describedby="dictionary-field-error"
              defaultValue="incompleto"
              className="border-destructive"
            />
            <span id="dictionary-field-error" className="text-xs text-destructive">
              Exemplo de erro: informe um valor válido.
            </span>
          </Field>
          <Field label="Senha">
            <div className="relative">
              <Input
                type={password ? "text" : "password"}
                defaultValue="senha-ficticia"
                className="pr-11"
              />
              <button
                type="button"
                aria-label={password ? "Ocultar senha de exemplo" : "Mostrar senha de exemplo"}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg"
                onClick={() => setPassword(!password)}
              >
                {password ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <Field label="E-mail">
            <EmailInput placeholder="pessoa@example.test" />
          </Field>
          <Field label="Número">
            <NumberInput defaultValue={10} min={0} />
          </Field>
          <Field label="Cor">
            <ColorInput label="Cor" value={color} onChange={setColor} />
          </Field>
          <Field label="Intervalo">
            <input
              aria-label="Intervalo de exemplo"
              type="range"
              defaultValue={50}
              className="w-full accent-primary"
            />
          </Field>
          <Field label="Data">
            <Input type="date" defaultValue="2026-11-13" />
          </Field>
          <Field label="Hora">
            <Input
              type="time"
              defaultValue="09:30"
              onKeyDown={(event) => {
                if (
                  event.key === "Tab" &&
                  !event.shiftKey &&
                  !event.ctrlKey &&
                  !event.altKey &&
                  !event.metaKey
                ) {
                  event.preventDefault();
                  phoneRef.current?.focus();
                }
              }}
            />
          </Field>
          <Field label="Telefone">
            <div className="flex h-9 w-full overflow-hidden rounded-md border border-input bg-transparent transition-colors focus-within:border-primary">
              <CountryCodeSelect
                value={countryCode}
                onChange={(code) => {
                  setCountryCode(code);
                  setPhone(onlyDigits(phone));
                }}
                compact
                embedded
                persistFavorites={false}
              />
              <PhoneInput
                ref={phoneRef}
                inputMode="tel"
                aria-label="Telefone de exemplo"
                value={countryCode === "55" ? maskBrazilPhone(phone) : phone}
                onChange={(event) =>
                  setPhone(onlyDigits(event.target.value).slice(0, countryCode === "55" ? 11 : 15))
                }
                placeholder={countryCode === "55" ? "(00) 00000-0000" : undefined}
                className="!h-9 !min-h-0 rounded-none border-0 !py-0 !pl-0 leading-normal shadow-none focus-visible:ring-0"
              />
            </div>
          </Field>
          <Field label="CNPJ com máscara">
            <Input
              value={cnpj}
              onChange={(e) => setCnpj(maskCnpj(e.target.value))}
              placeholder="00.000.000/0000-00"
            />
          </Field>
          <Field label="Lista de seleção">
            <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="cliente-a">Cliente fictício A</option>
              <option value="cliente-b">Cliente fictício B</option>
            </Select>
          </Field>
          <Field label="Pesquisa com seleção">
            <Input
              role="combobox"
              aria-expanded={!!query && !selected}
              aria-controls="dictionary-lookup"
              value={selected || query}
              onChange={(e) => {
                setSelected("");
                setQuery(e.target.value);
              }}
              placeholder="Buscar cliente fictício..."
            />
            {query && !selected && (
              <div
                id="dictionary-lookup"
                role="listbox"
                className="rounded-lg border border-border bg-card p-1"
              >
                {["Aurora Exemplo", "Horizonte Exemplo", "Vale Exemplo"]
                  .filter((x) => searchTextMatches(x.toLowerCase(), query.toLowerCase()))
                  .map((x) => (
                    <button
                      key={x}
                      type="button"
                      role="option"
                      aria-selected="false"
                      onClick={() => setSelected(x)}
                      className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-surface-1"
                    >
                      {x}
                    </button>
                  ))}
              </div>
            )}
          </Field>
          <Field label="Observações">
            <Textarea placeholder="Informações complementares..." />
          </Field>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={on} onCheckedChange={setOn} />
              Ativo
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
              Aceitar opção de exemplo
            </label>
            <RadioGroup defaultValue="juridica" aria-label="Tipo da pessoa de exemplo">
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="juridica" />
                Jurídica
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="fisica" />
                Física
              </label>
            </RadioGroup>
          </div>
        </div>
      </Group>
      <Group title="Pesquisa, limpeza e campos compostos">
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar cadastro..." />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setText("");
              setQuery("");
              setSelected("");
              setPhone("");
              setCnpj("");
            }}
          >
            <FilterX className="h-4 w-4" />
            Limpar campos
          </Button>
          <Badge tone="info">Somente demonstração</Badge>
        </div>
      </Group>
    </>
  );
}
export function DictionaryAction({
  action,
  onClick,
  disabled = false,
  hoverPreview = false,
}: {
  action: "Visualizar" | "Duplicar" | "Editar" | "Excluir";
  onClick: () => void;
  disabled?: boolean;
  hoverPreview?: boolean;
}) {
  const Icon = { Visualizar: Eye, Duplicar: Copy, Editar: Pencil, Excluir: Trash2 }[action];
  return (
    <RecordAction
      icon={<Icon />}
      label={action}
      ariaLabel={`${action} exemplo`}
      data-dictionary-hover={hoverPreview ? "true" : undefined}
      disabled={disabled}
      onClick={onClick}
      success={action === "Visualizar"}
      danger={action === "Excluir"}
      className={action === "Editar" ? "action-hover-warning" : undefined}
    />
  );
}
function ButtonsDemo() {
  const [message, setMessage] = React.useState(""),
    [busy, setBusy] = React.useState(false);
  return (
    <>
      <Group
        title="Ações de cadastro"
        description="Compare os mesmos botões nos estados normal, hover e desabilitado. O conjunto Hover permanece destacado para facilitar a comparação."
      >
        <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {(
            [
              { id: "normal", label: "Estado normal" },
              { id: "hover", label: "Estado hover" },
              { id: "disabled", label: "Ações desabilitadas" },
            ] as const
          ).map((state, index) => (
            <div
              key={state.id}
              data-action-state={state.id}
              className="min-w-0 space-y-3 rounded-lg border border-border p-3"
            >
              <p className="text-sm font-medium">{state.label}</p>
              <div className="flex flex-wrap gap-3">
                {(["Visualizar", "Duplicar", "Editar", "Excluir"] as const).map((action) => (
                  <div key={action} className="flex flex-col items-center gap-2">
                    <DictionaryAction
                      action={action}
                      disabled={state.id === "disabled"}
                      hoverPreview={state.id === "hover"}
                      onClick={() => setMessage(`${action}: ação demonstrativa.`)}
                    />
                    <span className="text-xs text-muted-foreground">{action}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="min-w-0 space-y-3 rounded-lg border border-border p-3">
            <p className="text-sm font-medium">Tooltip</p>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 text-sm text-primary"
                  >
                    <Info className="h-4 w-4" />
                    Informação contextual
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  Exemplo de ajuda ao passar o mouse ou focar pelo teclado.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>
        <p role="status" className="text-sm text-muted-foreground">
          {message || "Passe o mouse, use Tab ou clique em uma ação."}
        </p>
      </Group>
      <Group title="Variações e tamanhos">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setMessage("Novo cadastro demonstrativo.")}>
            <Plus className="h-4 w-4" />
            Novo cadastro
          </Button>
          <Button variant="secondary" onClick={() => setMessage("Ação secundária.")}>
            Secundário
          </Button>
          <Button variant="outline" onClick={() => setMessage("Ação contornada.")}>
            Contornado
          </Button>
          <Button variant="ghost" onClick={() => setMessage("Ação discreta.")}>
            Discreto
          </Button>
          <Button
            variant="destructive"
            onClick={() => setMessage("Exclusão exige confirmação no contexto Modais.")}
          >
            Destrutivo
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">Pequeno</Button>
          <Button size="md">Médio</Button>
          <Button size="lg">Grande</Button>
          <Button disabled>Desabilitado</Button>
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setTimeout(() => setBusy(false), 900);
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? "Processando..." : "Simular carregamento"}
          </Button>
        </div>
      </Group>
    </>
  );
}

type DemoRecord = {
  id: number;
  name: string;
  category: string;
  active: boolean;
  email: string;
  city?: string;
  inProgress?: boolean;
};
const RECORDS: DemoRecord[] = [
  {
    id: 1,
    name: "Aurora Exemplo",
    category: "Serviços",
    active: true,
    email: "aurora@example.test",
    city: "São Paulo-SP",
  },
  {
    id: 2,
    name: "Horizonte Exemplo",
    category: "Comércio",
    active: false,
    email: "horizonte@example.test",
    city: "Goiânia-GO",
  },
  {
    id: 3,
    name: "Vale Exemplo",
    category: "Tecnologia",
    active: true,
    inProgress: true,
    email: "vale@example.test",
    city: "Brasília-DF",
  },
];
function RecordStatus({ active, inProgress = false }: { active: boolean; inProgress?: boolean }) {
  return (
    <Badge tone={inProgress ? "warning" : active ? "success" : "destructive"}>
      {inProgress ? "Em andamento" : active ? "Ativo" : "Inativo"}
    </Badge>
  );
}
function DemoPagination({
  page,
  setPage,
  pageSize,
  setPageSize,
  total,
  visible,
  embedded = false,
}: {
  embedded?: boolean;
  page: number;
  setPage: (v: number) => void;
  pageSize: number;
  setPageSize: (v: number) => void;
  total: number;
  visible: number;
}) {
  return (
    <GridPaginationFooter
      visible={visible}
      total={total}
      page={page}
      totalPages={Math.max(1, Math.ceil(total / pageSize))}
      pageSize={pageSize}
      onPage={setPage}
      onPageSize={(next) => {
        setPageSize(next);
        setPage(1);
      }}
      pageSizeLabel="Itens por página demonstrativa"
      footerAttributes={{ className: embedded ? "" : "rounded-xl border" }}
    />
  );
}

function RegistryDemo({
  initialView = "list",
  showFilters = true,
  showViewControls = true,
  records: sharedRecords,
  onRecordsChange,
}: {
  initialView?: "list" | "cards";
  showFilters?: boolean;
  showViewControls?: boolean;
  records?: DemoRecord[];
  onRecordsChange?: React.Dispatch<React.SetStateAction<DemoRecord[]>>;
}) {
  const [localRecords, setLocalRecords] = React.useState(RECORDS);
  const records = sharedRecords ?? localRecords;
  const setRecords = onRecordsChange ?? setLocalRecords;
  const [query, setQuery] = React.useState(""),
    [status, setStatus] = React.useState(""),
    [view, setView] = React.useState(initialView),
    [page, setPage] = React.useState(1),
    [size, setSize] = React.useState(25);
  const [modal, setModal] = React.useState<{
      mode: "new" | "view" | "edit" | "duplicate";
      record?: DemoRecord;
    } | null>(null),
    [deleting, setDeleting] = React.useState<DemoRecord | null>(null);
  const filtered = records.filter(
    (x) =>
      searchTextMatches(x.name.toLowerCase(), query.toLowerCase()) &&
      (!status || (x.inProgress ? "progress" : String(x.active)) === status),
  );
  const visible = filtered.slice((page - 1) * size, page * size);
  const actions = (record: DemoRecord) => (
    <div data-record-actions className="flex justify-end gap-2">
      <RecordActionGroup>
        {(["Visualizar", "Duplicar", "Editar", "Excluir"] as const).map((action) => (
          <DictionaryAction
            key={action}
            action={action}
            onClick={() =>
              action === "Excluir"
                ? setDeleting(record)
                : setModal({
                    mode:
                      action === "Visualizar" ? "view" : action === "Editar" ? "edit" : "duplicate",
                    record,
                  })
            }
          />
        ))}
      </RecordActionGroup>
    </div>
  );
  return (
    <div className="space-y-3">
      <SectionHeader
        title="Cadastros de exemplo"
        subtitle={recordCountLabel(records.length)}
        actions={
          <Button size="sm" onClick={() => setModal({ mode: "new" })}>
            <Plus className="h-4 w-4" />
            Novo cadastro
          </Button>
        }
      />
      {showFilters && (
        <Card>
          <FilterGrid className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[2] basis-60">
              <Field label="Busca">
                <SearchInput
                  value={query}
                  onChange={(value) => {
                    setQuery(value);
                    setPage(1);
                  }}
                  placeholder="Buscar cadastro fictício..."
                />
              </Field>
            </div>
            <div className="min-w-0 flex-1 basis-40">
              <Field label="Situação">
                <Select
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Todas</option>
                  <option value="true">Ativo</option>
                  <option value="false">Inativo</option>
                  <option value="progress">Em andamento</option>
                </Select>
              </Field>
            </div>
            {(query.trim() || status) && (
              <ClearFiltersButton
                onClick={() => {
                  setQuery("");
                  setStatus("");
                  setPage(1);
                }}
              />
            )}
          </FilterGrid>
          <p className="mt-3 text-xs text-muted-foreground">
            Painel de filtros · apenas dados demonstrativos
          </p>
        </Card>
      )}

      {showViewControls && (
        <div data-listing-toolbar className="flex justify-end gap-1">
          <ExportExcelButton
            fileName="exemplos"
            headers={["Cadastro", "Categoria", "E-mail", "Cidade", "Situação"]}
            rows={visible.map((row) => [
              row.name,
              row.category,
              row.email,
              row.city,
              row.inProgress ? "Em andamento" : row.active ? "Ativo" : "Inativo",
            ])}
            disabled={false}
          />
          <PresentationToggleButton
            mode="cards"
            variant={view === "cards" ? "primary" : "secondary"}
            aria-label="Cards demonstrativos"
            aria-pressed={view === "cards"}
            onClick={() => setView("cards")}
          />
          <PresentationToggleButton
            mode="list"
            variant={view === "list" ? "primary" : "secondary"}
            aria-label="Lista demonstrativa"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          />
        </div>
      )}
      {!visible.length ? (
        <Card className="py-10 text-center">
          <Search className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
          <p>Nenhum registro encontrado.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Limpe os filtros para voltar à demonstração.
          </p>
        </Card>
      ) : view === "list" ? (
        <Card padding={false} className="overflow-hidden">
          <div className="overflow-x-auto">
            <DataTable className="w-full min-w-[620px] text-left text-sm">
              <DataTableHead className="bg-surface-2 text-xs uppercase text-muted-foreground">
                <DataTableRow>
                  {["Cadastro", "Categoria", "Situação", "Cidade", "Ações"].map((x) => (
                    <RecordActionsHeader
                      className={`px-4 py-3 ${x === "Ações" ? "w-px whitespace-nowrap text-center" : ""}`}
                      key={x}
                    >
                      {x}
                    </RecordActionsHeader>
                  ))}
                </DataTableRow>
              </DataTableHead>
              <DataTableBody>
                {visible.map((row) => (
                  <DataTableRow
                    key={row.id}
                    className="border-t border-border transition hover:bg-surface-1"
                  >
                    <DataTableCell className="px-4 py-3">
                      <p className="font-medium">{row.name}</p>
                      <p className="text-xs text-muted-foreground">{row.email}</p>
                    </DataTableCell>
                    <DataTableCell className="px-4 py-3">{row.category}</DataTableCell>
                    <DataTableCell className="px-4 py-3">
                      <RecordStatus active={row.active} inProgress={row.inProgress} />
                    </DataTableCell>
                    <DataTableCell className="whitespace-nowrap px-4 py-3">
                      {row.city || "Não informada"}
                    </DataTableCell>
                    <DataTableCell className="px-4 py-3">{actions(row)}</DataTableCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </div>
          <DemoPagination
            page={page}
            setPage={setPage}
            pageSize={size}
            setPageSize={setSize}
            total={filtered.length}
            visible={visible.length}
            embedded
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((row) => (
            <RecordCard key={row.id} padding={false} className="min-w-0 overflow-hidden">
              <RecordCardSection className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 truncate font-semibold">{row.name}</p>
                  <RecordStatus active={row.active} inProgress={row.inProgress} />
                </div>
                <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                  <p className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 shrink-0" />
                    {row.category}
                  </p>
                  <p className="truncate">{row.email}</p>
                  <p className="flex min-w-0 items-center gap-1.5 text-xs">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{row.city || "Não informada"}</span>
                  </p>
                </div>
              </RecordCardSection>
              <RecordCardFooter className="mx-4 border-t border-border py-2">
                {actions(row)}
              </RecordCardFooter>
            </RecordCard>
          ))}
        </div>
      )}
      {view === "cards" && (
        <DemoPagination
          page={page}
          setPage={setPage}
          pageSize={size}
          setPageSize={setSize}
          total={filtered.length}
          visible={visible.length}
        />
      )}
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          setRecords(RECORDS);
          setPage(1);
          setQuery("");
          setStatus("");
        }}
      >
        <RotateCcw className="h-4 w-4" />
        Restaurar dados fictícios
      </Button>
      {modal && (
        <RecordModal
          mode={modal.mode}
          initial={modal.record}
          onClose={() => setModal(null)}
          onSave={(data) => {
            setRecords((current) =>
              modal.mode === "edit"
                ? current.map((x) => (x.id === data.id ? data : x))
                : [...current, { ...data, id: Math.max(0, ...current.map((x) => x.id)) + 1 }],
            );
            setModal(null);
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Excluir cadastro de exemplo"
        description={
          <>
            {"Excluir "}
            <strong className="font-semibold text-foreground">{`"${deleting?.name ?? ""}"`}</strong>
            {" apenas desta demonstração? Nenhum dado real será alterado."}
          </>
        }
        confirmLabel="Excluir"
        destructive
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          setRecords((current) => current.filter((x) => x.id !== deleting?.id));
          setPage(1);
        }}
      />
    </div>
  );
}
function RegistryPresentations() {
  const [records, setRecords] = React.useState(RECORDS);
  return (
    <div className="space-y-8">
      <section aria-label="Apresentação em lista" className="space-y-3">
        <div className="border-b border-border pb-3">
          <h3 className="text-base font-semibold">Apresentação em lista</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Visualização inicial em lista. Alterne para cards usando os botões abaixo.
          </p>
        </div>
        <RegistryDemo records={records} onRecordsChange={setRecords} showFilters={false} />
      </section>
      <section aria-label="Apresentação em cards" className="space-y-3">
        <div className="border-b border-border pb-3">
          <h3 className="text-base font-semibold">Apresentação em cards</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Visualização inicial em cards. Os registros são os mesmos da seção acima.
          </p>
        </div>
        <RegistryDemo
          initialView="cards"
          records={records}
          onRecordsChange={setRecords}
          showFilters={false}
        />
      </section>
    </div>
  );
}
function FiltersDemo() {
  return (
    <div className="space-y-5">
      <FilterPanelExample applied={false} />
      <FilterPanelExample applied />
    </div>
  );
}
function FilterPanelExample({ applied }: { applied: boolean }) {
  const [query, setQuery] = React.useState(applied ? "Aurora" : ""),
    [status, setStatus] = React.useState(applied ? "true" : ""),
    [category, setCategory] = React.useState(applied ? "Serviços" : "");
  const hasFilters = !!(query.trim() || status || category);
  const matches = RECORDS.filter(
    (row) =>
      searchTextMatches(row.name.toLowerCase(), query.toLowerCase()) &&
      (!status || (row.inProgress ? "progress" : String(row.active)) === status) &&
      (!category || row.category === category),
  );
  return (
    <section
      data-filter-example={applied ? "applied" : "empty"}
      aria-label={applied ? "Painel com filtros aplicados" : "Painel sem filtros"}
    >
      <Group
        title={applied ? "Painel com filtros aplicados" : "Painel sem filtros"}
        description={
          applied
            ? "Exemplo editável: Limpar filtros aparece somente enquanto existir algum filtro aplicado."
            : "Estado inicial: sem filtros aplicados, o botão Limpar filtros fica oculto."
        }
      >
        <FilterGrid
          className={`grid min-w-0 items-end gap-3 ${hasFilters ? "grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" : "grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]"}`}
        >
          <div className={`min-w-0 md:col-span-1 ${hasFilters ? "col-span-2" : "col-span-1"}`}>
            <Field label="Busca">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Buscar cadastro fictício..."
              />
            </Field>
          </div>
          <div className={`min-w-0 md:col-span-1 ${hasFilters ? "col-span-2" : "col-span-1"}`}>
            <Field label="Situação">
              <Select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Todas</option>
                <option value="true">Ativo</option>
                <option value="false">Inativo</option>
                <option value="progress">Em andamento</option>
              </Select>
            </Field>
          </div>
          <div className="min-w-0">
            <Field label="Categoria">
              <Select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">Todas</option>
                {["Serviços", "Comércio", "Tecnologia"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </Select>
            </Field>
          </div>
          {hasFilters && (
            <ClearFiltersButton
              className="shrink-0"
              onClick={() => {
                setQuery("");
                setStatus("");
                setCategory("");
              }}
            />
          )}
        </FilterGrid>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={hasFilters ? "info" : "default"}>
            {hasFilters ? "Filtros aplicados" : "Sem filtros aplicados"}
          </Badge>
          <span role="status" className="text-xs text-muted-foreground">
            {matches.length}
            {" registros fictícios encontrados"}
          </span>
        </div>
      </Group>
    </section>
  );
}

function RecordModal({
  mode,
  initial,
  onClose,
  onSave,
}: {
  mode: "new" | "view" | "edit" | "duplicate";
  initial?: DemoRecord;
  onClose: () => void;
  onSave: (v: DemoRecord) => void;
}) {
  const [value, setValue] = React.useState<DemoRecord>(
      initial
        ? { ...initial, name: mode === "duplicate" ? `${initial.name} - Cópia` : initial.name }
        : { id: 0, name: "", category: "Serviços", active: true, email: "" },
    ),
    [invalid, setInvalid] = React.useState(false),
    [emailError, setEmailError] = React.useState(false);
  const view = mode === "view";
  const titles = {
    new: "Novo cadastro",
    view: "Visualizar cadastro",
    edit: "Editar cadastro",
    duplicate: "Duplicar cadastro",
  };
  return (
    <Modal
      open
      title={`${titles[mode]} · Exemplo`}
      size="xl"
      className="sm:max-w-[45rem]"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {mode === "view" || mode === "edit" ? (
            <div className="text-[11px] text-muted-foreground">
              <p>
                <strong>Criado:</strong>
                {" 13/11/2026 09:00"}
              </p>
              <p>
                <strong>Editado:</strong>
                {" 13/11/2026 10:00"}
              </p>
            </div>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {view ? "Fechar" : "Cancelar"}
            </Button>
            {!view && (
              <Button
                size="sm"
                className="save-action-button"
                onClick={() => {
                  if (!value.name.trim()) {
                    setInvalid(true);
                    return;
                  }
                  if (value.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) {
                    setEmailError(true);
                    return;
                  }
                  onSave(value);
                }}
              >
                {registrationSaveLabel(mode === "edit")}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <p className="mb-3 text-xs text-muted-foreground">
        Modal demonstrativo. As alterações existem somente nesta prévia.
      </p>
      <label className="mb-3 flex items-center gap-2 text-sm">
        <Switch
          checked={value.active}
          disabled={view}
          onCheckedChange={(active) => setValue((x) => ({ ...x, active, inProgress: false }))}
        />
        Ativo
      </label>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Nome *">
          <Input
            autoFocus
            value={value.name}
            readOnly={view}
            aria-invalid={invalid}
            onChange={(e) => {
              setValue((x) => ({ ...x, name: e.target.value }));
              setInvalid(false);
            }}
          />
          {invalid && (
            <span role="alert" className="text-xs text-destructive">
              Informe o nome.
            </span>
          )}
        </Field>
        <Field label="Categoria">
          <Select
            value={value.category}
            disabled={view}
            onChange={(e) => setValue((x) => ({ ...x, category: e.target.value }))}
          >
            {["Serviços", "Comércio", "Tecnologia"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="E-mail">
          <EmailInput
            value={value.email}
            readOnly={view}
            aria-invalid={emailError}
            onChange={(e) => {
              setValue((x) => ({ ...x, email: e.target.value }));
              setEmailError(false);
            }}
          />
          {emailError && (
            <span role="alert" className="text-xs text-destructive">
              Informe um e-mail válido.
            </span>
          )}
        </Field>
        <Field label="Observações">
          <Textarea readOnly={view} placeholder="Informações adicionais..." />
        </Field>
      </div>
    </Modal>
  );
}
function ModalsDemo() {
  const [mode, setMode] = React.useState<"new" | "view" | "edit" | "duplicate" | null>(null),
    [confirm, setConfirm] = React.useState(false),
    [message, setMessage] = React.useState("");
  return (
    <Group
      title="Ciclo do cadastro"
      description="Experimente a validação, o foco, o fechamento e os rodapés. Novo/duplicar não exibem auditoria; consulta/edição exibem."
    >
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["new", "Novo"],
            ["view", "Visualizar"],
            ["edit", "Editar"],
            ["duplicate", "Duplicar"],
          ] as const
        ).map(([value, label]) => (
          <Button key={value} variant="secondary" title={label} onClick={() => setMode(value)}>
            {label}
          </Button>
        ))}
        <Button variant="secondary" title="Excluir" onClick={() => setConfirm(true)}>
          <Trash2 className="h-4 w-4" />
          Excluir
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {message || "Nenhuma alteração demonstrativa realizada."}
      </p>
      {mode && (
        <RecordModal
          mode={mode}
          initial={mode === "new" ? undefined : RECORDS[0]}
          onClose={() => setMode(null)}
          onSave={() => {
            setMode(null);
            setMessage("Exemplo salvo somente na demonstração.");
          }}
        />
      )}
      <ConfirmDialog
        open={confirm}
        title="Confirmar exclusão · Exemplo"
        description="Este é o modal destrutivo de confirmação. Nenhum cadastro real será excluído."
        confirmLabel="Excluir"
        destructive
        onClose={() => setConfirm(false)}
        onConfirm={() => setMessage("Exclusão simulada. Dados reais preservados.")}
      />
    </Group>
  );
}
const VISUAL_LABELS: Record<DashboardVisualization, string> = {
  columns: "Colunas",
  bars: "Barras",
  line: "Linha",
  pie: "Pizza",
  donut: "Donut",
  gauge: "Medidor",
  table: "Tabela analítica",
  cards: "Indicadores",
};
function demoDashboardComponents(): DashboardComponentConfig[] {
  return DASHBOARD_VISUALIZATIONS.map((type) => ({
    id: `dictionary-${type}`,
    title: VISUAL_LABELS[type],
    visible: true,
    visualization: type,
    columns: 2,
    dataSource: "records",
    groupBy: "module",
    valueMode: type === "gauge" ? "percentage" : "count",
  }));
}
function DashboardDemo() {
  const manualRefresh = useManualRefresh();
  const [period, setPeriod] = React.useState("mes"),
    [config, setConfig] = React.useState(false);
  const [components, setComponents] =
    React.useState<DashboardComponentConfig[]>(demoDashboardComponents);
  const [maximized, setMaximized] = React.useState<DashboardComponentConfig | null>(null);
  const nextId = React.useRef(1);
  const data = [
    { nome: "Chat", total: period === "mes" ? 48 : 24 },
    { nome: "Chamados", total: period === "mes" ? 32 : 16 },
    { nome: "Assinaturas", total: period === "mes" ? 20 : 10 },
  ];
  const visible = components.filter((component) => component.visible);
  return (
    <>
      <Group title="Painel de filtros e ações">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <Field label="Período demonstrativo">
              <Select
                aria-label="Período demonstrativo"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
              >
                <option value="mes">Este mês</option>
                <option value="semana">Esta semana</option>
              </Select>
            </Field>
          </div>
          <RefreshButton
            refresh={manualRefresh}
            onRefresh={() => {
              toast.success("Indicadores fictícios atualizados.");
            }}
          />
          <Button variant="secondary" size="sm" onClick={() => setConfig(true)}>
            <Settings className="h-4 w-4" />
            Config. Dashboard
          </Button>
        </div>
      </Group>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        <div data-card-grid className="grid gap-3 md:grid-cols-3">
          <KPI
            label="Total de registros"
            value={period === "mes" ? "100" : "50"}
            delta="+12%"
            icon={<FileText className="h-6 w-6" />}
          />
          <KPI
            label="Receita demonstrativa"
            value={period === "mes" ? "R$ 12.500" : "R$ 6.250"}
            tone="success"
            icon={<Check className="h-6 w-6" />}
          />
          <KPI
            label="Aguardando validação"
            value="8"
            tone="warning"
            icon={<AlertTriangle className="h-6 w-6" />}
          />
        </div>
        <div className="grid min-w-0 gap-3 xl:grid-cols-4">
          {visible.map((component) => (
            <div
              key={component.id}
              className={`relative min-w-0 ${{ 1: "xl:col-span-1", 2: "xl:col-span-2", 3: "xl:col-span-3", 4: "xl:col-span-4" }[component.columns]}`}
            >
              <DashboardComponentRenderer
                title={component.title}
                visualization={component.visualization}
                columns={component.columns}
                valueMode={component.valueMode}
                labelAngle={component.labelAngle}
                data={data}
              />
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-2 top-2 !h-7 !w-7 !p-0"
                title={`Ampliar ${component.title}`}
                aria-label={`Ampliar ${component.title}`}
                onClick={() => setMaximized(component)}
              >
                <Maximize2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
        {!visible.length && (
          <Card>
            <p className="text-sm text-muted-foreground">
              Nenhum componente visível. Use Config. Dashboard para adicionar ou restaurar os
              exemplos.
            </p>
          </Card>
        )}
      </RefreshContent>
      <DashboardEditorModal
        open={config}
        title="Config. Dashboard - Exemplo"
        components={components}
        customFields={[]}
        resolveData={() => data}
        onChange={setComponents}
        onSave={async (next) => {
          setComponents(next);
        }}
        onClose={() => setConfig(false)}
        sourceOptions={[{ value: "records", label: "Registros fictícios" }]}
        groupingOptions={() => [
          { value: "module", label: "Módulos de exemplo", section: "native" },
        ]}
        createComponent={() => ({
          id: `dictionary-custom-${nextId.current++}`,
          title: "Novo componente",
          visible: true,
          visualization: "columns",
          columns: 2,
          dataSource: "records",
          groupBy: "module",
          valueMode: "count",
        })}
        restoreComponents={() => demoDashboardComponents()}
      />
      {maximized && (
        <Modal
          open
          title={`${maximized.title} · Exemplo ampliado`}
          size="xl"
          onClose={() => setMaximized(null)}
        >
          <DashboardComponentRenderer
            visualization={maximized.visualization}
            columns={4}
            valueMode={maximized.valueMode}
            data={data}
          />
        </Modal>
      )}
    </>
  );
}
function NavigationDemo() {
  const [collapsed, setCollapsed] = React.useState(false),
    [active, setActive] = React.useState("Dashboards"),
    [submenu, setSubmenu] = React.useState(true),
    [menu, setMenu] = React.useState(false),
    [notification, setNotification] = React.useState(false),
    [menuSearch, setMenuSearch] = React.useState("");
  const matches = (name: string) => searchTextMatches(name.toLowerCase(), menuSearch.toLowerCase());
  return (
    <>
      <Group title="Breadcrumb, busca e atalhos de cabeçalho">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <Home className="h-4 w-4" />
          <button type="button" className="hover:text-primary" onClick={() => setActive("Início")}>
            Trixus
          </button>
          <ChevronRight className="h-3 w-3" />
          <span>Cadastros</span>
          <ChevronRight className="h-3 w-3" />
          <strong>Exemplo</strong>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Notificações demonstrativas"
            className="ml-auto"
            onClick={() => setNotification(!notification)}
          >
            <Bell className="h-4 w-4" />
          </Button>
          <Avatar name="Pessoa Exemplo" />
        </div>
        {notification && (
          <Alert tone="info" title="Notificação de exemplo">
            Seu cadastro demonstrativo foi atualizado.
          </Alert>
        )}
        <SearchInput
          placeholder="Pesquisar no menu..."
          value={menuSearch}
          onChange={setMenuSearch}
        />
      </Group>
      <Group
        title="Sidebar e agrupadores"
        description="A navegação abaixo é uma prévia: não muda de rota nem altera o menu da empresa."
      >
        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-background p-2 sm:flex-row">
          <aside
            aria-label="Sidebar demonstrativa"
            className={`${collapsed ? "w-14 px-2" : "w-full sm:w-48 xl:w-56 px-3"} shrink-0 space-y-3 rounded-lg border border-border bg-surface-1 py-3 transition-[width] sidebar-admin-compact`}
          >
            <button
              type="button"
              aria-label="Recolher ou expandir menu de exemplo"
              className="flex h-9 w-full items-center justify-center rounded-lg hover:bg-surface-2"
              onClick={() => setCollapsed(!collapsed)}
            >
              <Menu className="h-4 w-4" />
            </button>
            {[
              { group: "", items: [{ name: "Dashboards", Icon: LayoutGrid }] },
              { group: "CADASTROS", items: [{ name: "Cadastros", Icon: Building2 }] },
              { group: "CHAT", items: [{ name: "Chat", Icon: MessageSquare }] },
              { group: "CHAMADOS", items: [{ name: "Chamados", Icon: Ticket }] },
            ]
              .filter((group) => group.items.some(({ name }) => matches(name)))
              .map((group) => (
                <div key={group.group} className="space-y-1">
                  {!collapsed && group.group && (
                    <p className="pl-2 pr-3 text-[10px] font-semibold tracking-wider text-muted-foreground">
                      {group.group}
                    </p>
                  )}
                  {group.items
                    .filter(({ name }) => matches(name))
                    .map(({ name, Icon }) => (
                      <button
                        key={name}
                        type="button"
                        title={name}
                        onClick={() => setActive(name)}
                        className={`flex w-full min-w-0 items-center gap-3 rounded-lg pl-5 pr-3 py-2 text-left text-sm font-medium transition-colors hover:bg-surface-2 ${active === name ? "bg-surface-2 text-foreground" : "text-muted-foreground"} ${collapsed ? "justify-center !px-0" : ""}`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="truncate">{name}</span>}
                      </button>
                    ))}
                </div>
              ))}
            {(!menuSearch || ["Assinaturas", "Clientes", "Produtos", "Planos"].some(matches)) && (
              <button
                type="button"
                aria-expanded={submenu}
                title="Assinaturas"
                onClick={() => setSubmenu(!submenu)}
                className="flex w-full items-center gap-3 rounded-lg pl-5 pr-3 py-2 text-left text-sm font-medium hover:bg-surface-2"
              >
                <Users className="h-4 w-4 shrink-0" />
                {!collapsed && (
                  <>
                    Assinaturas
                    <ChevronDown className="ml-auto h-4 w-4" />
                  </>
                )}
              </button>
            )}
            {submenu && !collapsed && (
              <div className="space-y-1 border-l border-border pl-3">
                {["Clientes", "Produtos", "Planos"]
                  .filter((x) => matches(x) || matches("Assinaturas"))
                  .map((x) => (
                    <button
                      key={x}
                      type="button"
                      onClick={() => setActive(x)}
                      className={`block w-full rounded p-2 text-left text-sm hover:bg-surface-2 ${active === x ? "text-primary" : "text-muted-foreground"}`}
                    >
                      {x}
                    </button>
                  ))}
              </div>
            )}
            {matches("Configurações") && (
              <button
                type="button"
                title="Configurações"
                className="flex w-full items-center gap-3 border-t border-border pl-5 pr-3 py-2 text-sm font-medium hover:text-primary"
                onClick={() => setActive("Configurações")}
              >
                <Settings className="h-4 w-4" />
                {!collapsed && "Configurações"}
              </button>
            )}
          </aside>
          <div className="min-w-0 flex-1 rounded-lg border border-dashed border-border p-3">
            <p className="break-words text-sm font-medium">{active}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Área de conteúdo do item selecionado.
            </p>
          </div>
        </div>
      </Group>
      <Group title="Menu de ações, accordion e abas">
        <div className="relative">
          <Button variant="secondary" size="sm" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            Ações
            <ChevronDown className="h-4 w-4" />
          </Button>
          {menu && (
            <div
              role="menu"
              className="mt-2 w-52 rounded-lg border border-border bg-card p-1 shadow-card"
            >
              {["Visualizar", "Duplicar", "Editar", "Excluir"].map((x) => (
                <button
                  key={x}
                  type="button"
                  role="menuitem"
                  className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-surface-1"
                  onClick={() => {
                    setActive(x);
                    setMenu(false);
                  }}
                >
                  {x}
                </button>
              ))}
            </div>
          )}
        </div>
        <Accordion type="single" collapsible>
          <AccordionItem value="more">
            <AccordionTrigger>Informações complementares</AccordionTrigger>
            <AccordionContent>
              Exemplo de agrupador expansível, com navegação por teclado.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <div className="flex max-w-full gap-1 overflow-x-auto border-b border-border">
          {["Geral", "Filiais", "Departamentos", "Contatos"].map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => setActive(x)}
              className={`shrink-0 border-b-2 px-3 py-2 text-sm ${active === x ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-primary"}`}
            >
              {x}
            </button>
          ))}
        </div>
      </Group>
    </>
  );
}
function FeedbackDemo() {
  const [progress, setProgress] = React.useState(65),
    [error, setError] = React.useState(true);
  return (
    <>
      <Group title="Situações e badges">
        <div className="flex flex-wrap gap-2">
          {(["default", "success", "warning", "info", "destructive", "brand"] as const).map(
            (tone) => (
              <Badge key={tone} tone={tone}>
                {
                  {
                    default: "Inativo",
                    success: "Ativo",
                    warning: "Pendente",
                    info: "Em atendimento",
                    destructive: "Erro",
                    brand: "Destaque",
                  }[tone]
                }
              </Badge>
            ),
          )}
        </div>
      </Group>
      <Group title="Alertas">
        <div className="space-y-3">
          <Alert tone="success" title="Operação concluída">
            Exemplo de confirmação de sucesso.
          </Alert>
          <Alert tone="warning" title="Atenção">
            Confira os dados antes de continuar.
          </Alert>
          <Alert tone="info" title="Informação">
            Este conteúdo pertence à demonstração.
          </Alert>
          <Alert tone="destructive" title="Não foi possível concluir">
            Exemplo de falha recuperável, sem alterar dados reais.
          </Alert>
        </div>
      </Group>
      <Group title="Carregamento e progresso">
        <div aria-label="Carregando exemplo" className="space-y-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
        <label className="block text-sm">
          {"Progresso: "}
          {progress}%
          <input
            className="mt-2 w-full accent-primary"
            type="range"
            min={0}
            max={100}
            value={progress}
            onChange={(e) => setProgress(Number(e.target.value))}
          />
        </label>
        <div
          role="progressbar"
          aria-label="Progresso demonstrativo"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${progress}%` }}
          />
        </div>
      </Group>
      <Group title="Vazio, falha e tentar novamente">
        <div className="rounded-lg border border-dashed border-border p-6 text-center">
          <Search className="mx-auto h-7 w-7 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">Nenhum registro encontrado</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Ajuste os filtros ou adicione um cadastro.
          </p>
        </div>
        <Alert
          tone={error ? "destructive" : "success"}
          title={error ? "Falha simulada ao carregar" : "Prévia carregada"}
        >
          {error
            ? "Exemplo de erro com recuperação local."
            : "O botão de tentar novamente alterou apenas este exemplo."}
        </Alert>
        <Button variant="secondary" size="sm" onClick={() => setError(!error)}>
          <RotateCcw className="h-4 w-4" />
          {error ? "Tentar novamente" : "Simular erro"}
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => toast.success("Notificação de sucesso demonstrativa.")}
          >
            Toast de sucesso
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => toast.error("Notificação de erro demonstrativa.")}
          >
            Toast de erro
          </Button>
        </div>
      </Group>
      <Group title="Acesso e indisponibilidade">
        <Alert tone="warning" title="Acesso restrito">
          Exemplo de mensagem quando o perfil não possui permissão.
        </Alert>
        <Button disabled variant="secondary">
          <Lock className="h-4 w-4" />
          Ação sem permissão
        </Button>
      </Group>
    </>
  );
}
function MediaDemo() {
  const [src, setSrc] = React.useState(""),
    [error, setError] = React.useState("");
  const [menuOpen, setMenuOpen] = React.useState(false),
    [preview, setPreview] = React.useState(false),
    [camera, setCamera] = React.useState(false);
  const photoButton = React.useRef<HTMLButtonElement>(null),
    fileInput = React.useRef<HTMLInputElement>(null);
  const crop = usePhotoCropper((data) => {
    setSrc(data);
    setError("");
  });
  return (
    <>
      <Group
        title="Avatares e foto"
        description="Passe o mouse sobre a foto e clique para abrir as mesmas opções do cadastro de atendentes."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Avatar name="Ana Exemplo" />
          <Avatar name="Bruno Exemplo" />
          <button
            ref={photoButton}
            type="button"
            aria-label="Opções da foto de exemplo"
            onClick={() => setMenuOpen((value) => !value)}
            className="relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-gradient-brand text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {src ? (
              <img src={src} alt="Foto demonstrativa" className="h-full w-full object-cover" />
            ) : (
              <Car className="h-8 w-8" />
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white opacity-0 transition hover:opacity-100">
              <Camera className="h-8 w-8" />
            </span>
          </button>
          <ProfilePhotoMenu
            open={menuOpen}
            anchorRef={photoButton}
            onClose={() => setMenuOpen(false)}
          >
            <ProfilePhotoMenuButton
              icon={<Eye className="h-4 w-4" />}
              onClick={() => {
                setMenuOpen(false);
                if (src) setPreview(true);
                else toast.info("Nenhuma foto na demonstração.");
              }}
            >
              Mostrar foto
            </ProfilePhotoMenuButton>
            <ProfilePhotoMenuButton
              icon={<Camera className="h-4 w-4" />}
              onClick={() => {
                setMenuOpen(false);
                setCamera(true);
              }}
            >
              Tirar foto
            </ProfilePhotoMenuButton>
            <ProfilePhotoMenuButton
              icon={<Upload className="h-4 w-4" />}
              onClick={() => {
                setMenuOpen(false);
                fileInput.current?.click();
              }}
            >
              Carregar foto
            </ProfilePhotoMenuButton>
            <div className="my-1 border-t border-border" />
            <ProfilePhotoMenuButton
              className="trash-action"
              icon={<Trash2 className="h-4 w-4" />}
              onClick={() => {
                setSrc("");
                setPreview(false);
                setMenuOpen(false);
              }}
            >
              Remover foto
            </ProfilePhotoMenuButton>
          </ProfilePhotoMenu>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            aria-label="Carregar foto de exemplo"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (
                !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
                file.size > 2 * 1024 * 1024
              ) {
                setError("Escolha PNG, JPEG ou WebP de até 2 MB.");
                return;
              }
              setError("");
              crop.choose(file);
            }}
          />
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Foto e recorte permanecem apenas nesta demonstração. Nenhum upload é enviado.
        </p>
      </Group>
      <Group title="Anexos e documentos">
        <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-surface-1 p-3">
          <FileText className="h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">documento-exemplo.pdf</p>
            <p className="text-xs text-muted-foreground">PDF · 128 KB · ilustrativo</p>
          </div>
          <Badge tone="success">Disponível</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => toast.info("Documento fictício: não há arquivo real para baixar.")}
          >
            <Download className="h-4 w-4" />
            Baixar exemplo
          </Button>
          <Button disabled variant="secondary" size="sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            Envio em andamento
          </Button>
        </div>
      </Group>
      {crop.dialog}
      <ProfilePhotoPreviewModal
        open={preview}
        src={src || undefined}
        onClose={() => setPreview(false)}
      />
      <ProfileCameraModal
        open={camera}
        onClose={() => setCamera(false)}
        onCapture={(data) => {
          setCamera(false);
          crop.choose(data);
        }}
      />
    </>
  );
}
function ChatDemo() {
  const [message, setMessage] = React.useState(""),
    [sent, setSent] = React.useState<string[]>([]);
  return (
    <>
      <Group
        title="Conversa e composição"
        description="Mensagens enviadas aparecem apenas na prévia. Nenhuma integração externa é acionada."
      >
        <div className="flex items-center gap-3 border-b border-border pb-3">
          <Avatar name="Contato Exemplo" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Contato Exemplo</p>
            <p className="text-xs text-muted-foreground">Atendimento demonstrativo · Online</p>
          </div>
          <Badge tone="success">Em atendimento</Badge>
        </div>
        <div className="space-y-3 rounded-lg bg-surface-1 p-3">
          <div className="max-w-[85%] rounded-xl border border-border bg-card p-3 text-sm">
            Olá! Preciso de ajuda com meu cadastro.
            <p className="mt-1 text-right text-[10px] text-muted-foreground">09:30</p>
          </div>
          {["Olá! Como posso ajudar?", ...sent].map((text, index) => (
            <div
              key={index}
              className="ml-auto max-w-[85%] rounded-xl bg-blue-600 p-3 text-sm text-white"
            >
              <p className="break-words">{text}</p>
              <span className="mt-1 flex items-center justify-end gap-1 text-[10px]">
                09:31
                <CheckCheck className="h-3 w-3" />
              </span>
            </div>
          ))}
        </div>
        <form
          className="flex min-w-0 items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (message.trim()) {
              setSent((x) => [...x, message.trim()]);
              setMessage("");
            }
          }}
        >
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Anexo demonstrativo"
            onClick={() => toast.info("Veja os exemplos na aba Arquivos e mídia.")}
          >
            <Paperclip className="h-4 w-4" />
          </Button>
          <Textarea
            aria-label="Mensagem demonstrativa"
            className="!min-h-10 flex-1"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Digite uma mensagem de exemplo..."
          />
          <Button
            type="submit"
            size="sm"
            aria-label="Enviar mensagem demonstrativa"
            disabled={!message.trim()}
          >
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </Group>
      <Group title="Histórico e auditoria">
        <ol className="ml-2 space-y-3 border-l border-border pl-4">
          {[
            ["09:30", "Registro criado", "Pessoa Exemplo"],
            ["09:35", "Responsável atualizado", "Administrador Exemplo"],
            ["09:40", "Atendimento concluído", "Pessoa Exemplo"],
          ].map(([time, event, actor]) => (
            <li key={time} className="relative">
              <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-primary" />
              <p className="text-sm font-medium">{event}</p>
              <p className="text-xs text-muted-foreground">
                {"13/11/2026 "}
                {time}
                {" · "}
                {actor}
              </p>
            </li>
          ))}
        </ol>
      </Group>
    </>
  );
}

// Referência estática: os exemplos não recebem foco nem executam ações.
const GLOSSARY_GROUPS = [
  [
    "Estrutura e navegação",
    [
      ["Título de tela", "Clientes", "Identifica a tela ou rotina aberta."],
      ["Descrição auxiliar", "3 registros.", "Complementa o título com contexto ou contagem."],
      ["Agrupador", "CADASTROS", "Separa os itens de um mesmo contexto no menu."],
      ["Sidebar", "☰  Cadastros", "Menu lateral com acesso às telas permitidas."],
      ["Item de menu", "▤  Clientes", "Entrada que identifica uma tela na sidebar."],
      ["Submenu", "⌄  Chat", "Conjunto de opções subordinadas a um item."],
      ["Breadcrumb", "Trixus › Cadastros › Clientes", "Mostra a posição da tela na navegação."],
      ["Aba", "Geral  |  Contatos", "Alterna contextos dentro da mesma tela."],
      ["Menu de ações", "⋮", "Reúne opções relacionadas a um registro."],
      ["Tooltip", "ⓘ Informação", "Explicação curta exibida ao apontar ou focar um elemento."],
    ],
  ],
  [
    "Campos e formulários",
    [
      ["Label", "Nome do cliente", "Nome visível do campo."],
      ["Campo obrigatório", "Nome *", "Asterisco indica preenchimento exigido."],
      ["Campo de texto", "Nome do exemplo", "Recebe texto em uma linha."],
      ["Placeholder", "Digite um nome...", "Orientação temporária dentro de um campo vazio."],
      ["Campo de pesquisa", "⌕ Buscar cliente...", "Recebe termos para localizar registros."],
      ["Seletor", "Jurídica ⌄", "Permite escolher uma opção de uma lista."],
      ["Campo de pesquisa e seleção", "⌕ FLOWID ⌄", "Localiza e seleciona um registro existente."],
      ["Área de texto", "Observações...", "Recebe texto com múltiplas linhas."],
      ["Campo de senha", "••••••  ◉", "Oculta a credencial e pode oferecer revelar/ocultar."],
      ["Campo numérico", "300,00", "Recebe quantidades ou valores numéricos."],
      ["Campo de data", "13/11/2026", "Recebe uma data, com calendário quando disponível."],
      ["Campo de hora", "14:30", "Recebe horário."],
      [
        "Campo de telefone",
        "+55 ⌄  (11) 98765-4321",
        "Combina código do país e número com máscara.",
      ],
      ["Campo com máscara", "12.345.678/0001-90", "Formata o valor conforme o tipo de informação."],
      ["Interruptor", "●━  Ativo", "Liga ou desliga uma opção."],
      ["Caixa de seleção", "☑ Selecionado", "Marca opções independentes."],
      ["Opção exclusiva", "◉ Opção A  ○ Opção B", "Seleciona apenas uma alternativa de um grupo."],
      ["Ajuda do campo", "Informe o telefone com DDD.", "Explica o preenchimento esperado."],
      ["Erro de validação", "Informe um nome.", "Indica por que o valor precisa ser corrigido."],
    ],
  ],
  [
    "Botões e estados",
    [
      ["Botão primário", "＋ Novo cadastro", "Destaca a ação principal da tela."],
      ["Botão secundário", "Cancelar", "Oferece uma ação complementar."],
      ["Botão somente com ícone", "⌕", "Executa uma ação identificada por ícone e nome acessível."],
      ["Visualizar registro", "◉", "Abre consulta; hover verde exclusivo desta ação de registros."],
      ["Duplicar registro", "▣", "Inicia uma cópia; mesmo fundo normal das demais ações."],
      ["Editar registro", "✎", "Abre edição do registro."],
      ["Excluir registro", "⌫", "Solicita confirmação antes de excluir."],
      ["Estado normal", "Disponível", "Aparência antes de interação."],
      [
        "Estado hover",
        "Mouse sobre o elemento",
        "Realce enquanto o ponteiro está sobre o elemento.",
      ],
      ["Estado de foco", "Contorno de foco", "Indica o controle selecionado pelo teclado."],
      ["Estado pressionado", "Pressionado", "Resposta visual durante o acionamento."],
      ["Estado desabilitado", "Indisponível", "Controle sem ação disponível no contexto atual."],
      ["Estado de carregamento", "◌ Carregando", "Informa que uma operação está em andamento."],
    ],
  ],
  [
    "Listagens, filtros e paginação",
    [
      [
        "Painel de filtros",
        "Busca  |  Situação",
        "Agrupa os critérios que limitam os registros apresentados.",
      ],
      [
        "Limpar filtros",
        "⌁",
        "Botão somente com ícone, na linha dos filtros; oculto sem filtros ativos.",
      ],
      ["Alternância lista/cards", "▦  ☷", "Escolhe a forma de apresentação dos mesmos registros."],
      ["Tabela", "CADASTRO  |  CIDADE  |  AÇÕES", "Organiza registros em linhas e colunas."],
      ["Cabeçalho da tabela", "CADASTRO  |  SITUAÇÃO", "Identifica o conteúdo das colunas."],
      ["Linha de registro", "Aurora  |  São Paulo-SP", "Apresenta os dados de um registro."],
      ["Coluna de ações", "◉  ▣  ✎  ⌫", "Reúne ações; título centralizado sobre os botões."],
      ["Card de cadastro", "Aurora Exemplo · Ativo", "Apresenta um registro em bloco individual."],
      [
        "Grade de cards",
        "▢  ▢  ▢",
        "Três cards por linha no desktop, adaptados ao espaço disponível.",
      ],
      [
        "Rodapé da listagem",
        "Mostrando 3 de 3",
        "Integra contagem e paginação; unido à tabela ou separado dos cards.",
      ],
      [
        "Seletor de quantidade por página",
        "25 ⌄",
        "Define quantos registros aparecem por página; fonte compacta e fundo igual ao rodapé.",
      ],
      ["Contagem de registros", "Mostrando 3 de 30", "Informa a quantidade visível e o total."],
      ["Paginação", "‹  1 / 3  ›", "Permite navegar entre páginas e identifica a página atual."],
    ],
  ],
  [
    "Modais e mídia",
    [
      ["Modal de novo cadastro", "Novo Cliente", "Formulário sobreposto para criar um registro."],
      ["Modal de consulta", "Visualizar Cliente", "Apresenta os dados sem edição."],
      ["Modal de edição", "Editar Cliente", "Permite alterar um registro existente."],
      [
        "Confirmação de exclusão",
        "Excluir “Aurora Exemplo”?",
        "Confirma a ação, destacando o nome entre aspas e em negrito.",
      ],
      [
        "Cabeçalho do modal",
        "Título                         ×",
        "Contém identificação e opção de fechar.",
      ],
      ["Rodapé do modal", "Cancelar  |  Salvar", "Reúne as ações finais do formulário."],
      [
        "Auditoria do cadastro",
        "Criado: 13/11/2026",
        "Informações de criação e alteração em consulta/edição, omitidas em novos cadastros.",
      ],
      ["Avatar", "AE", "Foto ou identificação visual de pessoa, empresa ou veículo."],
      [
        "Menu da foto",
        "Mostrar · Tirar · Carregar · Remover",
        "Ações da foto; Mostrar foto mantém seu estilo próprio.",
      ],
      ["Prévia da imagem", "▧", "Exibe a imagem ampliada antes ou após a seleção."],
      ["Recorte da foto", "▧  Recortar", "Ajusta a área da imagem usada como avatar."],
      ["Anexo", "▤ documento.pdf", "Arquivo associado a um registro ou mensagem."],
      ["Upload", "↑ Carregar arquivo", "Controle para selecionar e enviar um arquivo."],
    ],
  ],
  [
    "Dashboard, BI e feedback",
    [
      ["Indicador/KPI", "Total · 48", "Destaca uma medida resumida."],
      ["Gráfico de colunas", "▂ ▅ █", "Compara quantidades entre categorias."],
      ["Gráfico de barras", "━  ━━━", "Compara categorias em barras horizontais."],
      ["Gráfico de linha", "╱╲╱", "Mostra evolução de valores ao longo de um período."],
      ["Gráfico de área", "◢", "Realça volume e evolução com área preenchida."],
      ["Gráfico de pizza/donut", "◔", "Mostra participação das categorias no total."],
      ["Tabela de BI", "Categoria  |  Total", "Detalha medidas e agrupamentos."],
      [
        "Config. Dashboard",
        "⚙ Config. Dashboard",
        "Organiza e configura componentes do dashboard.",
      ],
      ["Alça de arrastar", "⠿", "Indica onde segurar para reposicionar um componente."],
      ["Barra de progresso", "━━━━░░", "Mostra avanço ou proporção."],
      ["Badge de situação", "● Ativo", "Identifica situação com texto e cor; apenas uma bolinha."],
      ["Alerta", "ⓘ Informação", "Mensagem contextual de informação, sucesso, atenção ou erro."],
      ["Notificação temporária", "✓ Salvo", "Retorno breve sobre uma ação."],
      ["Skeleton", "▰ ▰ ▰", "Reserva visual do conteúdo durante o carregamento."],
      [
        "Estado vazio",
        "Nenhum registro encontrado.",
        "Explica ausência de dados ou de resultados.",
      ],
      [
        "Estado de erro",
        "Não foi possível carregar.",
        "Informa falha e oferece recuperação quando aplicável.",
      ],
    ],
  ],
  [
    "Chat e histórico",
    [
      ["Lista de conversas", "Cliente · Última mensagem", "Organiza os atendimentos disponíveis."],
      [
        "Balão de mensagem",
        "Olá! Como posso ajudar?",
        "Apresenta uma mensagem recebida ou enviada.",
      ],
      [
        "Compositor de mensagem",
        "Digite uma mensagem...",
        "Área para preparar o conteúdo antes de enviar.",
      ],
      ["Ação de enviar", "➤", "Envia explicitamente o conteúdo preparado."],
      ["Confirmação de leitura", "✓✓", "Indica o estado de entrega/leitura quando disponível."],
      [
        "Linha do tempo",
        "14:30 · Cadastro alterado",
        "Ordena eventos e alterações cronologicamente.",
      ],
    ],
  ],
] as const;
function GlossaryPreview({ name }: { name: string }) {
  const iconClass = "h-4 w-4 shrink-0";
  const action = (Icon: typeof Eye, label: string, destructive = false) => (
    <Button
      type="button"
      variant={destructive ? "destructive" : "secondary"}
      size="icon"
      aria-label={label}
    >
      <Icon className={iconClass} />
    </Button>
  );
  const actions = (
    <div className="flex gap-2">
      {action(Eye, "Visualizar")}
      {action(Copy, "Duplicar")}
      {action(Pencil, "Editar")}
      {action(Trash2, "Excluir", true)}
    </div>
  );
  const quantity = (
    <Select
      aria-label="Itens por página ilustrativos"
      defaultValue="25"
      className="!h-6 !min-h-6 !w-16 !rounded-md !px-2 !py-0 !pr-6 text-xs"
    >
      <option>25</option>
    </Select>
  );
  const pages = (
    <div className="flex items-center gap-2">
      <Button size="icon" variant="ghost">
        <ChevronLeft className={iconClass} />
      </Button>
      <span className="text-xs">1 / 3</span>
      <Button size="icon" variant="ghost">
        <ChevronRight className={iconClass} />
      </Button>
    </div>
  );
  const customerCard = (
    <Card>
      <div className="flex justify-between gap-2">
        <strong className="text-sm">Aurora Exemplo</strong>
        <Badge tone="success">Ativo</Badge>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">São Paulo-SP</p>
      <div data-record-actions className="mt-3 flex justify-end border-t border-border pt-2">
        <RecordActionGroup>{actions}</RecordActionGroup>
      </div>
    </Card>
  );
  const table = (
    <DataTable className="w-full text-left text-xs">
      <DataTableHead className="bg-surface-2">
        <DataTableRow>
          <RecordActionsHeader className="p-2">Cadastro</RecordActionsHeader>
          <RecordActionsHeader className="p-2">Cidade</RecordActionsHeader>
        </DataTableRow>
      </DataTableHead>
      <DataTableBody>
        <DataTableRow className="border-t border-border">
          <DataTableCell className="p-2">Aurora Exemplo</DataTableCell>
          <DataTableCell className="p-2">São Paulo-SP</DataTableCell>
        </DataTableRow>
      </DataTableBody>
    </DataTable>
  );
  switch (name) {
    case "Título de tela":
      return <h4 className="text-2xl font-semibold">Clientes</h4>;
    case "Descrição auxiliar":
      return <p className="text-sm text-muted-foreground">3 registros</p>;
    case "Agrupador":
      return <p className="text-xs font-semibold uppercase text-muted-foreground">Cadastros</p>;
    case "Sidebar":
      return (
        <aside className="rounded-lg border border-border bg-surface-1 p-3">
          <p className="px-2 text-xs font-semibold text-muted-foreground">CADASTROS</p>
          <div className="mt-2 flex items-center gap-3 rounded-lg bg-surface-2 py-2 pl-5">
            <Building2 className={iconClass} />
            Clientes
          </div>
        </aside>
      );
    case "Item de menu":
      return (
        <Button variant="ghost">
          <Building2 className={iconClass} />
          Clientes
        </Button>
      );
    case "Submenu":
      return (
        <div className="flex items-center gap-3 p-2">
          <MessageSquare className={iconClass} />
          Chat
          <ChevronDown className={iconClass} />
        </div>
      );
    case "Breadcrumb":
      return (
        <nav className="flex flex-wrap items-center gap-2 text-xs">
          <Home className={iconClass} />
          <ChevronRight className={iconClass} />
          Cadastros
          <ChevronRight className={iconClass} />
          <strong>Clientes</strong>
        </nav>
      );
    case "Aba":
      return (
        <div className="flex border-b border-border text-sm">
          <span className="border-b-2 border-primary px-4 py-3 text-primary">Geral</span>
          <span className="px-4 py-3 text-muted-foreground">Contatos</span>
        </div>
      );
    case "Menu de ações":
      return (
        <div className="w-fit rounded-lg border border-border bg-card p-2 shadow-sm">{actions}</div>
      );
    case "Tooltip":
      return (
        <div className="w-fit rounded-md bg-foreground px-3 py-2 text-xs text-background">
          Informação contextual
        </div>
      );
    case "Label":
      return <label className="text-sm font-medium">Nome do cliente</label>;
    case "Campo obrigatório":
      return (
        <Field label="Nome *">
          <Input readOnly value="Aurora Exemplo" />
        </Field>
      );
    case "Campo de texto":
      return <Input readOnly value="Aurora Exemplo" />;
    case "Placeholder":
      return <Input readOnly placeholder="Digite um nome..." />;
    case "Campo de pesquisa":
      return <SearchInput value="" onChange={() => {}} placeholder="Buscar cliente..." />;
    case "Seletor":
      return (
        <Select defaultValue="Jurídica">
          <option>Jurídica</option>
        </Select>
      );
    case "Campo de pesquisa e seleção":
      return (
        <div className="relative">
          <Input readOnly value="FLOWID" className="pl-9 pr-9" />
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <ChevronDown className="absolute right-3 top-3 h-4 w-4 text-muted-foreground" />
        </div>
      );
    case "Área de texto":
      return <Textarea readOnly placeholder="Observações..." />;
    case "Campo de senha":
      return (
        <div className="relative">
          <Input type="password" readOnly value="exemplo" />
          <Eye className="absolute right-3 top-3 h-4 w-4" />
        </div>
      );
    case "Campo numérico":
      return <Input readOnly value="300,00" inputMode="decimal" />;
    case "Campo de data":
      return <Input type="date" readOnly value="2026-11-13" />;
    case "Campo de hora":
      return <Input type="time" readOnly value="14:30" />;
    case "Campo de telefone":
      return (
        <div className="flex items-center rounded-lg border border-border bg-surface-1">
          <span className="flex items-center gap-1 pl-3 text-sm">
            +55
            <ChevronDown className="h-3 w-3" />
          </span>
          <Input readOnly value="(11) 98765-4321" className="!border-0 !bg-transparent" />
        </div>
      );
    case "Campo com máscara":
      return <Input readOnly value="12.345.678/0001-90" />;
    case "Interruptor":
      return (
        <div className="flex items-center gap-2">
          <Switch checked />
          Ativo
        </div>
      );
    case "Caixa de seleção":
      return (
        <div className="flex items-center gap-2">
          <Checkbox checked />
          Selecionado
        </div>
      );
    case "Opção exclusiva":
      return (
        <RadioGroup defaultValue="a" className="flex gap-3">
          <div className="flex items-center gap-2">
            <RadioGroupItem value="a" />
            Opção A
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="b" />
            Opção B
          </div>
        </RadioGroup>
      );
    case "Ajuda do campo":
      return (
        <Field label="Telefone" hint="Informe o telefone com DDD.">
          <Input readOnly />
        </Field>
      );
    case "Erro de validação":
      return (
        <Field label="Nome" error="Informe um nome.">
          <Input readOnly aria-invalid />
        </Field>
      );
    case "Botão primário":
      return (
        <Button>
          <Plus className={iconClass} />
          Novo cadastro
        </Button>
      );
    case "Botão secundário":
      return <Button variant="secondary">Cancelar</Button>;
    case "Botão somente com ícone":
      return action(Search, "Pesquisar");
    case "Visualizar registro":
      return action(Eye, "Visualizar");
    case "Duplicar registro":
      return action(Copy, "Duplicar");
    case "Editar registro":
      return action(Pencil, "Editar");
    case "Excluir registro":
      return action(Trash2, "Excluir", true);
    case "Estado normal":
      return <Button variant="secondary">Disponível</Button>;
    case "Estado hover":
      return (
        <Button variant="secondary" className="!bg-surface-3">
          Mouse sobre o elemento
        </Button>
      );
    case "Estado de foco":
      return (
        <Button variant="secondary" className="ring-2 ring-primary ring-offset-2">
          Foco
        </Button>
      );
    case "Estado pressionado":
      return <Button className="brightness-95">Pressionado</Button>;
    case "Estado desabilitado":
      return <Button disabled>Indisponível</Button>;
    case "Estado de carregamento":
      return (
        <Button disabled>
          <Loader2 className={`${iconClass} animate-spin`} />
          Carregando
        </Button>
      );
    case "Painel de filtros":
      return (
        <Card>
          <div className="grid gap-2">
            <Field label="Busca">
              <SearchInput value="Aurora" onChange={() => {}} placeholder="Buscar cliente..." />
            </Field>
            <Field label="Situação">
              <Select>
                <option>Ativo</option>
              </Select>
            </Field>
          </div>
        </Card>
      );
    case "Limpar filtros":
      return action(FilterX, "Limpar filtros");
    case "Alternância lista/cards":
      return (
        <div className="flex gap-1">
          <Button size="icon">
            <LayoutGrid className={iconClass} />
          </Button>
          <Button size="icon" variant="secondary">
            <List className={iconClass} />
          </Button>
        </div>
      );
    case "Tabela":
    case "Cabeçalho da tabela":
    case "Linha de registro":
    case "Tabela de BI":
      return <div className="overflow-hidden rounded-lg border border-border">{table}</div>;
    case "Coluna de ações":
      return (
        <div className="w-fit space-y-2">
          <p className="text-center text-xs font-semibold">AÇÕES</p>
          {actions}
        </div>
      );
    case "Card de cadastro":
      return customerCard;
    case "Grade de cards":
      return (
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((n) => (
            <Card key={n}>
              <p className="text-xs">
                {"Cliente "}
                {n}
              </p>
              <Badge tone="success">Ativo</Badge>
            </Card>
          ))}
        </div>
      );
    case "Rodapé da listagem":
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 p-2 text-xs">
          <span>Mostrando 3 de 30</span>
          {quantity}
          {pages}
        </div>
      );
    case "Seletor de quantidade por página":
      return <div className="w-fit rounded-lg bg-surface-2 p-2">{quantity}</div>;
    case "Contagem de registros":
      return <span className="text-xs text-muted-foreground">Mostrando 3 de 30</span>;
    case "Paginação":
      return pages;
    case "Modal de novo cadastro":
    case "Modal de consulta":
    case "Modal de edição":
    case "Confirmação de exclusão":
      return (
        <div className="rounded-xl bg-black/10 p-3">
          <Card padding={false} className="overflow-hidden">
            <p className="border-b border-border p-3 text-sm font-semibold">
              {name === "Modal de novo cadastro"
                ? "Novo Cliente"
                : name === "Modal de consulta"
                  ? "Visualizar Cliente"
                  : name === "Modal de edição"
                    ? "Editar Cliente"
                    : "Excluir cadastro"}
            </p>
            <div className="p-3">
              {name === "Confirmação de exclusão" ? (
                <p className="text-sm">
                  {"Excluir "}
                  <strong>“Aurora Exemplo”</strong>?
                </p>
              ) : (
                <Field label="Nome">
                  <Input readOnly value="Aurora Exemplo" />
                </Field>
              )}
            </div>
            <div className="flex justify-end gap-2 bg-surface-2 p-3">
              <Button variant="secondary" size="sm">
                Cancelar
              </Button>
              <Button
                variant={name === "Confirmação de exclusão" ? "destructive" : "primary"}
                size="sm"
              >
                {name === "Confirmação de exclusão" ? "Excluir" : "Salvar"}
              </Button>
            </div>
          </Card>
        </div>
      );
    case "Cabeçalho do modal":
      return (
        <div className="flex items-center justify-between border-b border-border p-3">
          <strong>Título</strong>
          <Button variant="secondary" size="icon">
            <Plus className="h-4 w-4 rotate-45" />
          </Button>
        </div>
      );
    case "Rodapé do modal":
      return (
        <div className="flex justify-end gap-2 bg-surface-2 p-3">
          <Button variant="secondary" size="sm">
            Cancelar
          </Button>
          <Button size="sm">Salvar</Button>
        </div>
      );
    case "Auditoria do cadastro":
      return (
        <p className="text-xs">
          <strong>Criado:</strong>
          {" 13/11/2026"}
          <br />
          <strong>Editado:</strong>
          {" 13/11/2026"}
        </p>
      );
    case "Avatar":
      return <Avatar name="Ana Exemplo" />;
    case "Menu da foto":
      return (
        <div className="w-fit rounded-lg border border-border bg-card p-2 shadow-sm">
          {[
            [Eye, "Mostrar foto"],
            [Camera, "Tirar foto"],
            [Upload, "Carregar foto"],
            [Trash2, "Remover foto"],
          ].map(([Icon, label]) => {
            const I = Icon as typeof Eye;
            return (
              <div key={String(label)} className="flex items-center gap-2 p-2 text-xs">
                <I className={iconClass} />
                {String(label)}
              </div>
            );
          })}
        </div>
      );
    case "Prévia da imagem":
    case "Recorte da foto":
      return (
        <div
          className={`flex h-28 items-center justify-center bg-gradient-brand text-white ${name === "Recorte da foto" ? "rounded-full border-2 border-dashed border-white" : "rounded-lg"}`}
        >
          <Car className="h-12 w-12" />
        </div>
      );
    case "Anexo":
      return (
        <div className="flex items-center gap-2 rounded-lg border border-border p-3">
          <FileText className="h-6 w-6 text-primary" />
          <span className="text-xs">documento.pdf</span>
        </div>
      );
    case "Upload":
      return (
        <Button variant="secondary">
          <Upload className={iconClass} />
          Carregar arquivo
        </Button>
      );
    case "Indicador/KPI":
      return <KPI label="Total" value="48" icon={<Ticket className={iconClass} />} />;
    case "Gráfico de área":
      return (
        <svg viewBox="0 0 240 100" className="h-28 w-full text-primary">
          <path
            d="M10 85 L65 55 L120 65 L175 25 L230 10 L230 90 L10 90 Z"
            fill="currentColor"
            fillOpacity="0.2"
          />
          <path
            d="M10 85 L65 55 L120 65 L175 25 L230 10"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      );
    case "Gráfico de colunas":
    case "Gráfico de barras":
    case "Gráfico de linha":
    case "Gráfico de pizza/donut": {
      const config =
        demoDashboardComponents()[
          name === "Gráfico de colunas"
            ? 0
            : name === "Gráfico de barras"
              ? 1
              : name === "Gráfico de linha"
                ? 2
                : 4
        ];
      return (
        <DashboardComponentRenderer
          visualization={config.visualization}
          columns={2}
          valueMode="count"
          data={[
            { nome: "Chat", total: 48 },
            { nome: "Chamados", total: 32 },
            { nome: "Assinaturas", total: 20 },
          ]}
        />
      );
    }
    case "Config. Dashboard":
      return (
        <Button variant="secondary">
          <Settings className={iconClass} />
          Config. Dashboard
        </Button>
      );
    case "Alça de arrastar":
      return <GripVertical className="h-5 w-5 text-muted-foreground" />;
    case "Barra de progresso":
      return (
        <div className="h-2 w-full rounded-full bg-surface-3">
          <div className="h-2 w-2/3 rounded-full bg-primary" />
        </div>
      );
    case "Badge de situação":
      return <Badge tone="success">Ativo</Badge>;
    case "Alerta":
      return (
        <Alert tone="info" title="Informação">
          Mensagem contextual.
        </Alert>
      );
    case "Notificação temporária":
      return (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-card p-3 shadow-sm">
          <Check className="h-4 w-4 text-success" />
          Salvo com sucesso
        </div>
      );
    case "Skeleton":
      return (
        <div className="space-y-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      );
    case "Estado vazio":
      return (
        <div className="p-3 text-center">
          <Search className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="mt-2 text-sm">Nenhum registro encontrado.</p>
        </div>
      );
    case "Estado de erro":
      return (
        <Alert tone="destructive" title="Não foi possível carregar.">
          Tente novamente.
        </Alert>
      );
    case "Lista de conversas":
      return (
        <div className="flex items-center gap-3 rounded-lg border border-border p-3">
          <Avatar name="Cliente Exemplo" />
          <div>
            <p className="text-sm font-medium">Cliente Exemplo</p>
            <p className="text-xs text-muted-foreground">Última mensagem</p>
          </div>
        </div>
      );
    case "Balão de mensagem":
      return (
        <div className="w-fit rounded-xl bg-blue-600 p-3 text-sm text-white">
          Olá! Como posso ajudar?
        </div>
      );
    case "Compositor de mensagem":
      return (
        <div className="flex items-center gap-2">
          <Textarea readOnly placeholder="Digite uma mensagem..." />
          {action(Send, "Enviar")}
        </div>
      );
    case "Ação de enviar":
      return action(Send, "Enviar");
    case "Confirmação de leitura":
      return <CheckCheck className="h-4 w-4 text-primary" />;
    case "Linha do tempo":
      return (
        <ol className="border-l border-border pl-4">
          <li className="relative text-xs">
            <span className="absolute -left-[19px] top-1 h-1.5 w-1.5 rounded-full bg-primary" />
            <strong>Cadastro alterado</strong>
            <p className="text-muted-foreground">13/11/2026 · 14:30</p>
          </li>
        </ol>
      );
    default:
      return null;
  }
}

function ElementGlossary() {
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set());
  const id = React.useId();
  const allExpanded = expanded.size === GLOSSARY_GROUPS.length;
  return (
    <div className="space-y-3" data-element-glossary>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={allExpanded}
          onClick={() =>
            setExpanded(allExpanded ? new Set() : new Set(GLOSSARY_GROUPS.map(([title]) => title)))
          }
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform ${allExpanded ? "rotate-180" : ""}`}
          />
          {allExpanded ? "Recolher todos" : "Expandir todos"}
        </Button>
      </div>
      {GLOSSARY_GROUPS.map(([title, entries], index) => {
        const open = expanded.has(title);
        const panelId = `${id}-section-${index}`;
        return (
          <Card key={title} padding={false} className="min-w-0 overflow-hidden">
            <h3>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (next.has(title)) next.delete(title);
                    else next.add(title);
                    return next;
                  })
                }
                className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                <span className="text-base font-semibold">
                  {title}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    ({entries.length})
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  <span>{open ? "Recolher" : "Expandir"}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
                  />
                </span>
              </button>
            </h3>
            <div id={panelId} hidden={!open} className="border-t border-border px-4">
              <dl className="divide-y divide-border">
                {entries.map(([name, _example, explanation]) => (
                  <div
                    key={name}
                    className="grid min-w-0 gap-3 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
                  >
                    <div
                      inert
                      aria-hidden="true"
                      data-glossary-preview={name}
                      className="min-w-0 rounded-lg border border-border bg-background p-3 [&>*]:max-w-full"
                    >
                      <GlossaryPreview name={name} />
                    </div>
                    <div className="min-w-0">
                      <dt className="text-sm font-semibold">{name}</dt>
                      <dd className="mt-1 text-sm text-muted-foreground">{explanation}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
