import { NativeCallHistory } from "@/modules/calls/native-call-history";
import { HistoryRetentionModal } from "./history-retention-modal";
import { Settings, Printer, Download } from "lucide-react";
import { useChatFilterConfiguration } from "@/hooks/use-chat-filter-configuration";
import { useConfiguredContactFilters } from "@/hooks/use-configured-contact-filters";
import { ContactListFilter } from "@/components/chat-contact-list-filter";
import {
  CHAT_FILTER_DEFAULT_CONTACT_FIELDS,
  CHAT_FILTER_DEFAULTS,
} from "@/lib/chat-filter-configuration";
import { PAGE_WIDTH_CLASS, PAGE_VERTICAL_CLASS } from "@/lib/page-layout";
import * as React from "react";
import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import { historyTotalLabel } from "@/lib/history-total-label";
import { useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, MessageSquarePlus } from "lucide-react";
import { AppShellFull } from "@/components/app-shell";
import { Avatar, Button } from "@/components/trixus-library";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ActiveConversationOrchestrator,
  type ActiveConversationRequest,
} from "@/components/active-conversation-orchestrator";
import { canStartActiveConversation } from "@/lib/active-conversation-permissions";
import { conversationAuthorizationScope } from "@/lib/conversation-query-authorization";
import { DashboardFiltersBar } from "@/components/dashboard-filters";
import {
  datesForOperationalPeriod,
  type OperationalReportFilters,
} from "@/lib/operational-filters";
import { conversationTimestamp, num } from "@/lib/format";
import { formatPhoneVariable, maskBrazilPhone } from "@/lib/input-masks";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { conversationApi, messageApi, operationsApi } from "@/lib/trixus-api";
import { onRealtimeEvent } from "@/lib/realtime/client";
import { ContactPanel, MessageBubble } from "./conversation";
import { useConversationDocuments } from "./conversation-documents";
import { orderHistoryMessages } from "@/lib/history-message-order";
import { chatBackgroundStyle } from "@/lib/chat-appearance";

const PAGE_SIZE = 20;
const HISTORY_PERIODS = new Set([
  "today",
  "yesterday",
  "week",
  "previous_week",
  "month",
  "previous_month",
  "year",
  "previous_year",
  "7d",
  "30d",
  "custom",
]);

type HistoryFiltersMemory = {
  search: string;
  filters: OperationalReportFilters;
};

function defaultHistoryFilters(): OperationalReportFilters {
  return {
    period: "today",
    ...datesForOperationalPeriod("today"),
  };
}

function loadHistoryFilters(storageKey: string): HistoryFiltersMemory {
  const fallback = { search: "", filters: defaultHistoryFilters() };
  if (typeof window === "undefined") return fallback;

  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object") return fallback;
    const memory = parsed as Record<string, unknown>;
    if (!memory.filters || typeof memory.filters !== "object") return fallback;
    const filters = memory.filters as Record<string, unknown>;
    if (typeof filters.period !== "string" || !HISTORY_PERIODS.has(filters.period)) {
      return fallback;
    }
    return {
      search: typeof memory.search === "string" ? memory.search : "",
      filters: {
        period: filters.period as OperationalReportFilters["period"],
        ...(typeof filters.q === "string" ? { q: filters.q } : {}),
        ...(filters.conversationType === "contacts" || filters.conversationType === "groups"
          ? { conversationType: filters.conversationType }
          : {}),
        ...(typeof filters.departmentId === "string" ? { departmentId: filters.departmentId } : {}),
        ...(typeof filters.customerId === "string" ? { customerId: filters.customerId } : {}),
        ...(typeof filters.connectionId === "string" ? { connectionId: filters.connectionId } : {}),
        ...(typeof filters.closedByMembershipId === "string"
          ? { closedByMembershipId: filters.closedByMembershipId }
          : {}),
        ...(typeof filters.start === "string" ? { start: filters.start } : {}),
        ...(typeof filters.end === "string" ? { end: filters.end } : {}),
      },
    };
  } catch {
    return fallback;
  }
}

export function HistoricoPage({ initialConversationId }: { initialConversationId?: string }) {
  const [retentionOpen, setRetentionOpen] = React.useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = useSession((state) => state.user);
  const conversationScope = conversationAuthorizationScope(user);
  const filterConfiguration = useChatFilterConfiguration();
  const chatFilters = React.useMemo(
    () =>
      filterConfiguration.data?.configuration ?? {
        ...CHAT_FILTER_DEFAULTS,
        contactFields: [...CHAT_FILTER_DEFAULT_CONTACT_FIELDS],
        instances: false,
      },
    [filterConfiguration.data?.configuration],
  );
  const historyContactFilterConfiguration = React.useMemo(
    () => ({
      ...chatFilters,
      contactFields: (chatFilters.contactFields ?? []).filter((id) => id !== "tags"),
    }),
    [chatFilters],
  );
  const {
    catalog: contactCatalog,
    fields: contactFields,
    values: contactValues,
    setValue: setContactValue,
    clear: clearContactValues,
    serialized: contactFilters,
  } = useConfiguredContactFilters(conversationScope, historyContactFilterConfiguration);
  const canStartConversation = canStartActiveConversation(user?.permissions);
  const canOpenGroup =
    (user?.permissions?.includes("groups.read") ?? false) &&
    (user?.permissions?.includes("conversations.read") ?? false);
  const canViewPhone = user?.permissions?.includes("chat.phone.read") ?? false;
  const filtersStorageKey = `trixus.history.filters.${user?.empresaId ?? "no-tenant"}.${user?.portalAccessId ?? "internal"}.${user?.id ?? "anonymous"}`;
  const [search, setSearch] = React.useState(() => loadHistoryFilters(filtersStorageKey).search);
  const [reportFilters, setReportFilters] = React.useState<OperationalReportFilters>(
    () => loadHistoryFilters(filtersStorageKey).filters,
  );
  const [loadedFiltersStorageKey, setLoadedFiltersStorageKey] = React.useState(filtersStorageKey);
  const [page, setPage] = React.useState(1);
  const [selectedId, setActiveId] = React.useState<string | null>(initialConversationId ?? null);
  const [panelOpen, setPanelOpen] = React.useState(false);

  const clearConversationDeepLink = React.useCallback(
    (options: { clearSelection?: boolean } = {}) => {
      if (options.clearSelection) setActiveId(null);
      if (!initialConversationId) return;
      void navigate({
        to: "/chat/historico-conversas",
        search: { conversationId: undefined },
        replace: true,
      });
    },
    [initialConversationId, navigate],
  );

  React.useEffect(() => {
    const saved = loadHistoryFilters(filtersStorageKey);
    setSearch(saved.search);
    setReportFilters(saved.filters);
    setPage(1);
    setLoadedFiltersStorageKey(filtersStorageKey);
  }, [filtersStorageKey]);

  React.useEffect(() => {
    if (loadedFiltersStorageKey !== filtersStorageKey) return;
    try {
      window.localStorage.setItem(
        filtersStorageKey,
        JSON.stringify({ search, filters: reportFilters } satisfies HistoryFiltersMemory),
      );
    } catch {
      // A indisponibilidade do armazenamento não deve impedir o uso da tela.
    }
  }, [filtersStorageKey, loadedFiltersStorageKey, reportFilters, search]);

  const filters = React.useMemo(
    () => ({
      ...reportFilters,
      connectionId: chatFilters.instances ? reportFilters.connectionId : undefined,
      customerId: chatFilters.customers ? reportFilters.customerId : undefined,
      contactFilters,
      status: "fechada" as const,
      includeClosedByOptions: true,
      q: search.trim() || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [page, reportFilters, search, contactFilters, chatFilters.instances, chatFilters.customers],
  );

  React.useEffect(() => {
    if (initialConversationId) setActiveId(initialConversationId);
  }, [initialConversationId]);

  React.useEffect(() => setPage(1), [contactFilters]);
  React.useEffect(() => {
    if (!filterConfiguration.data) return;
    setReportFilters((current) => {
      const next = {
        ...current,
        ...(!chatFilters.instances ? { connectionId: undefined } : {}),
        ...(!chatFilters.customers ? { customerId: undefined } : {}),
      };
      return current.connectionId === next.connectionId && current.customerId === next.customerId
        ? current
        : next;
    });
  }, [filterConfiguration.data, chatFilters.instances, chatFilters.customers]);
  const history = useQuery({
    queryKey: ["operations", "history", conversationScope, filters],
    staleTime: 30_000,
    refetchOnMount: false,
    queryFn: () => operationsApi.history(filters),
  });
  const conversations = React.useMemo(
    () => (history.isError ? [] : (history.data?.items ?? [])),
    [history.data?.items, history.isError],
  );

  // Derive the fallback without an effect that can overwrite a user's click
  // when the list is refreshed or temporarily has no cached data.
  const activeId = selectedId ?? conversations[0]?.id ?? null;
  const selectedDetail = useQuery({
    queryKey: ["history-selected-conversation", conversationScope, activeId],
    queryFn: () => conversationApi.get(activeId!),
    enabled: !!activeId && !conversations.some((item) => item.id === activeId),
  });

  React.useEffect(
    () =>
      onRealtimeEvent((event) => {
        if (event.event.startsWith("message.") || event.event.startsWith("conversation.")) {
          queryClient.invalidateQueries({ queryKey: ["operations", "history"] });
          if (activeId) {
            queryClient.invalidateQueries({ queryKey: ["history-messages", activeId] });
          }
        }
      }),
    [activeId, queryClient],
  );

  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    (selectedDetail.data?.status === "fechada" ? selectedDetail.data : null);
  const [conversationRequest, setConversationRequest] =
    React.useState<ActiveConversationRequest | null>(null);
  const conversationRequestKey = React.useRef(0);
  const messages = useInfiniteQuery({
    queryKey: ["history-messages", activeId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      messageApi.list(activeId!, { limit: 100, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: !!activeId,
  });
  const orderedMessages = React.useMemo(
    () => orderHistoryMessages(messages.data?.pages.flatMap((page) => page.items) ?? []),
    [messages.data],
  );

  const canPrintExport = user?.permissions?.includes("conversations.export") ?? false;
  const { printConversation, exportConversation } = useConversationDocuments(
    active,
    orderedMessages,
    canPrintExport,
  );

  const handleNewConversation = () => {
    if (!active) return;
    if (active.is_group) {
      if (!canStartConversation || !canOpenGroup) return;
      void navigate({
        to: "/chat/$conversationId",
        params: { conversationId: active.id },
      });
      return;
    }
    if (!active.contact) return;
    conversationRequestKey.current += 1;
    setConversationRequest({ key: conversationRequestKey.current, contact: active.contact });
  };

  return (
    <AppShellFull>
      {user?.permissions?.includes("conversations.history.configure") && (
        <HistoryRetentionModal
          open={retentionOpen}
          onClose={() => setRetentionOpen(false)}
          onCleaned={() => {
            void queryClient.invalidateQueries({ queryKey: ["operations", "history"] });
          }}
        />
      )}
      <div
        className={`${PAGE_WIDTH_CLASS} flex h-full min-h-0 flex-col gap-3 ${PAGE_VERTICAL_CLASS}`}
      >
        <header
          className={`${selectedId ? "hidden lg:flex" : "flex"} flex-wrap items-center justify-between gap-3 sm:mb-2`}
        >
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Histórico de Conversas
            </h1>
            <p data-screen-subtitle="count" className="mt-1 text-sm text-muted-foreground">
              {history.isError
                ? "Não foi possível carregar os registros."
                : historyTotalLabel(history.data?.total ?? 0)}
            </p>
          </div>
          {user?.permissions?.includes("conversations.history.configure") && (
            <Button variant="secondary" size="sm" onClick={() => setRetentionOpen(true)}>
              <Settings className="h-4 w-4" />
              Configurar
            </Button>
          )}
        </header>

        <DashboardFiltersBar
          historicalInstances
          singleLine
          className={`${selectedId ? "hidden lg:flex" : ""} shrink-0`}
          value={reportFilters}
          onChange={(patch) => {
            clearConversationDeepLink({ clearSelection: true });
            setReportFilters((current) => ({ ...current, ...patch }));
            setPage(1);
          }}
          showDepartment={false}
          showCustomer={chatFilters.customers}
          customerLabel="Cliente do Contato"
          showInstance={chatFilters.instances}
          extraFiltersApplied={!!contactFilters}
          extraFilters={contactFields.map((field) => (
            <ContactListFilter
              key={field.id}
              field={field}
              value={contactValues[field.id] ?? ""}
              onChange={(value) => {
                clearConversationDeepLink({ clearSelection: true });
                setContactValue(field.id, value);
                setPage(1);
              }}
            />
          ))}
          showConversationType
          closedByOptions={history.data?.closedByOptions ?? []}
          onClear={() => {
            clearConversationDeepLink({ clearSelection: true });
            setSearch("");
            clearContactValues();
            setReportFilters(defaultHistoryFilters());
            setPage(1);
          }}
          search={{
            value: search,
            onChange: (value) => {
              clearConversationDeepLink({ clearSelection: true });
              setSearch(value);
              setPage(1);
            },
            placeholder: "Buscar protocolo, contato, grupo...",
          }}
        />

        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[380px_1fr]">
          <aside
            aria-label="Lista de conversas do histórico"
            className={`${selectedId ? "hidden lg:flex" : "flex"} min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card`}
          >
            <ScrollArea className="min-h-0 flex-1">
              <ul>
                {history.isLoading && (
                  <li className="px-4 py-8 text-center text-xs text-muted-foreground">
                    Carregando...
                  </li>
                )}
                {history.isError && (
                  <li
                    role="alert"
                    className="space-y-2 px-4 py-8 text-center text-xs text-destructive"
                  >
                    <p>Não foi possível carregar o histórico com os filtros selecionados.</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await Promise.all([
                          contactCatalog.refetch(),
                          filterConfiguration.refetch(),
                        ]);
                        await queryClient.invalidateQueries({
                          queryKey: ["operations", "history"],
                        });
                      }}
                    >
                      Recarregar filtros
                    </Button>
                  </li>
                )}
                {!history.isLoading && !history.isError && conversations.length === 0 && (
                  <li className="px-4 py-10 text-center text-xs text-muted-foreground">
                    Nenhuma conversa encontrada.
                  </li>
                )}
                {conversations.map((conversation) => {
                  const selected = conversation.id === activeId;
                  const displayName = conversationDisplayName(conversation);
                  return (
                    <li key={conversation.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(conversation.id);
                          void navigate({
                            to: "/chat/historico-conversas/$conversationId",
                            params: { conversationId: conversation.id },
                            search: { conversationId: undefined },
                          });
                          setPanelOpen(false);
                        }}
                        aria-pressed={selected}
                        className={`flex w-full items-start gap-3 border-b border-border/60 px-3 py-3 text-left transition ${
                          selected ? "bg-surface-2" : "hover:bg-surface-1"
                        }`}
                      >
                        <Avatar
                          name={displayName}
                          size={36}
                          src={conversation.contact?.avatar_url}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">{displayName}</p>
                            </div>
                            <ConversationListClosureMeta
                              closedAt={conversation.closed_at ?? conversation.last_message_at}
                            />
                          </div>
                          <div className="flex min-w-0 items-center justify-between gap-3 text-[11px] text-muted-foreground">
                            <span className="truncate">
                              {!conversation.is_group &&
                              canViewPhone &&
                              conversation.contact?.telefone
                                ? formatHistoryPhone(conversation.contact.telefone)
                                : ""}
                            </span>
                            <span
                              className="shrink-0 font-mono text-[10px] text-foreground/80"
                              aria-label={`protocolo ${conversation.protocolo ?? "não informado"}`}
                            >
                              #{conversation.protocolo ?? "-"}
                            </span>
                          </div>
                          <div
                            className="flex min-w-0 flex-nowrap items-center gap-1.5 text-[10px] text-muted-foreground"
                            aria-label="Instância, departamento e atendente do encerramento"
                          >
                            <span
                              aria-label="Cor da instância"
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  conversation.connection?.color ?? "var(--muted-foreground)",
                              }}
                            />
                            <span className="min-w-0 truncate">
                              {[
                                conversation.connection?.name ?? "Sem instância",
                                conversation.department?.nome ?? "Sem departamento",
                                conversation.closed_by?.nome ??
                                  conversation.agent?.nome ??
                                  conversation.assigned_membership_name_snapshot ??
                                  "Sem atendente",
                              ].join(" - ")}
                            </span>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </ScrollArea>

            <footer
              data-listing-footer
              className="flex items-center justify-between border-t border-border bg-surface-2 px-3 py-2 text-xs text-muted-foreground"
            >
              <span>
                Pagina {num(history.data?.page ?? page)} de {num(history.data?.totalPages ?? 1)}
              </span>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= (history.data?.totalPages ?? 1)}
                  onClick={() => setPage((current) => current + 1)}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </footer>
          </aside>

          <section
            aria-label="Conversa do histórico"
            className={`${selectedId ? "flex" : "hidden lg:flex"} min-h-0 overflow-hidden rounded-xl border border-border bg-card shadow-card`}
          >
            {active ? (
              <>
                <div className="conversation-width flex min-w-0 flex-1 flex-col">
                  <header className="grid grid-cols-[32px_40px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b border-border px-3 py-3 md:flex md:flex-wrap md:justify-between md:gap-3 md:px-4">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="row-span-2 lg:hidden"
                      aria-label="Voltar para a lista do histórico"
                      onClick={() => {
                        setActiveId(null);
                        clearConversationDeepLink();
                        setPanelOpen(false);
                      }}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <button
                      type="button"
                      onClick={() => active.contact && setPanelOpen((current) => !current)}
                      aria-expanded={panelOpen}
                      aria-label="Abrir informações do contato"
                      className="contents text-left md:flex md:min-w-0 md:flex-1 md:items-center md:gap-3 md:rounded-lg md:px-1 md:py-0.5 md:transition md:hover:bg-surface-2/60 md:focus:outline-none md:focus:ring-2 md:focus:ring-primary/40"
                    >
                      <span className="row-span-2">
                        <Avatar
                          name={conversationDisplayName(active)}
                          size={40}
                          src={active.contact?.avatar_url}
                        />
                      </span>
                      <div className="contents md:block md:min-w-0">
                        <div className="col-start-3 col-end-5 row-start-1 flex min-w-0 items-center gap-2">
                          <p className="truncate text-sm font-semibold">
                            {conversationDisplayName(active)}
                          </p>
                        </div>
                        <div className="col-start-3 row-start-2 min-w-0">
                          <p className="truncate text-[11px] text-muted-foreground">
                            {canViewPhone && active.contact?.telefone
                              ? formatHistoryPhone(active.contact.telefone)
                              : ""}
                          </p>
                          {active.protocolo && (
                            <p className="text-[11px] text-muted-foreground">#{active.protocolo}</p>
                          )}
                        </div>
                      </div>
                    </button>
                    <div className="col-start-4 row-start-2 flex shrink-0 items-center justify-end gap-2 md:gap-3">
                      <NativeCallHistory conversationId={active.id} canExport={canPrintExport} />
                      {canPrintExport && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="max-sm:w-8 max-sm:px-0"
                            aria-label="Imprimir conversa"
                            title="Imprimir conversa"
                            onClick={printConversation}
                          >
                            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="conversation-action-label hidden sm:inline">
                              Imprimir conversa
                            </span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="max-sm:!h-8 max-sm:!w-8 max-sm:!p-0"
                            aria-label="Exportar conversa"
                            title="Exportar conversa"
                            onClick={exportConversation}
                          >
                            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="conversation-action-label hidden sm:inline">
                              Exportar conversa
                            </span>
                          </Button>
                        </>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="record-action-button hover:!border-primary hover:!bg-primary hover:!text-primary-foreground focus-visible:!border-primary focus-visible:!bg-primary focus-visible:!text-primary-foreground"
                        onClick={handleNewConversation}
                        disabled={!canStartConversation || (active.is_group && !canOpenGroup)}
                        data-emphasized-new-conversation="history"
                        aria-label="Nova conversa"
                        title="Nova conversa"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        <span className="conversation-action-label hidden sm:inline">
                          Nova conversa
                        </span>
                      </Button>
                    </div>
                  </header>

                  <div
                    className="inbox-message-background min-h-0 flex-1 overflow-y-auto px-2 py-6"
                    style={chatBackgroundStyle(user?.chatBackgroundColor, user?.chatBackgroundMode)}
                  >
                    <div className="w-full">
                      <div className="space-y-3">
                        {messages.hasNextPage && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={messages.isFetchingNextPage}
                            onClick={() => messages.fetchNextPage()}
                          >
                            {messages.isFetchingNextPage
                              ? "Carregando…"
                              : "Carregar mensagens anteriores"}
                          </Button>
                        )}
                        {orderedMessages.map((message) => {
                          const interactiveOptions =
                            message.interactive_data?.kind === "quick-reply"
                              ? message.interactive_data.options.map((option) => option.text)
                              : message.interactive_data?.kind === "list"
                                ? message.interactive_data.sections.flatMap((section) =>
                                    section.options.map((option) => option.title),
                                  )
                                : [];
                          const existingInteractiveAnswer = interactiveOptions.length
                            ? orderedMessages.find(
                                (reply) =>
                                  reply.direction === "outbound" &&
                                  reply.quoted?.message_id === message.id,
                              )
                            : undefined;
                          const quickReplyAnsweredOption = existingInteractiveAnswer
                            ? interactiveOptions.find(
                                (option) =>
                                  option.trim() === existingInteractiveAnswer.content.trim(),
                              )
                            : undefined;
                          return (
                            <MessageBubble
                              key={message.id}
                              m={message}
                              mediaAccessAllowed
                              agents={[]}
                              contactName={conversationDisplayName(active)}
                              contactAvatarUrl={active.contact?.avatar_url}
                              isGroup={active.is_group}
                              conversationOriginatedAsLead={
                                active.originated_as_lead ?? active.is_lead
                              }
                              galleryImages={orderedMessages.filter(
                                (item) => item.type === "image" && !item.deleted_for_everyone,
                              )}
                              quickReplyAnswered={!!existingInteractiveAnswer}
                              quickReplyAnsweredOption={quickReplyAnsweredOption}
                              readOnly
                            />
                          );
                        })}
                        {!messages.isLoading && orderedMessages.length === 0 && (
                          <p className="pt-8 text-center text-xs text-muted-foreground">
                            Nenhuma mensagem registrada.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {active.contact && panelOpen && (
                  <ContactPanel contactId={active.contact.id} onClose={() => setPanelOpen(false)} />
                )}
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
                Selecione uma conversa para visualizar o histórico.
              </div>
            )}
          </section>
        </div>
        <ActiveConversationOrchestrator
          request={conversationRequest}
          onCancel={() => setConversationRequest(null)}
        />
      </div>
    </AppShellFull>
  );
}

function formatHistoryPhone(value: string) {
  const raw = value.trim();
  const digits = raw.replace(/\D/g, "");
  const hasBrazilCountryCode = digits.startsWith("55") && digits.length > 11;
  const phone = parsePhoneNumberFromString(
    !raw.startsWith("+") && hasBrazilCountryCode ? `+${digits}` : raw,
    "BR",
  );
  // Restore the existing Brazilian legacy-mobile presentation rule only after
  // identifying a valid Brazilian number. Other countries retain their value.
  if (phone?.country !== "BR" || !phone.isValid()) return raw;
  return maskBrazilPhone(formatPhoneVariable(phone.number));
}

function conversationDisplayName(conversation: {
  is_group: boolean;
  group_name?: string | null;
  contact?: { nome?: string | null } | null;
}) {
  if (conversation.is_group && conversation.group_name?.trim())
    return conversation.group_name.trim();
  return conversation.contact?.nome?.trim() || (conversation.is_group ? "Grupo" : "Contato");
}

function ConversationListClosureMeta({ closedAt }: { closedAt: string }) {
  const timestamp = conversationTimestamp(new Date(closedAt).getTime());
  const timestampLabel = timestamp.day ? `${timestamp.day} ${timestamp.time}` : timestamp.time;
  return (
    <span
      className="shrink-0 text-right text-[10px] leading-4 text-muted-foreground"
      aria-label={`Encerrada em ${timestampLabel}`}
    >
      <span className="block font-mono">{timestampLabel}</span>
    </span>
  );
}
