import { WhatsAppMessageText } from "@/components/trixus-library/whatsapp-message-text";
import { NativeCallConversationHost } from "@/modules/calls/native-call-host-context";
import {
  useNativeCallHost,
  prepareCallInvitation,
  type PreparedCallInvitation,
} from "@/modules/calls/native-call-context";
import { CallInvitationPreview } from "@/components/trixus-library";
import { ConversationAiPanel } from "./conversation-ai-panel";
import { normalizeSystemLogLabel, useConversationDocuments } from "./conversation-documents";
import { TransferModal } from "./transfer-modal";
import {
  takeConversationAction,
  subscribeConversationAction,
  conversationActionRevision,
  type ConversationActionIntent,
} from "@/lib/conversation-action-intent";
import { AudioTranscription } from "@/components/audio-transcription";
import { ColorInput } from "@/components/trixus-library/color-input";
import {
  InteractiveMessageFooter,
  interactiveMessageActionClassName,
} from "@/components/trixus-library/interactive-message-footer";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { selectedInteractiveOption } from "@/lib/interactive-answer";
import { MetaTemplatePicker } from "@/components/meta-template-picker";
import { ConversationWorkspace } from "./conversation-workspace";
import { CONVERSATION_REFRESHED_EVENT } from "@/lib/refresh-inbox";
import { ConfirmationWarning } from "@/components/trixus-library/confirmation-warning";
import { createClipboardImageQueue } from "./clipboard-media";
import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
} from "@/lib/unified-session-runtime";
import { ScrollToLatestButton } from "@/components/scroll-to-latest-button";
import { useChatFilterConfiguration } from "@/hooks/use-chat-filter-configuration";
import * as React from "react";
import { useNavigate, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Info,
  ExternalLink,
  SendHorizontal,
  ArrowRightLeft,
  CircleCheckBig,
  Mic,
  Square,
  Trash2,
  Play,
  Pause,
  Paperclip,
  X,
  Link as LinkIcon,
  Tag as TagIcon,
  Plus,
  Pencil,
  Ticket,
  Reply,
  Download,
  RefreshCw,
  Eye,
  List,
  ArrowLeft,
  ContactRound,
  Phone,
  Forward,
  Ban,
  Sparkles,
  FileText,
  Image as ImageIcon,
  AlertTriangle,
  Search,
  Pin,
  PinOff,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { toast as systemToast } from "sonner";
// Notificações desativadas nesta tela — nenhum toast deve aparecer no chat.
const toast = {
  success: (_?: unknown) => {},
  error: (_?: unknown) => {},
  message: (_?: unknown) => {},
  info: (_?: unknown) => {},
};
import { InboxLayout } from "./inbox";
import { Avatar, Button, CloseButton, Field, Input, Select } from "@/components/trixus-library";
import { useIsMobile } from "@/hooks/use-mobile";
import { MessageStatusIcon } from "@/components/message-status-icon";
import { TicketRichTextContent } from "@/components/ticket-rich-text-content";
import { CollapsibleMessageText } from "@/components/collapsible-message-text";
import { DepartmentIcon } from "@/components/department-icon";
import { MessageActionsMenu } from "@/components/message-actions-menu";
import { MessageEmojiPicker } from "@/components/message-emoji-picker";
import { ConversationComposerActions } from "./conversation-composer-actions";
import { InboxContactPicker, type SharedContactSelection } from "@/components/inbox-contact-picker";
import { ProfileCameraModal } from "@/components/profile-photo-controls";
import { ScheduleMessageModal } from "@/components/schedule-message-modal";
import { Modal, ConfirmDialog } from "@/components/trixus-library";
import { useDisclosure } from "@/hooks/use-disclosure";
import { formatBrazilPhoneWithDdi, formatPhoneVariable, maskBrazilPhone } from "@/lib/input-masks";
import {
  conversationApi,
  aiApi,
  crmApi,
  messageApi,
  organizationApi,
  onboardingApi,
  quickReplyApi,
  type ApiMessage,
  type ApiAiTicketDraft,
  type ApiQuickReply as QuickReply,
  type ApiTag as Tag,
  TrixusApiError,
} from "@/lib/trixus-api";
import {
  createSequence,
  quickReplyAttachmentMediaType,
  quickReplyMessages,
  sendSequence,
  type SequenceDraft,
} from "@/lib/quick-reply-sequence";
import { handleComposerEscape, textToRestoreAfterQuickReply } from "@/lib/composer-escape";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import {
  DEFAULT_CHAT_BUBBLE_COLOR,
  DEFAULT_CHAT_BUBBLE_TEXT_COLOR,
  DEFAULT_CUSTOMER_BUBBLE_COLOR,
  DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR,
  chatBackgroundStyle,
  normalizeHexColor,
} from "@/lib/chat-appearance";
import { conversationAuthorizationScope } from "@/lib/conversation-query-authorization";
import { orderConversationMessages } from "@/lib/conversation-message-order";
import { conversationTimestamp, displayDateTime, fmtDate, fmtLogStamp } from "@/lib/format";
import { conversationDayLabel } from "./conversation-day-label";
import { useQueuePrefs } from "@/lib/queue-prefs";
import { useChatPerms } from "@/lib/perms";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { sortByOptionLabel } from "@/lib/sort-options";
import { resolveMessageVariables, type MessageVariableContext } from "@/lib/message-variables";
import { ticketContactRequirements } from "@/lib/ticket-contact-readiness";
import {
  filesFromTransfer,
  messageMediaType,
  sendMediaQueue,
  type MessageMediaType,
} from "@/lib/message-media-queue";
import { formatMessageAttachmentSize } from "@/lib/message-attachment";
import { invalidateConversationQueries } from "@/lib/realtime/invalidate-conversation";
import { startTyping, stopTyping } from "@/lib/realtime/client";
import {
  availableTransferQueues,
  currentTransferQueue,
  type TransferQueue,
} from "@/lib/conversation-transfer";
import {
  getInboxTab,
  setInboxTab,
  subscribeInboxTab,
  type InboxTabId,
} from "@/lib/inbox-tab-state";
import {
  departmentsForConnection,
  favoriteDepartmentForConnection,
} from "@/lib/favorite-department";
import { ContactFormModal, contactPayload } from "@/routes/contatos";
import { InboxImageViewer } from "@/components/inbox-image-viewer";
import { PendingMediaPreview } from "@/components/pending-media-preview";
import { TicketEditor } from "@/modules/tickets/page";
import {
  CALL_UNAVAILABLE_MESSAGE,
  ConversationCallButton,
} from "@/components/conversation-call-button";

let quickReplyDraftScope: string | null = null;
const quickReplyDrafts = new Map<string, SequenceDraft>();

type Message = ApiMessage;
type MentionOption = { id: string; label: string; phone: string };

function preferredRecordingMimeType() {
  const candidates = [
    "audio/ogg;codecs=opus",
    "audio/webm;codecs=opus",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
  ];
  return candidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

function audioExtension(mimeType: string) {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes("ogg")) return "ogg";
  if (normalized.includes("mp4") || normalized.includes("m4a")) return "m4a";
  if (normalized.includes("mpeg") || normalized.includes("mp3")) return "mp3";
  return "webm";
}

function formatRecordingDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function AudioWaveform({ active = false, progress = 0 }: { active?: boolean; progress?: number }) {
  const bars = [4, 8, 14, 9, 18, 11, 22, 15, 8, 19, 12, 24, 15, 9, 18, 12, 21, 8, 15, 11, 19, 7];
  return (
    <span className="flex min-w-0 flex-1 items-center gap-0.5" aria-hidden="true">
      {bars.map((height, index) => (
        <span
          key={index}
          className={`w-1 shrink-0 rounded-full transition-colors ${
            index / bars.length <= progress ? "bg-primary" : "bg-muted-foreground/40"
          } ${active ? "animate-pulse" : ""}`}
          style={{ height: `${height}px`, animationDelay: `${index * 35}ms` }}
        />
      ))}
    </span>
  );
}

function AudioPreview({
  src,
  duration,
  disabled,
  onDiscard,
  onSend,
  sending,
}: {
  src: string;
  duration: string;
  disabled: boolean;
  onDiscard: () => void;
  onSend: () => void;
  sending: boolean;
}) {
  const audioRef = React.useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = React.useState(false);
  const [progress, setProgress] = React.useState(0);

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  return (
    <div className="flex min-h-14 w-full items-center gap-2 rounded-xl border border-border bg-card px-2 py-2 shadow-card">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        className="sr-only"
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setProgress(audio.duration ? audio.currentTime / audio.duration : 0);
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
      />
      <Button
        variant="secondary"
        size="icon"
        className="h-9 w-9 shrink-0 rounded-full"
        onClick={() => void togglePlayback()}
        disabled={disabled}
        aria-label={playing ? "Pausar Gravação" : "Continuar Gravação"}
        title={playing ? "Pausar Gravação" : "Continuar Gravação"}
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </Button>
      <AudioWaveform progress={progress} />
      <span className="shrink-0 font-mono text-xs text-muted-foreground">{duration}</span>
      <Button
        variant="ghost"
        size="icon"
        className="h-9 w-9 shrink-0"
        aria-label="Apagar Gravação"
        title="Apagar Gravação"
        disabled={disabled}
        onClick={onDiscard}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
      <Button
        variant="primary"
        size="icon"
        className="h-9 w-9 shrink-0 rounded-full"
        aria-label={sending ? "Enviando" : "Enviar"}
        title={sending ? "Enviando" : "Enviar"}
        disabled={disabled}
        onClick={onSend}
      >
        <SendHorizontal className="h-4 w-4" />
      </Button>
    </div>
  );
}

function isContactCardMessage(message: Message) {
  const fileName = message.media_data?.file_name ?? "";
  const mimeType = message.media_data?.mime_type ?? "";
  return message.type === "document" && (mimeType === "text/vcard" || /\.vcf$/i.test(fileName));
}

function isSafeDocumentPreviewMimeType(value: string | undefined) {
  const mimeType = value?.split(";", 1)[0].trim().toLowerCase();
  return ["application/pdf", "text/plain", "text/csv"].includes(mimeType ?? "");
}

function isPreviewableDocument(message: Message) {
  const mimeType = message.media_data?.mime_type?.split(";", 1)[0].trim().toLowerCase() ?? "";
  const fileName = message.media_data?.file_name?.toLowerCase() ?? "";
  if (isSafeDocumentPreviewMimeType(mimeType)) return true;
  return (
    (!mimeType || mimeType === "application/octet-stream") && /\.(pdf|txt|csv)$/.test(fileName)
  );
}

function ContactCardMessage({
  message,
  mine,
  mediaReady,
}: {
  message: Message;
  mine: boolean;
  mediaReady: boolean;
}) {
  const [contact, setContact] = React.useState<{ name: string; phone: string } | null>(null);
  React.useEffect(() => {
    if (!mediaReady) return;
    let alive = true;
    void messageApi
      .downloadMedia(message.conversation_id, message.id, true)
      .then((blob) => blob.text())
      .then((card) => {
        if (!alive) return;
        const unfolded = card.replace(/\r?\n[ \t]/g, "");
        const name = unfolded.match(/^FN:(.*)$/im)?.[1]?.trim() || "Contato compartilhado";
        const phone = unfolded.match(/^TEL(?:;[^:]*)?:(.*)$/im)?.[1]?.trim() || "";
        setContact({ name: unescapeVCard(name), phone: unescapeVCard(phone) });
      })
      .catch(() => {
        if (alive) setContact({ name: "Contato compartilhado", phone: "" });
      });
    return () => {
      alive = false;
    };
  }, [mediaReady, message.conversation_id, message.id]);

  const name = contact?.name ?? "Contato compartilhado";
  const phone = contact?.phone ?? "";
  return (
    <div
      className={`w-64 overflow-hidden rounded-xl ${
        mine
          ? "bg-primary text-primary-foreground"
          : "border-2 border-primary bg-white text-slate-900"
      }`}
    >
      <div className="flex items-center gap-3 px-3 py-3">
        <Avatar name={name} size={42} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
          {phone && (
            <p
              className={`mt-0.5 flex items-center gap-1 text-xs ${mine ? "text-primary-foreground/75" : "text-slate-500"}`}
            >
              <Phone className="h-3 w-3" />
              {phone}
            </p>
          )}
        </div>
      </div>
      <button
        type="button"
        className={`flex w-full items-center justify-center gap-2 border-t px-3 py-2 text-sm font-semibold transition hover:brightness-110 ${
          mine
            ? "border-primary-foreground/25 text-primary-foreground"
            : "border-primary/30 text-primary"
        }`}
        aria-label={`Conversar com ${name}`}
        title="Contato compartilhado"
      >
        <ContactRound className="h-4 w-4" />
        Conversar
      </button>
    </div>
  );
}

function unescapeVCard(value: string) {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\([\\,;:])/g, "$1")
    .trim();
}

export function ConversationPage({ conversationId }: { conversationId: string }) {
  const isMobile = useIsMobile();
  const inboxTab = React.useSyncExternalStore(subscribeInboxTab, getInboxTab, getInboxTab);
  const user = useSession((s) => s.user);
  const canPrintExportConversations = user?.permissions?.includes("conversations.export") ?? false;
  const conversationScope = conversationAuthorizationScope(user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(entitlements.data?.features);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const protocolNavigation = React.useRef<{
    contactId: string;
    targetId: string;
    scope: string;
    user: typeof user;
  } | null>(null);

  const {
    data: conv,
    error: conversationError,
    isLoading: conversationLoading,
  } = useQuery({
    queryKey: ["trixus", "conversations", conversationId, conversationScope],
    queryFn: () => conversationApi.get(conversationId),
    retry: (failureCount, error) =>
      !(error instanceof TrixusApiError && error.status === 404) && failureCount < 3,
  });

  const initializedInboxConversation = React.useRef<string | null>(null);
  const { data: routing } = useQuery({
    queryKey: ["trixus", "conversations", conversationId, "routing", conversationScope],
    queryFn: () => conversationApi.routing(conversationId),
    enabled: !!conv,
    retry: false,
  });
  React.useEffect(() => {
    if (!conv || initializedInboxConversation.current === conv.id) return;
    initializedInboxConversation.current = conv.id;
    const tab: InboxTabId =
      conv.status === "em_andamento"
        ? "ativas"
        : conv.status === "aguardando"
          ? "standby"
          : conv.is_lead
            ? "leads"
            : "fila";
    setInboxTab(tab);
  }, [conv]);

  const { data: mensagens = [], isLoading: messagesLoading } = useQuery({
    queryKey: ["trixus", "messages", conversationId],
    queryFn: () => messageApi.list(conversationId, { limit: 50 }).then((page) => page.items),
    enabled: !!conv,
    refetchInterval: 30_000,
  });
  const orderedMessages = React.useMemo(() => orderConversationMessages(mensagens), [mensagens]);
  const hasMessagesFromMultipleDays = React.useMemo(() => {
    const firstDay = orderedMessages[0]
      ? conversationDayLabel(orderedMessages[0].created_at)
      : null;
    return (
      !!firstDay &&
      orderedMessages.some((message) => conversationDayLabel(message.created_at) !== firstDay)
    );
  }, [orderedMessages]);

  const { data: memberships = [] } = useQuery({
    queryKey: ["trixus", "users", "conversation-transfer"],
    queryFn: organizationApi.listUsers,
  });
  const agents = React.useMemo(
    () =>
      memberships
        .filter(
          (membership) => membership.status === "ACTIVE" && membership.user.status === "ACTIVE",
        )
        .map((membership) => ({
          id: membership.id,
          userId: membership.user.id,
          nome:
            membership.presentationName?.trim() ||
            membership.user.presentationName?.trim() ||
            membership.user.name,
          email: membership.user.email,
        })),
    [memberships],
  );
  const messageAgents = React.useMemo(
    () => agents.map((agent) => ({ id: agent.userId, nome: agent.nome })),
    [agents],
  );
  const galleryImages = React.useMemo(
    () => orderedMessages.filter((message) => message.type === "image" && !!message.media_data),
    [orderedMessages],
  );
  const departmentsQuery = useQuery({
    queryKey: ["trixus", "chat-departments", "conversation-transfer"],
    queryFn: organizationApi.listChatDepartments,
  });
  const { data: apiDepartments = [], isLoading: departmentsLoading } = departmentsQuery;
  const { data: transferOptions } = useQuery({
    queryKey: ["trixus", "conversations", conversationId, "transfer-options"],
    queryFn: () => conversationApi.transferOptions(conversationId),
    enabled: !!conv,
  });
  const transferableMembershipIds = React.useMemo(
    () => new Set(transferOptions?.membershipIds ?? []),
    [transferOptions?.membershipIds],
  );
  const transferableDepartmentIds = React.useMemo(
    () => new Set(transferOptions?.departmentIds ?? []),
    [transferOptions?.departmentIds],
  );
  const departments = React.useMemo(
    () =>
      apiDepartments.map((department) => ({
        id: department.id,
        nome: department.name,
        cor: department.color,
        descricao: department.description,
      })),
    [apiDepartments],
  );

  const perms = useChatPerms();
  const showAgentName = perms.mostrar_nome_atendente;
  const mentionOptions = React.useMemo(() => {
    const byPhone = new Map<string, MentionOption>();
    for (const message of orderedMessages) {
      const phone = message.participant?.phone?.replace(/\D/g, "");
      if (!phone) continue;
      byPhone.set(phone, {
        id: message.participant?.external_id ?? `${phone}@s.whatsapp.net`,
        label: message.participant?.name || phone,
        phone,
      });
    }
    return Array.from(byPhone.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [orderedMessages]);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const timelineRef = React.useRef<HTMLDivElement>(null);
  const shouldFollowLatestRef = React.useRef(true);
  const initialScrollInterruptedRef = React.useRef(false);
  const initialScrollConversationRef = React.useRef<string | null>(conversationId);
  const [initialScrollReadyForConversation, setInitialScrollReadyForConversation] = React.useState<
    string | null
  >(null);
  const scrollToLatest = React.useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: "auto" });
    shouldFollowLatestRef.current = true;
  }, []);
  React.useLayoutEffect(() => {
    initialScrollConversationRef.current = conversationId;
    initialScrollInterruptedRef.current = false;
    shouldFollowLatestRef.current = true;
  }, [conversationId]);
  React.useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const onScroll = () => {
      shouldFollowLatestRef.current =
        element.scrollHeight - element.scrollTop - element.clientHeight <= 120;
    };
    const interruptInitialScroll = () => {
      initialScrollInterruptedRef.current = true;
      initialScrollConversationRef.current = null;
      shouldFollowLatestRef.current = false;
      setInitialScrollReadyForConversation(conversationId);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", interruptInitialScroll, { passive: true });
    element.addEventListener("touchstart", interruptInitialScroll, { passive: true });
    onScroll();
    return () => {
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", interruptInitialScroll);
      element.removeEventListener("touchstart", interruptInitialScroll);
    };
  }, [conversationId]);
  React.useLayoutEffect(() => {
    if (
      conversationLoading ||
      messagesLoading ||
      initialScrollConversationRef.current !== conversationId
    )
      return;
    let firstFrame = 0;
    let secondFrame = 0;
    let timeout = 0;
    let cancelled = false;
    const waitForImage = (image: HTMLImageElement) => {
      if (image.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        image.addEventListener("load", done, { once: true });
        image.addEventListener("error", done, { once: true });
      });
    };
    const canInitialScroll = () =>
      !cancelled &&
      !initialScrollInterruptedRef.current &&
      initialScrollConversationRef.current === conversationId;
    const scrollAfterLayout = () => {
      if (!canInitialScroll()) return;
      scrollToLatest();
    };
    const finishInitialScroll = () => {
      if (!canInitialScroll()) return;
      firstFrame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          if (!canInitialScroll()) return;
          scrollToLatest();
          initialScrollConversationRef.current = null;
          setInitialScrollReadyForConversation(conversationId);
        });
      });
    };
    const completeInitialLayout = () => {
      if (!canInitialScroll()) return;
      scrollAfterLayout();
      finishInitialScroll();
    };
    const immediateScroll = () => {
      if (!canInitialScroll()) return;
      scrollToLatest();
    };
    immediateScroll();
    const images = Array.from(timelineRef.current?.querySelectorAll("img") ?? []);
    const mediaReady = Promise.all(images.map(waitForImage));
    const fontsReady = document.fonts?.ready ?? Promise.resolve();
    timeout = window.setTimeout(completeInitialLayout, 1200);
    void Promise.all([mediaReady, fontsReady]).then(() => {
      window.clearTimeout(timeout);
      completeInitialLayout();
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [
    conversationId,
    conversationLoading,
    messagesLoading,
    orderedMessages.length,
    scrollToLatest,
  ]);
  React.useEffect(() => {
    const content = timelineRef.current;
    if (!content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (initialScrollConversationRef.current !== conversationId && !shouldFollowLatestRef.current)
        return;
      // ResizeObserver runs before paint; keep the latest message anchored in that same frame
      // when media, fonts, or message content changes the timeline height.
      scrollToLatest();
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
    };
  }, [conversationId, scrollToLatest]);
  React.useEffect(() => {
    let frame = 0;
    const onRefreshed = (event: Event) => {
      if (
        (event as CustomEvent<{ conversationId: string }>).detail?.conversationId !== conversationId
      )
        return;
      if (!shouldFollowLatestRef.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scrollToLatest);
    };
    window.addEventListener(CONVERSATION_REFRESHED_EVENT, onRefreshed);
    return () => {
      window.removeEventListener(CONVERSATION_REFRESHED_EVENT, onRefreshed);
      cancelAnimationFrame(frame);
    };
  }, [conversationId, scrollToLatest]);
  React.useEffect(() => {
    if (conversationLoading || messagesLoading || orderedMessages.length === 0) return;
    const timeout = window.setTimeout(() => {
      if (!initialScrollInterruptedRef.current) scrollToLatest();
    }, 1500);
    return () => window.clearTimeout(timeout);
  }, [
    conversationId,
    conversationLoading,
    messagesLoading,
    orderedMessages.length,
    scrollToLatest,
  ]);
  const messageRefs = React.useRef(new Map<string, HTMLDivElement>());
  const [highlightedMessageId, setHighlightedMessageId] = React.useState<string | null>(null);
  const [messageSearchOpen, setMessageSearchOpen] = React.useState(false);
  const [messageSearch, setMessageSearch] = React.useState("");
  const [messageSearchIndex, setMessageSearchIndex] = React.useState(0);
  const messageSearchMatches = React.useMemo(() => {
    const needle = messageSearch.trim().toLocaleLowerCase("pt-BR");
    if (!needle) return [];
    return orderedMessages
      .filter((message) => searchTextMatches(message.content?.toLocaleLowerCase("pt-BR"), needle))
      .map((message) => message.id);
  }, [messageSearch, orderedMessages]);
  const latestMessageId = orderedMessages.at(-1)?.id;
  React.useEffect(() => {
    if (initialScrollConversationRef.current === conversationId || !shouldFollowLatestRef.current)
      return;
    const frame = requestAnimationFrame(scrollToLatest);
    return () => cancelAnimationFrame(frame);
  }, [conversationId, latestMessageId, orderedMessages.length, scrollToLatest]);

  const scrollToMessage = React.useCallback((messageId: string | null | undefined) => {
    if (!messageId) return;
    const node = messageRefs.current.get(messageId);
    if (!node) return;
    node.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMessageId(messageId);
    window.setTimeout(
      () => setHighlightedMessageId((current) => (current === messageId ? null : current)),
      1800,
    );
  }, []);

  React.useEffect(() => {
    setMessageSearchIndex(0);
    if (messageSearchMatches[0]) scrollToMessage(messageSearchMatches[0]);
  }, [messageSearchMatches, scrollToMessage]);

  const navigateMessageSearch = (direction: -1 | 1) => {
    if (!messageSearchMatches.length) return;
    const next =
      (messageSearchIndex + direction + messageSearchMatches.length) % messageSearchMatches.length;
    setMessageSearchIndex(next);
    scrollToMessage(messageSearchMatches[next]);
  };

  const transferModal = useDisclosure();
  const startDepartmentModal = useDisclosure();
  const [startDepartmentId, setStartDepartmentId] = React.useState("");
  const [startPending, setStartPending] = React.useState(false);
  const [startError, setStartError] = React.useState<string | null>(null);
  const startRequestActive = React.useRef(false);
  const currentConversationId = React.useRef(conversationId);
  currentConversationId.current = conversationId;
  const setStartDepartmentOpen = startDepartmentModal.set;
  React.useEffect(() => {
    setStartError(null);
    setStartDepartmentId("");
    setStartDepartmentOpen(false);
  }, [conversationId, setStartDepartmentOpen]);
  const [panelOpen, setPanelOpen] = React.useState(false);
  const [replyTo, setReplyTo] = React.useState<Message | null>(null);
  const queuePrefs = useQueuePrefs();
  const filaLabel = queuePrefs.find((p) => p.id === "fila")?.label ?? "Fila";
  const standbyLabel = queuePrefs.find((p) => p.id === "standby")?.label ?? "Stand By";

  const [closing, setClosing] = React.useState(false);
  const [gerando, setGerando] = React.useState(false);
  const [aiTicketDraft, setAiTicketDraft] = React.useState<ApiAiTicketDraft | null>(null);
  const [ticketEditorOpen, setTicketEditorOpen] = React.useState(false);
  const [ticketEditorAiExecutionId, setTicketEditorAiExecutionId] = React.useState<
    string | undefined
  >();
  const ticketReadinessModal = useDisclosure();
  const [editContactRequestKey, setEditContactRequestKey] = React.useState(0);
  const canReadTicketContact = perms.visualiza_contatos;
  const pendingPanel = protocolNavigation.current;
  const retainedContactId =
    !conversationError &&
    pendingPanel?.targetId === conversationId &&
    pendingPanel.scope === conversationScope &&
    pendingPanel.user === user
      ? pendingPanel.contactId
      : null;
  const activeContactId = conv?.contact_id ?? retainedContactId;
  const ticketContact = useQuery({
    queryKey: ["trixus", "contacts", activeContactId, conversationScope],
    queryFn: () => crmApi.getContact(activeContactId!),
    enabled: canReadTicketContact && Boolean(activeContactId),
  });
  const ticketCustomerId = ticketContact.data?.customer_id ?? "";
  const ticketCustomerBranches = useQuery({
    queryKey: ["trixus", "customer-branches", "ticket-readiness", ticketCustomerId],
    queryFn: () => crmApi.listCustomerBranches(ticketCustomerId),
    enabled: Boolean(ticketCustomerId),
  });
  const ticketCustomerDepartments = useQuery({
    queryKey: ["trixus", "customer-departments", "ticket-readiness", ticketCustomerId],
    queryFn: () => crmApi.listCustomerDepartments(ticketCustomerId),
    enabled: Boolean(ticketCustomerId),
  });
  const ticketRequirements = React.useMemo(
    () =>
      ticketContactRequirements(
        ticketContact.data,
        ticketCustomerBranches.data,
        ticketCustomerDepartments.data,
      ),
    [ticketContact.data, ticketCustomerBranches.data, ticketCustomerDepartments.data],
  );
  const ticketReadinessLoading =
    ticketContact.isLoading ||
    (Boolean(ticketCustomerId) &&
      (ticketCustomerBranches.isLoading || ticketCustomerDepartments.isLoading));
  const ticketReadinessError =
    ticketContact.isError || ticketCustomerBranches.isError || ticketCustomerDepartments.isError;
  const ticketContactReady =
    canReadTicketContact &&
    !ticketReadinessLoading &&
    !ticketReadinessError &&
    ticketRequirements.every((requirement) => requirement.complete);

  React.useEffect(() => {
    if (
      !conversationLoading &&
      !conv &&
      conversationError instanceof TrixusApiError &&
      conversationError.status === 404
    ) {
      void navigate({ to: "/chat", replace: true });
    }
  }, [conv, conversationError, conversationLoading, navigate]);

  // Retain only an already authorized sidebar identity for its own protocol link.
  // Never retain the previous conversation object, messages, media or action handlers.
  const panelContactId = conv?.contact?.id ?? retainedContactId;
  const contactPanel = panelContactId && panelOpen && (
    <React.Fragment key={`contact-panel:${conversationScope}:${panelContactId}`}>
      <button
        type="button"
        className="absolute inset-0 z-10 cursor-default bg-transparent 2xl:hidden"
        aria-label="Fechar informações do contato"
        onClick={() => setPanelOpen(false)}
        onWheel={(event) => {
          event.preventDefault();
          scrollRef.current?.scrollBy({ top: event.deltaY, behavior: "auto" });
        }}
      />
      <div className="absolute inset-y-0 right-0 z-20 flex max-w-full 2xl:relative 2xl:inset-auto 2xl:shrink-0">
        <ContactPanel
          key={`${conversationScope}:${panelContactId}`}
          contactId={panelContactId}
          conversationId={conversationId}
          editRequestKey={editContactRequestKey}
          onContactUpdated={() => {
            setPanelOpen(false);
          }}
          canBlock={
            conv
              ? !conv.is_group &&
                conv.connection?.providerType === "evolution" &&
                conv.connection.status === "connected"
              : undefined
          }
          onProtocolNavigate={(targetId) => {
            protocolNavigation.current = {
              contactId: panelContactId,
              targetId,
              scope: conversationScope,
              user,
            };
          }}
          onClose={() => setPanelOpen(false)}
        />
      </div>
    </React.Fragment>
  );

  const { printConversation, exportConversation } = useConversationDocuments(
    conv,
    orderedMessages,
    canPrintExportConversations,
  );

  const intentRevision = React.useSyncExternalStore(
    subscribeConversationAction,
    conversationActionRevision,
    () => 0,
  );
  const intentHandler = React.useRef<((action: ConversationActionIntent) => void) | null>(null);
  React.useEffect(() => {
    if (!conv) return;
    const action = takeConversationAction(conversationScope, conv.id, {
      startReady: !!conv.protocolo || !departmentsLoading,
    });
    if (action) intentHandler.current?.(action);
  }, [conv, conversationScope, departmentsLoading, intentRevision]);

  if (!conv) {
    return (
      <InboxLayout>
        <ConversationWorkspace key="conversation-workspace" sidebar={contactPanel}>
          <div className="flex min-w-0 flex-1 flex-col">
            {panelContactId && (
              <p role="status" className="p-5 text-sm text-muted-foreground">
                Carregando conversa…
              </p>
            )}
          </div>
        </ConversationWorkspace>
      </InboxLayout>
    );
  }

  const isStarted = conv.is_group ? !!conv.protocolo : !!conv.protocolo && !!conv.agent_id;
  const isStandby = conv.status === "aguardando";
  const isMine = !!user && conv.agent_id === user.id;
  const canSendMessages = user?.permissions?.includes("messages.send") ?? false;
  const canAssignConversations = user?.permissions?.includes("conversations.assign") ?? false;
  const canCreateTicket =
    modules.tickets && (user?.permissions?.includes("tickets.create") ?? false);
  const contactActive = conv.contact?.active !== false;
  const canSend =
    contactActive &&
    canSendMessages &&
    ((conv.is_group && !!conv.protocolo && conv.status !== "fechada" && !isStandby) ||
      (isStarted && conv.status !== "fechada" && !isStandby));
  const showStart =
    contactActive &&
    conv.status !== "fechada" &&
    (conv.is_group ? !conv.protocolo || isStandby : !conv.agent_id || isStandby);
  const wasStarted = !!conv.protocolo;
  const startLabel = isStandby || (!conv.agent_id && wasStarted) ? "Retomar" : "Iniciar";

  const initialDepartmentsPending = !conv.protocolo && departmentsLoading;
  const startActionPending = startPending || initialDepartmentsPending;

  const handleAssume = async (departmentId?: string) => {
    if (startRequestActive.current) {
      setStartError("O atendimento já está sendo iniciado. Tente novamente em instantes.");
      return;
    }
    if (!user || !canSendMessages) {
      const message = "Você não possui permissão para iniciar conversas.";
      setStartError(message);
      return;
    }
    if (!conv.protocolo && departmentsLoading) {
      const message = "Aguarde o carregamento dos departamentos para iniciar o atendimento.";
      setStartError(message);
      return;
    }
    if (!conv.protocolo && departmentsQuery.error) {
      const message = "Não foi possível carregar os departamentos. Tente novamente.";
      setStartError(message);
      return;
    }
    startRequestActive.current = true;
    setStartPending(true);
    setStartError(null);
    try {
      if (!conv.protocolo && !departmentId) {
        const permitted = departmentsForConnection(apiDepartments, conv.connection_id);
        if (!permitted.length)
          throw new Error("Nenhum departamento ativo e autorizado para esta instância.");
        const favorite = favoriteDepartmentForConnection(permitted, conv.connection_id);
        if (favorite) {
          departmentId = favorite.id;
        } else {
          setStartDepartmentId("");
          startDepartmentModal.show();
          return;
        }
      }
      const hadProtocolo = !!conv.protocolo;
      await conversationApi.assign(conv.id, { self: true, departmentId });
      if (currentConversationId.current !== conv.id) return;
      startDepartmentModal.hide();
      setInboxTab("ativas");
      void invalidateConversationQueries(qc, conv.id);
      toast.success(
        hadProtocolo || isStandby ? "Conversa retomada" : "Conversa iniciada — protocolo gerado",
      );
    } catch (error) {
      if (currentConversationId.current === conv.id) {
        setStartError(
          error instanceof Error ? error.message : "Não foi possível iniciar o atendimento.",
        );
      }
    } finally {
      startRequestActive.current = false;
      setStartPending(false);
    }
  };

  const handleNativeListSelection = async (text: string, sourceMessage: Message) => {
    if (!isStarted) {
      throw new Error("Inicie a conversa para ver as opções.");
    }
    if (!canSendMessages || !contactActive || conv.status === "fechada") {
      throw new Error("Esta conversa não permite enviar a opção agora.");
    }
    await messageApi.sendText(conv.id, text, crypto.randomUUID(), sourceMessage.id);
    void messageApi.markRead(conv.id).catch(() => undefined);
    await invalidateConversationQueries(qc, conv.id);
    return true;
  };

  const handleGenerateTicketWithAi = async () => {
    if (!user || !conv.protocolo) return;
    setGerando(true);
    try {
      const draft = await aiApi.createTicketDraft(conv.id);
      setAiTicketDraft(draft);
    } catch (e) {
      systemToast.error(
        (e as Error).message || "Não foi possível analisar a conversa para gerar o chamado.",
      );
      setTicketEditorAiExecutionId(undefined);
      setTicketEditorOpen(true);
    } finally {
      setGerando(false);
    }
  };

  const handleGerarChamado = () => {
    if (!user || !conv.protocolo) return;
    setTicketEditorAiExecutionId(undefined);
    setTicketEditorOpen(true);
  };

  intentHandler.current = (action) => {
    if (action === "start" && canSendMessages) void handleAssume();
    else if (action === "transfer" && canAssignConversations) transferModal.show();
    else if (action === "close" && canSendMessages) setClosing(true);
  };

  return (
    <InboxLayout>
      <ConversationWorkspace key="conversation-workspace" sidebar={contactPanel}>
        <div className="conversation-width relative flex min-w-0 flex-1 flex-col">
          <header className="grid grid-cols-[32px_38px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0 border-b border-border bg-surface-1 px-3 py-3 md:flex md:flex-wrap md:gap-x-3 md:gap-y-2 md:px-5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="row-span-2 md:hidden"
              aria-label="Voltar para a lista de conversas"
              onClick={() => navigate({ to: "/chat" })}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="contents md:flex md:min-w-0 md:flex-1 md:items-center md:gap-3">
              <div className="row-span-2">
                <MessageAvatar
                  name={conv.contact?.nome ?? "?"}
                  size={38}
                  src={conv.contact?.avatar_url}
                />
              </div>
              <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                aria-expanded={panelOpen}
                aria-label="Abrir informações do contato"
                className="contents text-left md:flex md:min-h-[42px] md:min-w-0 md:flex-1 md:items-center md:gap-3 md:rounded-lg md:px-1 md:py-0.5 md:transition md:hover:bg-surface-2/60 md:focus:outline-none md:focus:ring-2 md:focus:ring-primary/40"
              >
                <div className="contents md:block md:min-w-0">
                  <div className="col-start-3 col-end-5 row-start-1 flex min-w-0 self-end items-center gap-2 md:self-auto">
                    <p className="truncate text-sm font-semibold leading-none md:leading-5">
                      {conv.contact?.nome ?? "Contato"}
                      {conv.is_group && (
                        <span className="ml-1 text-[10px] text-muted-foreground">· grupo</span>
                      )}
                    </p>
                  </div>
                  <div className="col-start-3 row-start-2 flex min-w-0 self-start flex-col items-start gap-0 whitespace-nowrap text-[11px] text-muted-foreground md:self-auto md:flex-row md:items-center md:gap-1">
                    {perms.visualiza_numero && conv.contact?.telefone && (
                      <span className="shrink-0">
                        {maskBrazilPhone(formatPhoneVariable(conv.contact.telefone))}
                      </span>
                    )}
                    {perms.visualiza_numero && conv.contact?.telefone && conv.protocolo && (
                      <span aria-hidden="true" className="hidden md:inline">
                        -
                      </span>
                    )}
                    {conv.protocolo && (
                      <span className="truncate">
                        <span className="hidden md:inline">Protocolo: </span>
                        <span className="font-mono">#{conv.protocolo}</span>
                      </span>
                    )}
                  </div>
                </div>
              </button>
            </div>
            <div className="col-start-4 row-start-2 flex shrink-0 items-center gap-1 md:flex-wrap md:gap-1.5">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Buscar mensagens na conversa"
                title="Buscar mensagens"
                onClick={() => setMessageSearchOpen((current) => !current)}
              >
                <Search className="h-4 w-4" />
              </Button>
              <span className="hidden md:inline-flex">
                <Button
                  variant="ghost"
                  size="icon"
                  title={conv.isPinned ? "Desfixar conversa" : "Fixar conversa"}
                  aria-label={conv.isPinned ? "Desfixar conversa" : "Fixar conversa"}
                  onClick={async () => {
                    try {
                      await conversationApi.pin(conv.id, !conv.isPinned);
                      await qc.invalidateQueries({ queryKey: ["trixus", "conversations"] });
                    } catch (error) {
                      systemToast.error(
                        error instanceof Error
                          ? error.message
                          : "Não foi possível alterar a fixação.",
                      );
                    }
                  }}
                >
                  {conv.isPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                </Button>
              </span>
              {canSend && (
                <ConversationCallButton
                  enabled
                  onClick={() => systemToast.info(CALL_UNAVAILABLE_MESSAGE)}
                />
              )}
              {conv.status !== "fechada" && (
                <>
                  {showStart && canSendMessages && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="group hover:!border-emerald-500 hover:!bg-emerald-50 hover:!text-emerald-700 focus-visible:!border-emerald-500 focus-visible:!bg-emerald-50 focus-visible:!text-emerald-700 dark:hover:!bg-emerald-950 dark:hover:!text-emerald-300 dark:focus-visible:!bg-emerald-950 dark:focus-visible:!text-emerald-300"
                      onClick={() => void handleAssume()}
                      disabled={startActionPending}
                      aria-busy={startActionPending}
                      aria-label={`${startLabel} Atendimento`}
                      title={`${startLabel} Atendimento`}
                    >
                      <Play className="h-3.5 w-3.5 transition-colors group-hover:text-green-500" />{" "}
                      <span className="conversation-action-label hidden md:inline">
                        {startLabel}
                      </span>
                    </Button>
                  )}
                  {canAssignConversations && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="group hover:!border-amber-500 hover:!bg-amber-50 hover:!text-amber-700 focus-visible:!border-amber-500 focus-visible:!bg-amber-50 focus-visible:!text-amber-700 dark:hover:!bg-amber-950 dark:hover:!text-amber-300 dark:focus-visible:!bg-amber-950 dark:focus-visible:!text-amber-300"
                      onClick={transferModal.show}
                      aria-label="Transferir Atendimento"
                      title="Transferir Atendimento"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 transition-colors group-hover:text-amber-500" />{" "}
                      <span className="conversation-action-label hidden lg:inline">Transferir</span>
                    </Button>
                  )}

                  {canSendMessages && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="action-hover-destructive group"
                      onClick={() => setClosing(true)}
                      aria-label="Encerrar Atendimento"
                      title="Encerrar Atendimento"
                    >
                      <CircleCheckBig className="h-3.5 w-3.5 transition-colors" />{" "}
                      <span className="conversation-action-label hidden lg:inline">Encerrar</span>
                    </Button>
                  )}
                </>
              )}
            </div>
          </header>
          {routing?.preferredMembershipId && (
            <div className="flex items-start gap-2 border-b border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
              <Info aria-hidden="true" className="h-4 w-4 shrink-0" />
              <div>
                <p>Atendente preferencial: {routing.preferredName ?? "Atendente indisponível"}.</p>
                {routing.reason === "substitution" && (
                  <p>
                    Suplente: {routing.substituteName ?? "Atendente indisponível"}. Após o período
                    de férias, ambos podem continuar este atendimento até o encerramento.
                  </p>
                )}
                {routing.reason === "substitution" && routing.preservePreferredSignature && (
                  <p>
                    As mensagens do suplente preservam a assinatura pública do atendente
                    preferencial; a autoria real permanece registrada.
                  </p>
                )}
                {routing.reason === "admin-override" && (
                  <p>Intervenção administrativa registrada para este atendimento.</p>
                )}
              </div>
            </div>
          )}
          {startActionPending && (
            <p
              role="status"
              className="border-b border-border px-4 py-2 text-xs text-muted-foreground"
            >
              {startPending ? "Preparando atendimento…" : "Carregando departamentos…"}
            </p>
          )}
          {startError && !startDepartmentModal.open && (
            <div
              role="alert"
              className="flex items-center gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive"
            >
              <span>{startError}</span>
              {departmentsQuery.error && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={departmentsQuery.isFetching}
                  onClick={async () => {
                    const refreshed = await departmentsQuery.refetch();
                    if (!refreshed.error && currentConversationId.current === conv.id)
                      setStartError(null);
                  }}
                >
                  Recarregar departamentos
                </Button>
              )}
            </div>
          )}

          {messageSearchOpen && (
            <div className="flex items-center gap-2 border-b border-border bg-surface-1 px-3 py-2">
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={messageSearch}
                  onChange={(event) => setMessageSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || !messageSearchMatches.length) return;
                    event.preventDefault();
                    navigateMessageSearch(event.shiftKey ? -1 : 1);
                  }}
                  className="pl-9 pr-10"
                  placeholder="Buscar nesta conversa"
                  aria-label="Buscar nesta conversa"
                  autoFocus
                />
                {messageSearch && (
                  <button
                    type="button"
                    onClick={() => setMessageSearch("")}
                    className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground transition hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                    aria-label="Limpar busca na conversa"
                    title="Limpar busca"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {messageSearchMatches.length
                  ? `${messageSearchIndex + 1}/${messageSearchMatches.length}`
                  : "0/0"}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Ocorrência anterior"
                disabled={!messageSearchMatches.length}
                onClick={() => navigateMessageSearch(-1)}
              >
                <ChevronUp className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Próxima ocorrência"
                disabled={!messageSearchMatches.length}
                onClick={() => navigateMessageSearch(1)}
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
              <CloseButton
                aria-label="Fechar busca de mensagens"
                onClick={() => {
                  setMessageSearchOpen(false);
                  setMessageSearch("");
                }}
              />
            </div>
          )}

          {!contactActive && (
            <div
              role="alert"
              className="border-b border-warning/30 bg-warning/10 px-5 py-2 text-xs font-medium text-warning-foreground"
            >
              Contato inativo — as mensagens recebidas continuam registradas, mas novos envios estão
              bloqueados.
            </div>
          )}

          <div data-chat-drop-zone className="relative flex min-h-0 flex-1 flex-col">
            <div className="relative flex min-h-0 flex-1 flex-col" data-call-dialogue-area>
              <NativeCallConversationHost
                conversationId={conv.id}
                contactAvatarUrl={conv.contact?.avatar_url}
              />
              <div
                ref={scrollRef}
                className="inbox-message-background min-w-0 flex-1 overflow-y-auto px-1 py-4 md:px-2 md:py-6"
                style={{
                  ...chatBackgroundStyle(user?.chatBackgroundColor, user?.chatBackgroundMode),
                  overflowAnchor: "none",
                }}
              >
                <div
                  ref={timelineRef}
                  className="w-full space-y-4"
                  style={{
                    visibility:
                      initialScrollReadyForConversation === conversationId ? "visible" : "hidden",
                  }}
                  aria-hidden={initialScrollReadyForConversation !== conversationId}
                >
                  {(() => {
                    const hasLifecycleLog = orderedMessages.some(
                      (message) =>
                        message.type === "system" &&
                        /nova conversa|atendimento iniciado|conversa iniciada|nov[ao] lead/i.test(
                          message.content,
                        ),
                    );
                    if (hasLifecycleLog) return null;
                    const firstConversationMessage = orderedMessages.find(
                      (message) => message.type !== "system",
                    );
                    const startedByContact = firstConversationMessage?.sender === "contact";
                    if (!startedByContact) {
                      return (
                        <StartedServiceLog
                          type="ATIVO"
                          protocol={conv.protocolo}
                          attendantName={conv.agent?.nome ?? "Não informado"}
                          timestamp={new Date(conv.created_at).getTime()}
                        />
                      );
                    }
                    const isLead = conv.originated_as_lead ?? conv.is_lead;
                    const line = isLead ? "bg-info/40" : "bg-success/40";
                    const pill = isLead
                      ? "border-info/40 bg-blue-100 text-info dark:bg-blue-950"
                      : "border-success/40 bg-emerald-50 text-success dark:bg-emerald-950";
                    const openingLabel = isLead ? "NOVO LEAD" : "NOVA CONVERSA";
                    const label = `${openingLabel} — ${fmtLogStamp(new Date(conv.created_at).getTime())}`;
                    return (
                      <div className="flex items-center gap-3">
                        <span className={`h-0.5 flex-1 ${line}`} />
                        <span
                          className={`rounded-full border px-3 py-1 text-[10px] uppercase tracking-widest ${pill}`}
                        >
                          {label}
                        </span>
                        <span className={`h-0.5 flex-1 ${line}`} />
                      </div>
                    );
                  })()}
                  {orderedMessages.map((m, index) => {
                    const dayLabel = conversationDayLabel(m.created_at);
                    const previousDayLabel = index
                      ? conversationDayLabel(orderedMessages[index - 1].created_at)
                      : null;
                    const interactiveOptions =
                      m.interactive_data?.kind === "quick-reply"
                        ? m.interactive_data.options
                            .filter((option) => !option.url)
                            .map((option) => option.text)
                        : m.interactive_data?.kind === "list"
                          ? m.interactive_data.sections.flatMap((section) =>
                              section.options.map((option) => option.title),
                            )
                          : [];
                    const existingInteractiveAnswer = interactiveOptions.length
                      ? orderedMessages.find(
                          (reply) =>
                            reply.direction === "outbound" && reply.quoted?.message_id === m.id,
                        )
                      : undefined;
                    const quickReplyAnsweredOption = existingInteractiveAnswer
                      ? selectedInteractiveOption(
                          existingInteractiveAnswer.content,
                          interactiveOptions,
                        )
                      : undefined;
                    return (
                      <React.Fragment key={m.id}>
                        {hasMessagesFromMultipleDays && dayLabel !== previousDayLabel && (
                          <div
                            role="separator"
                            aria-label={dayLabel}
                            className="flex items-center gap-3 py-1 text-[11px] font-medium text-muted-foreground"
                          >
                            <span className="h-px flex-1 bg-border/80" />
                            <span className="rounded-full border border-border/80 bg-card/90 px-3 py-1 shadow-sm">
                              {dayLabel}
                            </span>
                            <span className="h-px flex-1 bg-border/80" />
                          </div>
                        )}
                        <MessageBubble
                          m={m}
                          mediaAccessAllowed
                          conversationStarted={isStarted}
                          agents={messageAgents}
                          showAgentName={showAgentName}
                          onReply={(message) => setReplyTo(message)}
                          onQuotedClick={scrollToMessage}
                          highlighted={highlightedMessageId === m.id}
                          contactName={conv.contact?.nome ?? "Contato"}
                          isGroup={conv.is_group}
                          conversationOriginatedAsLead={conv.originated_as_lead ?? conv.is_lead}
                          customFieldLabels={(conv.contact?.customFieldValues ?? []).map(
                            (field) => field.label,
                          )}
                          contactAvatarUrl={conv.contact?.avatar_url ?? null}
                          connectionAvatarUrl={conv.connection?.logo_url ?? null}
                          connectionName={conv.connection?.name ?? "WhatsApp"}
                          galleryImages={galleryImages}
                          canEditMessage={perms.editar_mensagem}
                          canDeleteMessage={perms.excluir_mensagem}
                          canSendMessage={canSendMessages}
                          onSelectQuickReply={
                            canSendMessages && contactActive && conv.status !== "fechada"
                              ? async (text, sourceMessage) => {
                                  await messageApi.sendText(
                                    conv.id,
                                    text,
                                    crypto.randomUUID(),
                                    sourceMessage.id,
                                  );
                                  void messageApi.markRead(conv.id).catch(() => undefined);
                                  await invalidateConversationQueries(qc, conv.id);
                                }
                              : undefined
                          }
                          onSelectNativeList={
                            canSendMessages && contactActive && conv.status !== "fechada"
                              ? handleNativeListSelection
                              : undefined
                          }
                          quickReplyAnswered={orderedMessages.some(
                            (reply) =>
                              reply.direction === "outbound" && reply.quoted?.message_id === m.id,
                          )}
                          quickReplyAnsweredOption={quickReplyAnsweredOption}
                          setMessageRef={(node) => {
                            if (node) messageRefs.current.set(m.id, node);
                            else messageRefs.current.delete(m.id);
                          }}
                        />
                      </React.Fragment>
                    );
                  })}
                  {orderedMessages.length === 0 && (
                    <p className="text-center text-xs text-muted-foreground">
                      Nenhuma mensagem ainda.
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="relative">
              <ScrollToLatestButton key={`scroll:${conversationId}`} scrollRef={scrollRef} />
              <ConversationAiPanel
                key={`ai:${conv.id}`}
                conversationId={conv.id}
                onTicket={(draft) => setAiTicketDraft(draft)}
              />
              <Composer
                key={`composer:${conversationId}`}
                conversationId={conv.id}
                metaConnectionId={
                  conv.connection?.providerType === "meta_cloud" ? conv.connection.id : undefined
                }
                authorId={user?.id ?? null}
                priorityInstances={[
                  conv.connection?.id,
                  conv.connection?.externalReference,
                  conv.connection?.name,
                ].filter((value): value is string => Boolean(value))}
                variableContext={{
                  contactName: conv.contact?.nome,
                  phone: conv.contact?.telefone,
                  email: conv.contact?.email,
                  instance: conv.connection?.name,
                  timezone: conv.connection?.timezone,
                  customer: conv.contact?.customer?.nome,
                  profile: conv.contact?.contactProfile?.nome,
                  department: conv.contact?.contactDepartment?.nome ?? conv.contact?.departamento,
                  customFields: Object.fromEntries(
                    (conv.contact?.customFieldValues ?? []).map((field) => [
                      field.variableKey,
                      field.value,
                    ]),
                  ),
                  customFieldValues: conv.contact?.customFieldValues ?? [],
                  customerCustomFieldValues: conv.contact?.customer?.customFieldValues ?? [],
                }}
                disabled={!canSend}
                disabledReason={
                  !contactActive
                    ? "inactive"
                    : conv.status === "fechada"
                      ? "closed"
                      : isStandby
                        ? "standby"
                        : !conv.agent_id
                          ? "lead"
                          : !isMine
                            ? "not-mine"
                            : null
                }
                onPrint={canPrintExportConversations ? printConversation : undefined}
                onExport={canPrintExportConversations ? exportConversation : undefined}
                onStart={showStart ? handleAssume : undefined}
                allowQuickReplies={canSendMessages && perms.acessa_mensagens_rapidas}
                allowAudio={canSendMessages}
                onTicket={canCreateTicket ? handleGerarChamado : undefined}
                ticketDisabled={gerando || !conv.protocolo || !canCreateTicket}
                mentionOptions={conv.is_group ? mentionOptions : []}
                replyTo={replyTo}
                onCancelReply={() => setReplyTo(null)}
                onCloseConversation={() => void navigate({ to: "/chat" })}
                onSent={() => {
                  setReplyTo(null);
                  void invalidateConversationQueries(qc, conv.id);
                }}
              />
            </div>
          </div>
          <div className="hidden border-t border-border bg-surface-1 px-3 pb-3 md:block xl:hidden">
            {canCreateTicket && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleGerarChamado}
                disabled={gerando || !conv.protocolo || !canCreateTicket}
                className="w-full"
              >
                <Ticket className="h-3.5 w-3.5" /> {gerando ? "Gerando…" : "Gerar Chamado"}
              </Button>
            )}
            {modules.tickets && !isMobile && (
              <div className="hidden md:block">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    navigate({
                      to: "/chamados",
                      search: {
                        conversationId: undefined,
                        ticketId: undefined,
                        aiExecutionId: undefined,
                      },
                    })
                  }
                  className="w-full"
                >
                  Ver chamados
                </Button>
              </div>
            )}
          </div>
        </div>
      </ConversationWorkspace>

      <TransferModal
        open={transferModal.open}
        onClose={transferModal.hide}
        agents={agents.filter(
          (agent) => agent.userId !== conv.agent_id && transferableMembershipIds.has(agent.id),
        )}
        departments={departments.filter(
          (department) =>
            department.id !== conv.department_id && transferableDepartmentIds.has(department.id),
        )}
        currentStatus={currentTransferQueue(conv, inboxTab)}
        administrativeIntervention={
          user?.role === "admin" && Boolean(routing?.preferredMembershipId)
        }
        onSubmitAgent={async (id, interventionReason) => {
          await conversationApi.assign(conv.id, { membershipId: id, interventionReason });
          setInboxTab("ativas");
          void invalidateConversationQueries(qc, conv.id);
          toast.success(
            <span>
              Conversa de <strong>"{conv.contact?.nome || "Contato"}"</strong> transferida.
            </span>,
          );
          transferModal.hide();
        }}
        onSubmitDepartment={async (id) => {
          await conversationApi.transferDepartment(conv.id, id);
          void invalidateConversationQueries(qc, conv.id);
          toast.success("Conversa movida");
          transferModal.hide();
        }}
        onSubmitStatus={async (status) => {
          const label = status === "fila" ? filaLabel : standbyLabel;
          await conversationApi.updateStatus(conv.id, status === "fila" ? "aberta" : "aguardando");
          setInboxTab(status);
          void invalidateConversationQueries(qc, conv.id);
          toast.success(`Conversa movida para ${label}`);
          transferModal.hide();
        }}
      />
      <Modal
        open={startDepartmentModal.open}
        onClose={startDepartmentModal.hide}
        title="Escolher Departamento"
        description={`Departamentos: ${conv.connection?.name ?? "selecionada"}.`}
        size="sm"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={startPending}
              onClick={startDepartmentModal.hide}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!startDepartmentId || startActionPending}
              aria-busy={startPending}
              onClick={() => void handleAssume(startDepartmentId)}
            >
              Iniciar Atendimento
            </Button>
          </div>
        }
      >
        <div className="space-y-2">
          {startError && (
            <p role="alert" className="text-sm text-destructive">
              {startError}
            </p>
          )}
          {apiDepartments
            .filter(
              (department) =>
                !!conv.connection_id &&
                department.allowedConnectionIds.includes(conv.connection_id),
            )
            .map((department) => (
              <button
                key={department.id}
                type="button"
                onClick={() => setStartDepartmentId(department.id)}
                disabled={startPending}
                className={`flex min-h-14 w-full items-center gap-3 rounded-lg border px-4 text-left ${startDepartmentId === department.id ? "border-primary bg-primary/5" : "border-border"}`}
              >
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: department.color }}
                >
                  <DepartmentIcon icon={department.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{department.name}</span>
                  {department.description && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {department.description}
                    </span>
                  )}
                </span>
                <span
                  className={`h-4 w-4 rounded-full border-4 ${startDepartmentId === department.id ? "border-primary" : "border-muted-foreground/40"}`}
                />
              </button>
            ))}
        </div>
      </Modal>
      <ConfirmDialog
        open={closing}
        title="Encerrar Conversa?"
        description="A conversa será marcada como encerrada. Se o cliente enviar uma nova mensagem, ela reabre automaticamente."
        confirmLabel="Encerrar"
        onClose={() => setClosing(false)}
        onConfirm={async () => {
          await conversationApi.updateStatus(conv.id, "fechada");
          void invalidateConversationQueries(qc, conv.id);
          setClosing(false);
          toast.success("Conversa encerrada");
          await navigate({ to: "/chat" });
        }}
      />
      <Modal
        open={ticketReadinessModal.open}
        onClose={ticketReadinessModal.hide}
        title="Verificação para abertura do chamado"
        description="Confira se o contato possui todos os dados obrigatórios antes de continuar."
        size="sm"
        footer={
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" size="sm" onClick={ticketReadinessModal.hide}>
              Cancelar
            </Button>
            {ticketReadinessError ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  void ticketContact.refetch();
                  if (ticketCustomerId) {
                    void ticketCustomerBranches.refetch();
                    void ticketCustomerDepartments.refetch();
                  }
                }}
              >
                Tentar novamente
              </Button>
            ) : !ticketContactReady ? (
              perms.pode_editar_contato && canReadTicketContact ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={ticketReadinessLoading || !conv.contact_id || !conv.contact}
                  onClick={() => {
                    ticketReadinessModal.hide();
                    setPanelOpen(true);
                    setEditContactRequestKey((current) => current + 1);
                  }}
                >
                  Configurar contato
                </Button>
              ) : null
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={gerando}
                onClick={() => {
                  ticketReadinessModal.hide();
                  void handleGenerateTicketWithAi();
                }}
              >
                {gerando ? "Gerando…" : "Gerar chamado com IA"}
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-3">
          {!ticketContactReady && (
            <div
              role="alert"
              className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning-foreground"
            >
              {!canReadTicketContact
                ? "Você não possui permissão para validar os dados do contato. Solicite o acesso de visualização de contatos antes de continuar."
                : !conv.contact_id || !conv.contact
                  ? "A conversa não possui um solicitante vinculado. Vincule o contato antes de abrir o chamado."
                  : ticketReadinessError
                    ? "Não foi possível validar o cadastro agora. Tente novamente antes de continuar."
                    : ticketReadinessLoading
                      ? "Verificando o cadastro do contato…"
                      : "Complete os dados pendentes do contato antes de avançar."}
            </div>
          )}
          <ul className="divide-y divide-border rounded-lg border border-border">
            {ticketRequirements.map((requirement) => (
              <li key={requirement.key} className="flex items-center gap-3 px-3 py-2.5">
                {requirement.complete ? (
                  <CircleCheckBig className="h-4 w-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{requirement.label}</p>
                  <p className="truncate text-xs text-muted-foreground">{requirement.value}</p>
                </div>
                <span
                  className={`text-xs font-medium ${
                    requirement.complete ? "text-success" : "text-warning-foreground"
                  }`}
                >
                  {requirement.complete ? "OK" : "Pendente"}
                </span>
              </li>
            ))}
          </ul>
          {!ticketContactReady &&
            !ticketReadinessLoading &&
            !ticketReadinessError &&
            canReadTicketContact &&
            !perms.pode_editar_contato && (
              <p className="text-xs text-muted-foreground">
                Solicite a um usuário com permissão para editar contatos que complete o cadastro.
              </p>
            )}
        </div>
      </Modal>
      <AiTicketPreviewModal
        draft={aiTicketDraft}
        onClose={() => setAiTicketDraft(null)}
        onConfirm={() => {
          const executionId = aiTicketDraft?.executionId;
          if (!executionId) return;
          setAiTicketDraft(null);
          setTicketEditorAiExecutionId(executionId);
          setTicketEditorOpen(true);
        }}
      />
      <TicketEditor
        open={ticketEditorOpen}
        initialConversationId={conv.id}
        initialAiExecutionId={ticketEditorAiExecutionId}
        onClose={() => {
          setTicketEditorOpen(false);
          setTicketEditorAiExecutionId(undefined);
        }}
        onSaved={() => {
          setTicketEditorOpen(false);
          setTicketEditorAiExecutionId(undefined);
          void qc.invalidateQueries({ queryKey: ["tickets"] });
        }}
      />
    </InboxLayout>
  );
}

function AiTicketPreviewModal({
  draft,
  onClose,
  onConfirm,
}: {
  draft: ApiAiTicketDraft | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!draft) return null;
  const suggestion = draft.suggested;
  const details = [
    ["Cliente", suggestion.customerName ?? "Não identificado"],
    ["Departamento", suggestion.departmentName ?? "Não identificado"],
    ["Solicitante", suggestion.requesterContactName ?? "Não identificado"],
    ["Filial de origem", suggestion.originBranchName ?? "Não identificada"],
    [
      "Prioridade",
      suggestion.priority === "ALTISSIMA"
        ? "Altíssima"
        : suggestion.priority === "NORMAL"
          ? "Média"
          : titleCase(suggestion.priority),
    ],
    ["Tipo", suggestion.category === "DEV" ? "Desenvolvimento (DEV)" : "Suporte"],
  ];
  return (
    <Modal
      open
      onClose={onClose}
      title="Prévia do chamado gerado pela IA"
      description={`Revise a análise do agente ${draft.agent.name} antes de continuar.`}
      size="lg"
      className="max-w-4xl"
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onConfirm}>
            Revisar e criar chamado
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{draft.title}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
              {draft.summary}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border p-4 sm:grid-cols-3">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="mt-1 break-words text-sm font-semibold">{value}</dd>
            </div>
          ))}
        </dl>

        <div>
          <h3 className="mb-2 text-sm font-semibold">Descrição sugerida</h3>
          <div className="max-h-56 overflow-y-auto rounded-xl border border-border bg-surface-1 p-4 text-sm">
            <TicketRichTextContent html={draft.descriptionHtml} />
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">
            Evidências e anexos ({draft.evidence.length})
          </h3>
          {draft.evidence.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {draft.evidence.map((evidence) => (
                <div
                  key={evidence.messageId}
                  className="flex min-w-0 items-center gap-3 rounded-lg border border-border p-3"
                >
                  {evidence.mimeType?.startsWith("image/") ? (
                    <ImageIcon className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0 text-primary" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {evidence.fileName ?? `Evidência ${evidence.ordinal}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {evidence.interpreted ? "Analisada pela IA" : "Será mantida como anexo"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
              Nenhuma mídia ou anexo foi encontrado nesta conversa.
            </p>
          )}
        </div>

        {draft.warnings.length > 0 && (
          <ConfirmationWarning framed tone="warning">
            <div className="text-sm font-semibold text-warning">Revise os pontos abaixo</div>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-muted-foreground">
              {draft.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </ConfirmationWarning>
        )}
      </div>
    </Modal>
  );
}

function titleCase(value: string) {
  return value.charAt(0) + value.slice(1).toLocaleLowerCase("pt-BR");
}

function StartedServiceLog({
  type,
  protocol,
  attendantName,
  timestamp,
}: {
  type: "ATIVO" | "PASSIVO";
  protocol: string | null;
  attendantName: string;
  timestamp: number;
}) {
  return (
    <div className="my-4 flex items-center gap-3 sm:my-2">
      <span className="h-0.5 flex-1 bg-success/40" />
      <div
        data-service-start-log
        className="flex min-w-0 flex-col items-center justify-center rounded-full border border-success/40 bg-emerald-50 px-4 py-2 text-center text-[10px] font-medium uppercase tracking-widest text-success dark:bg-emerald-950"
      >
        <p>ATENDIMENTO INICIADO — {fmtLogStamp(timestamp)}</p>
        <p>
          TIPO: {type} — PROTOCOLO: {protocol || "NÃO INFORMADO"}
        </p>
        <p>ATENDENTE: {attendantName}</p>
      </div>
      <span className="h-0.5 flex-1 bg-success/40" />
    </div>
  );
}

function ClosedServiceLog({
  attendantName,
  timestamp,
}: {
  attendantName: string;
  timestamp: number;
}) {
  return (
    <div className="my-4 flex items-center gap-3 sm:my-2">
      <span className="h-0.5 flex-1 bg-destructive/40" />
      <div
        data-service-closed-log
        className="flex min-w-0 flex-col items-center justify-center rounded-full border border-destructive/40 bg-red-50 px-4 py-2 text-center text-[10px] font-medium uppercase tracking-widest text-destructive dark:bg-red-950"
      >
        <p>ATENDIMENTO ENCERRADO — {fmtLogStamp(timestamp)}</p>
        <p>ATENDENTE: {attendantName}</p>
      </div>
      <span className="h-0.5 flex-1 bg-destructive/40" />
    </div>
  );
}

/* -------- Message bubble -------- */
export function MessageBubble({
  m,
  conversationStarted = false,
  agents,
  showAgentName = true,
  readOnly = false,
  mediaAccessAllowed = false,
  onReply,
  onQuotedClick,
  highlighted,
  contactName,
  contactAvatarUrl,
  connectionAvatarUrl,
  connectionName = "WhatsApp",
  isGroup = false,
  conversationOriginatedAsLead = false,
  customFieldLabels = [],
  galleryImages,
  canEditMessage = false,
  canDeleteMessage = false,
  canSendMessage = false,
  onSelectQuickReply,
  onSelectNativeList,
  quickReplyAnswered = false,
  quickReplyAnsweredOption,
  setMessageRef,
}: {
  m: Message;
  conversationStarted?: boolean;
  agents: { id: string; nome: string }[];
  showAgentName?: boolean;
  readOnly?: boolean;
  mediaAccessAllowed?: boolean;
  onReply?: (message: Message) => void;
  onQuotedClick?: (messageId: string | null | undefined) => void;
  highlighted?: boolean;
  contactName: string;
  contactAvatarUrl?: string | null;
  connectionAvatarUrl?: string | null;
  connectionName?: string;
  isGroup?: boolean;
  conversationOriginatedAsLead?: boolean;
  customFieldLabels?: string[];
  galleryImages: Message[];
  canEditMessage?: boolean;
  canDeleteMessage?: boolean;
  canSendMessage?: boolean;
  onSelectQuickReply?: (text: string, sourceMessage: Message) => Promise<void>;
  onSelectNativeList?: (text: string, sourceMessage: Message) => Promise<boolean | void>;
  quickReplyAnswered?: boolean;
  quickReplyAnsweredOption?: string;
  setMessageRef?: (node: HTMLDivElement | null) => void;
}) {
  const qc = useQueryClient();
  const chatBubbleColor = useSession((state) => state.user?.chatBubbleColor);
  const chatBubbleTextColor = useSession((state) => state.user?.chatBubbleTextColor);
  const customerBubbleColor = useSession((state) => state.user?.customerBubbleColor);
  const customerBubbleTextColor = useSession((state) => state.user?.customerBubbleTextColor);
  const [mediaUrl, setMediaUrl] = React.useState<string | null>(null);
  const [imagePreviewOpen, setImagePreviewOpen] = React.useState(false);
  const [mediaError, setMediaError] = React.useState(false);
  const [recoveringMedia, setRecoveringMedia] = React.useState(false);
  const [mediaRecoveryError, setMediaRecoveryError] = React.useState<string | null>(null);
  const [resendRequest, setResendRequest] = React.useState(0);
  const [actionsOpenRequest, setActionsOpenRequest] = React.useState(0);
  const [actionsOpenPosition, setActionsOpenPosition] = React.useState<{
    x: number;
    y: number;
  } | null>(null);
  const mediaState = m.media_data?.state ?? null;
  const quickReplyData = m.interactive_data?.kind === "quick-reply" ? m.interactive_data : null;
  const showQuickReplyPresentation =
    !!quickReplyData && m.direction === "inbound" && !m.deleted_for_everyone;
  const visibleMessageContent = showQuickReplyPresentation
    ? removeQuickReplyOptionsFromContent(m.content, quickReplyData.options)
    : m.content;
  const mediaStoredReady = !!m.media_data && (!mediaState || mediaState === "ready");
  const mediaReady = mediaAccessAllowed && mediaStoredReady;
  const mediaStartRequiredMessage = "Você não possui acesso a este arquivo.";
  React.useEffect(() => {
    if (!m.media_data || !mediaReady || m.type === "document") return;
    let alive = true;
    setMediaError(false);
    void messageApi
      .downloadMedia(m.conversation_id, m.id, true)
      .then((blob) => {
        if (!alive) return;
        setMediaUrl(URL.createObjectURL(blob));
      })
      .catch(() => setMediaError(true));
    return () => {
      alive = false;
      setMediaUrl((url) => {
        if (url) URL.revokeObjectURL(url);
        return null;
      });
    };
  }, [m.conversation_id, m.id, m.media_data, m.type, mediaReady]);

  const react = async (emoji: string | null) => {
    await messageApi.react(m.conversation_id, m.id, emoji);
    qc.invalidateQueries({ queryKey: ["trixus", "messages", m.conversation_id] });
    if (emoji) {
      void qc.invalidateQueries({ queryKey: ["trixus", "conversations"] });
      void qc.invalidateQueries({ queryKey: ["trixus", "chat-waiting-summary"] });
      void qc.invalidateQueries({ queryKey: ["trixus", "chat-waiting-popup"] });
    }
  };

  const download = async (message: Message = m) => {
    if (!mediaAccessAllowed) {
      setMediaRecoveryError(mediaStartRequiredMessage);
      return;
    }
    setMediaRecoveryError(null);
    let url: string | undefined;
    let anchor: HTMLAnchorElement | undefined;
    try {
      const blob = await messageApi.downloadMedia(message.conversation_id, message.id);
      url = URL.createObjectURL(blob);
      anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = message.media_data?.file_name ?? "media";
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      // Keep the URL alive while the browser starts consuming the download.
      const downloadUrl = url;
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30_000);
    } catch (error) {
      if (url) URL.revokeObjectURL(url);
      setMediaRecoveryError((error as Error).message);
      await qc.invalidateQueries({ queryKey: ["trixus", "messages", message.conversation_id] });
    } finally {
      anchor?.remove();
    }
  };

  const recoverMedia = async () => {
    if (!mediaAccessAllowed) {
      setMediaRecoveryError(mediaStartRequiredMessage);
      return;
    }
    if (recoveringMedia) return;
    setRecoveringMedia(true);
    setMediaRecoveryError(null);
    try {
      await messageApi.recoverMedia(m.conversation_id, m.id);
      await qc.invalidateQueries({ queryKey: ["trixus", "messages", m.conversation_id] });
    } catch (error) {
      setMediaRecoveryError((error as Error).message);
    } finally {
      setRecoveringMedia(false);
    }
  };

  const previewDocument = async (message: Message = m) => {
    if (!mediaAccessAllowed) {
      setMediaRecoveryError(mediaStartRequiredMessage);
      return;
    }
    setMediaRecoveryError(null);
    // Reserve the tab during the click; opening it after downloading can lose user activation.
    const popup = window.open("", "_blank");
    if (!popup) {
      setMediaRecoveryError(
        "Permita a abertura de uma nova janela para visualizar o documento ou use Baixar.",
      );
      return;
    }
    let url: string | undefined;
    try {
      popup.opener = null;
      const blob = await messageApi.downloadMedia(message.conversation_id, message.id, true);
      if (!isSafeDocumentPreviewMimeType(blob.type)) {
        popup.close();
        setMediaRecoveryError("Este documento está disponível somente para download.");
        return;
      }
      if (popup.closed) return;
      url = URL.createObjectURL(blob);
      popup.location.replace(url);
      const previewUrl = url;
      window.setTimeout(() => URL.revokeObjectURL(previewUrl), 30_000);
    } catch (error) {
      if (url) URL.revokeObjectURL(url);
      popup.close();
      setMediaRecoveryError((error as Error).message);
      await qc.invalidateQueries({ queryKey: ["trixus", "messages", message.conversation_id] });
    }
  };

  if (m.type === "system") {
    const ts = new Date(m.created_at).getTime();
    const normalizedContent = normalizeSystemLogLabel(m.content);
    const isLegacyPassiveOpening = /nova conversa.*passiva/i.test(normalizedContent);
    const displayContent = isLegacyPassiveOpening
      ? conversationOriginatedAsLead
        ? "Novo Lead"
        : "Nova conversa"
      : normalizedContent.replace(/\s*\(passiva\)\s*/i, "");
    const isClosing = /encerra/i.test(normalizedContent);
    const isAttendantClosing = /^Conversa encerrada(?:\s*-\s*protocolo\s+[^.]+)?\.?$/i.test(
      normalizedContent,
    );
    const isLead = /nov[ao] lead/i.test(displayContent);
    const isConversationOpening = /nova conversa/i.test(displayContent);
    const isStarted = /atendimento iniciado|conversa iniciada/i.test(normalizedContent);
    const eventAuthorName =
      m.author_name ?? agents.find((agent) => agent.id === m.author_id)?.nome ?? "Não informado";
    if (isAttendantClosing) {
      return <ClosedServiceLog attendantName={eventAuthorName} timestamp={ts} />;
    }
    const startedParts = normalizedContent.match(
      /^Atendimento iniciado \((passivo|passiva|ativo|ativa)\)(?:\s*-\s*protocolo:\s*(.+?))?\.?$/i,
    );
    if (startedParts) {
      return (
        <StartedServiceLog
          type={/^passiv[oa]$/i.test(startedParts[1]) ? "PASSIVO" : "ATIVO"}
          protocol={startedParts[2]?.trim() ?? null}
          attendantName={eventAuthorName}
          timestamp={ts}
        />
      );
    }
    const tone = isClosing
      ? {
          line: "bg-destructive/40",
          pill: "border-destructive/40 bg-red-50 text-destructive dark:bg-red-950",
        }
      : isLead || isConversationOpening
        ? {
            line: "bg-primary/40",
            pill: "border-primary/40 bg-blue-100 text-primary dark:bg-blue-950",
          }
        : isStarted
          ? {
              line: "bg-success/40",
              pill: "border-success/40 bg-emerald-50 text-success dark:bg-emerald-950",
            }
          : {
              line: "bg-warning/40",
              pill: "border-warning/40 bg-amber-50 text-warning dark:bg-amber-950",
            };
    const withLines = isClosing || isLead || isConversationOpening || isStarted;
    const label = (
      isLead ? displayContent.replace(/^nova lead$/i, "Novo Lead") : displayContent
    ).toUpperCase();
    return (
      <div className="flex items-center gap-3">
        <span className={`h-0.5 flex-1 ${withLines ? tone.line : "opacity-0"}`} />
        <span
          className={`rounded-full border px-3 py-1 text-[10px] uppercase tracking-widest ${tone.pill}`}
        >
          {`${label} — ${fmtLogStamp(ts)}`}
        </span>
        <span className={`h-0.5 flex-1 ${withLines ? tone.line : "opacity-0"}`} />
      </div>
    );
  }
  const reactionCounts = new Map<string, number>();
  for (const reaction of m.reactions ?? []) {
    reactionCounts.set(reaction.emoji, (reactionCounts.get(reaction.emoji) ?? 0) + 1);
  }
  const reactionGroups = [...reactionCounts.entries()];
  const mine = m.sender === "agent";
  const authorName =
    showAgentName && mine && m.author_id
      ? (m.author_name ?? agents.find((a) => a.id === m.author_id)?.nome ?? null)
      : null;
  const avatarName = mine ? (authorName ?? "Atendente") : (m.participant?.name ?? contactName);
  const outboundAvatarName =
    m.outbound_origin === "external"
      ? connectionName
      : m.outbound_origin === "unknown"
        ? "Outro sistema"
        : avatarName;
  const outboundAvatarUrl =
    m.outbound_origin === "external"
      ? connectionAvatarUrl
      : m.outbound_origin === "trixus"
        ? m.author_avatar_url
        : null;
  const isAudioMessage = m.type === "audio" || m.type === "voice";
  const isSticker =
    m.type === "image" && (m.sticker === true || m.content.trim().toLowerCase() === "[figurinha]");
  const regularImage =
    m.type === "image" && !isSticker && !m.deleted_for_everyone && Boolean(m.media_data);
  const contactCard = isContactCardMessage(m);
  const isVisualOnly = !m.deleted_for_everyone && (contactCard || isSticker);
  const originalContent = m.original_content?.trim();
  const showsEditedHistory = Boolean(
    m.edited_at && originalContent && originalContent !== m.content.trim(),
  );
  const timestamp = conversationTimestamp(new Date(m.created_at).getTime());
  return (
    <div
      ref={setMessageRef}
      data-message-id={m.id}
      className={`group flex w-full items-end gap-1 scroll-mt-24 transition md:gap-1.5 ${
        mine ? "justify-end" : "justify-start"
      } ${highlighted ? "rounded-xl ring-2 ring-primary/60 ring-offset-2 ring-offset-background" : ""}`}
    >
      {!mine && (
        <div
          data-avatar-slot={isAudioMessage ? "spacer" : "avatar"}
          className={
            isGroup ? "h-[30px] w-[30px] shrink-0" : "hidden h-[30px] w-[30px] shrink-0 md:block"
          }
        >
          {!isAudioMessage && (
            <MessageAvatar
              name={avatarName}
              size={30}
              src={contactAvatarUrl}
              className="mb-5 ring-1 ring-border/70"
            />
          )}
        </div>
      )}
      <div
        data-outbound-message={mine && !isVisualOnly ? "true" : undefined}
        data-image-message={regularImage || undefined}
        style={
          !isVisualOnly
            ? ({
                backgroundColor: mine
                  ? normalizeHexColor(chatBubbleColor, DEFAULT_CHAT_BUBBLE_COLOR)
                  : normalizeHexColor(customerBubbleColor, DEFAULT_CUSTOMER_BUBBLE_COLOR),
                color: mine
                  ? normalizeHexColor(chatBubbleTextColor, DEFAULT_CHAT_BUBBLE_TEXT_COLOR)
                  : normalizeHexColor(customerBubbleTextColor, DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR),
                "--chat-outbound-text": normalizeHexColor(
                  chatBubbleTextColor,
                  DEFAULT_CHAT_BUBBLE_TEXT_COLOR,
                ),
              } as React.CSSProperties)
            : undefined
        }
        tabIndex={0}
        onContextMenu={(event) => {
          if (readOnly) return;
          event.preventDefault();
          setActionsOpenPosition({ x: event.clientX, y: event.clientY });
          setActionsOpenRequest((request) => request + 1);
        }}
        onClick={(event) => {
          if (
            !(event.target as HTMLElement).closest("button, a, input, video, audio, [role=dialog]")
          )
            event.currentTarget.focus({ preventScroll: true });
        }}
        className={`group/message relative min-w-0 ${regularImage ? "w-[30rem]" : ""} ${isGroup ? "max-w-[calc(100%-38px)]" : "max-w-[92%]"} text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:max-w-[50%] ${
          isVisualOnly
            ? "rounded-xl bg-transparent p-0 shadow-none"
            : `rounded-2xl px-3 py-2 shadow-card ${mine ? "rounded-br-sm" : "rounded-bl-sm border border-border"}`
        }`}
      >
        {!readOnly && !m.deleted_for_everyone && (
          <MessageActionsMenu
            message={m}
            onReply={onReply ? () => onReply(m) : undefined}
            onReact={react}
            onDownload={mediaAccessAllowed ? () => download() : undefined}
            mediaAccessAllowed={mediaAccessAllowed}
            resendRequest={resendRequest}
            openRequest={actionsOpenRequest}
            openPosition={actionsOpenPosition}
            canEdit={canEditMessage}
            canDelete={canDeleteMessage}
            canSend={canSendMessage}
          />
        )}
        {m.participant?.name && !mine && (
          <p className="mb-1 text-sm font-semibold text-primary">{m.participant.name}</p>
        )}
        {m.forwarded && !m.deleted_for_everyone && (
          <p
            aria-label="Mensagem encaminhada"
            className={`mb-1 flex items-center gap-1 text-[11px] italic ${mine ? "text-slate-600" : "text-muted-foreground"}`}
          >
            <Forward className="h-3 w-3" aria-hidden="true" />
            Encaminhada
          </p>
        )}
        {m.quoted && !m.deleted_for_everyone && (
          <QuotedPreview
            conversationId={m.conversation_id}
            mediaAccessAllowed={mediaAccessAllowed}
            quoted={m.quoted}
            mine={mine}
            onClick={() => onQuotedClick?.(m.quoted?.message_id)}
          />
        )}
        {mediaAccessAllowed &&
          m.type === "image" &&
          !m.deleted_for_everyone &&
          mediaUrl &&
          imagePreviewOpen && (
            <InboxImageViewer
              src={mediaUrl}
              readOnly={readOnly}
              message={m}
              images={galleryImages}
              onClose={() => setImagePreviewOpen(false)}
              onReply={
                onReply
                  ? (image) => {
                      setImagePreviewOpen(false);
                      onReply(image as Message);
                    }
                  : undefined
              }
              onDownload={(image) => download(image as Message)}
              onOpenActions={
                readOnly
                  ? undefined
                  : (position) => {
                      setActionsOpenPosition(position);
                      setActionsOpenRequest((request) => request + 1);
                    }
              }
            />
          )}
        <div className={m.deleted_for_everyone ? "opacity-50" : undefined}>
          {
            <>
              {m.type === "image" && m.media_data && (
                <div
                  data-sticker-media={isSticker || undefined}
                  className={
                    isSticker
                      ? "overflow-hidden"
                      : "mb-2 overflow-hidden rounded-lg border border-border/60"
                  }
                >
                  {!mediaAccessAllowed ? (
                    <div className="px-3 py-2 text-xs opacity-80">{mediaStartRequiredMessage}</div>
                  ) : mediaUrl ? (
                    <button
                      type="button"
                      onClick={() => setImagePreviewOpen(true)}
                      aria-label="Ampliar imagem"
                      className={`block cursor-zoom-in ${isSticker ? "" : "w-full"}`}
                    >
                      <img
                        src={mediaUrl}
                        alt={isSticker ? "Figurinha" : (m.media_data.file_name ?? "imagem")}
                        className={
                          isSticker
                            ? "block max-h-72 max-w-full object-contain"
                            : "block h-auto w-full object-contain"
                        }
                      />
                    </button>
                  ) : mediaError || mediaState === "failed" ? (
                    <div className="px-3 py-2 text-xs opacity-80">Imagem indisponivel.</div>
                  ) : mediaReady ? (
                    <div className="px-3 py-2 text-xs opacity-80">Carregando imagem...</div>
                  ) : (
                    <div className="px-3 py-2 text-xs opacity-80">Imagem em processamento...</div>
                  )}
                </div>
              )}
              {m.type === "video" && m.media_data && (
                <div className="mb-2 overflow-hidden rounded-lg border border-border/60">
                  {!mediaAccessAllowed ? (
                    <div className="px-3 py-2 text-xs opacity-80">{mediaStartRequiredMessage}</div>
                  ) : mediaUrl ? (
                    <video src={mediaUrl} controls className="max-h-72 max-w-full" />
                  ) : mediaError || mediaState === "failed" ? (
                    <div className="px-3 py-2 text-xs opacity-80">Video indisponivel.</div>
                  ) : mediaReady ? (
                    <div className="px-3 py-2 text-xs opacity-80">Carregando video...</div>
                  ) : (
                    <div className="px-3 py-2 text-xs opacity-80">Video em processamento...</div>
                  )}
                </div>
              )}
              {(m.type === "audio" || m.type === "voice") &&
                m.media_data &&
                (!mediaAccessAllowed ? (
                  <div className="px-3 py-2 text-xs opacity-80">{mediaStartRequiredMessage}</div>
                ) : mediaUrl ? (
                  <div>
                    <AudioPlayer
                      src={mediaUrl}
                      durationMs={m.duration_ms}
                      mine={mine}
                      avatarName={mine ? outboundAvatarName : avatarName}
                      avatarUrl={mine ? outboundAvatarUrl : contactAvatarUrl}
                    />
                  </div>
                ) : (
                  <div
                    className={`mb-2 rounded-lg px-3 py-2 text-xs ${
                      mine ? "bg-black/5" : "bg-surface-2"
                    }`}
                  >
                    {mediaError || mediaState === "failed"
                      ? "Audio indisponivel."
                      : mediaReady
                        ? "Carregando audio..."
                        : "Audio em processamento..."}
                  </div>
                ))}
              {isContactCardMessage(m) &&
                m.media_data &&
                (mediaAccessAllowed ? (
                  <ContactCardMessage message={m} mine={mine} mediaReady={mediaReady} />
                ) : (
                  <div className="px-3 py-2 text-xs opacity-80">{mediaStartRequiredMessage}</div>
                ))}
              {m.type === "document" && !isContactCardMessage(m) && m.media_data && (
                <div
                  className={`relative mb-2 flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs ${
                    mine ? "border-black/10 bg-black/5" : "border-border/60 bg-surface-2"
                  } ${mediaReady ? "" : "opacity-70"}`}
                >
                  <button
                    type="button"
                    className="absolute inset-0 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed"
                    aria-label={`Baixar ${m.media_data.file_name ?? "documento"}`}
                    title={
                      !mediaAccessAllowed
                        ? mediaStartRequiredMessage
                        : mediaReady
                          ? "Baixar"
                          : "Arquivo indisponível para download"
                    }
                    disabled={!mediaReady}
                    onClick={mediaReady ? () => void download() : undefined}
                  />
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {m.media_data.file_name ?? "Documento"}
                    </span>
                    <span className="block truncate opacity-70">
                      {!mediaAccessAllowed
                        ? mediaStartRequiredMessage
                        : mediaState === "failed"
                          ? "Arquivo não armazenado"
                          : mediaReady
                            ? m.media_data.size
                              ? formatMessageAttachmentSize(m.media_data.size)
                              : "Disponível"
                            : "Documento em processamento..."}
                    </span>
                    {mediaRecoveryError && (
                      <span role="status" className="block text-destructive">
                        {mediaRecoveryError}
                      </span>
                    )}
                  </span>
                  {mediaAccessAllowed &&
                    !mediaStoredReady &&
                    m.direction === "inbound" &&
                    !m.deleted_for_everyone && (
                      <button
                        type="button"
                        className="relative z-10 rounded-md p-1.5 hover:bg-black/10 disabled:cursor-wait"
                        aria-label={`Recuperar ${m.media_data.file_name ?? "documento"}`}
                        title="Tentar recuperar arquivo"
                        disabled={recoveringMedia}
                        onClick={() => void recoverMedia()}
                      >
                        <RefreshCw className={`h-4 w-4 ${recoveringMedia ? "animate-spin" : ""}`} />
                      </button>
                    )}
                  {mediaReady && isPreviewableDocument(m) && (
                    <button
                      type="button"
                      className="relative z-10 rounded-md p-1.5 hover:bg-black/10"
                      aria-label={`Visualizar ${m.media_data.file_name ?? "documento"}`}
                      title="Visualizar"
                      onClick={() => void previewDocument()}
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  )}
                  <span aria-hidden="true" className="pointer-events-none rounded-md p-1.5">
                    <Download className="h-4 w-4" />
                  </span>
                </div>
              )}
              {m.link_preview && <LinkPreviewCard preview={m.link_preview} mine={mine} />}
              {visibleMessageContent &&
                !isVisualOnly &&
                visibleMessageContent !== "[áudio]" &&
                visibleMessageContent !== "[imagem]" && (
                  <div className={showsEditedHistory ? "space-y-1" : undefined}>
                    {showsEditedHistory && originalContent && (
                      <div data-original-edited-content className="text-xs text-muted-foreground">
                        <span className="mr-1 italic">(editada)</span>
                        <CollapsibleMessageText content={originalContent} highlighted={highlighted}>
                          <MessageText content={originalContent} />
                        </CollapsibleMessageText>
                      </div>
                    )}
                    <div data-current-edited-content={showsEditedHistory || undefined}>
                      <CollapsibleMessageText
                        content={visibleMessageContent}
                        highlighted={highlighted}
                      >
                        <MessageText content={visibleMessageContent} />
                      </CollapsibleMessageText>
                      {m.edited_at && !showsEditedHistory && (
                        <span className="ml-1 text-[10px] opacity-70">(editada)</span>
                      )}
                    </div>
                  </div>
                )}
              {m.reactions && m.reactions.length > 0 && (
                <div
                  aria-label="Reações da mensagem"
                  title={reactionGroups.map(([emoji, count]) => `${emoji} ${count}`).join(", ")}
                  className={`absolute -bottom-3 ${mine ? "right-2" : "left-2"} z-10 flex max-w-32 items-center gap-0.5 overflow-hidden whitespace-nowrap rounded-full border border-border bg-card px-1 py-0.5 text-foreground shadow-sm`}
                >
                  {reactionGroups.slice(0, 3).map(([emoji, count]) => (
                    <span
                      key={emoji}
                      aria-label={`${emoji}: ${count}`}
                      className="shrink-0 text-sm leading-4"
                    >
                      {emoji}
                    </span>
                  ))}
                  {m.reactions.length > 1 && (
                    <span
                      aria-label={`${m.reactions.length} reações no total`}
                      className="min-w-0 truncate px-0.5 text-[10px] leading-4"
                    >
                      {m.reactions.length}
                    </span>
                  )}
                </div>
              )}
            </>
          }
        </div>
        {m.deleted_for_everyone && (
          <div
            data-deleted-message
            className="mt-1 flex items-center gap-1.5 text-sm font-medium text-red-500"
          >
            <Ban className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
            <span>Mensagem apagada</span>
          </div>
        )}
        <InteractiveMessageFooter
          leading={
            !mine &&
            isAudioMessage &&
            m.media_data &&
            mediaAccessAllowed &&
            mediaUrl &&
            !m.deleted_for_everyone ? (
              <AudioTranscription conversationId={m.conversation_id} messageId={m.id} />
            ) : undefined
          }
          timestamp={
            <span
              className={`flex shrink-0 items-center justify-end whitespace-nowrap text-right font-mono text-[10px] leading-4 ${mine ? "text-slate-600" : "text-muted-foreground"}`}
            >
              {timestamp.day ? `${timestamp.day} ${timestamp.time}` : timestamp.time}
              {mine && (
                <MessageStatusIcon
                  status={m.status}
                  onRetry={
                    !readOnly && m.status === "failed" && (!m.media_data || mediaAccessAllowed)
                      ? () => setResendRequest((value) => value + 1)
                      : undefined
                  }
                />
              )}
            </span>
          }
          actions={
            (m.interactive_data?.kind === "list" && !m.deleted_for_everyone) ||
            showQuickReplyPresentation ? (
              <>
                {m.interactive_data?.kind === "list" && !m.deleted_for_everyone && (
                  <>
                    <WhatsAppListMessage
                      message={m}
                      interactive={m.interactive_data}
                      mine={mine}
                      conversationStarted={conversationStarted}
                      answered={quickReplyAnswered}
                      answeredOption={quickReplyAnsweredOption}
                      readOnly={readOnly}
                      onSelect={onSelectNativeList}
                    />
                  </>
                )}
                {showQuickReplyPresentation && quickReplyData && (
                  <>
                    <WhatsAppQuickReplyMessage
                      message={m}
                      interactive={quickReplyData}
                      conversationStarted={conversationStarted}
                      answered={quickReplyAnswered}
                      answeredOption={quickReplyAnsweredOption}
                      readOnly={readOnly}
                      onSelect={onSelectQuickReply}
                    />
                  </>
                )}
              </>
            ) : undefined
          }
        />
      </div>
      {mine && !isAudioMessage && (
        <div className={isGroup ? "shrink-0" : "hidden shrink-0 md:block"}>
          <MessageAvatar
            name={outboundAvatarName}
            src={outboundAvatarUrl}
            size={30}
            className="mb-5 ring-1 ring-border/70"
          />
        </div>
      )}
    </div>
  );
}

function MessageAvatar({
  name,
  src,
  size,
  className,
}: {
  name: string;
  src?: string | null;
  size: number;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const avatar = <Avatar name={name} src={src} size={size} className={className} />;
  if (!src) return avatar;
  return (
    <>
      <button
        type="button"
        className="shrink-0 rounded-full"
        title="Ver foto"
        aria-label={`Ver foto de ${name}`}
        onClick={() => setOpen(true)}
      >
        {avatar}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Foto do Contato"
        size="xl"
        footer={null}
      >
        <div className="flex min-h-[60vh] items-center justify-center">
          <img
            src={src}
            alt={`Foto de ${name}`}
            className="max-h-[70vh] max-w-full rounded-lg object-contain"
          />
        </div>
      </Modal>
    </>
  );
}

function removeQuickReplyOptionsFromContent(content: string, options: Array<{ text: string }>) {
  const marker = "Opções:\n";
  const markerIndex = content.lastIndexOf(marker);
  if (markerIndex < 0) return content;
  const prefix = content.slice(0, markerIndex);
  if (prefix && !prefix.endsWith("\n\n")) return content;
  const lines = content.slice(markerIndex + marker.length).split(/\r?\n/);
  if (!lines.length || lines.some((line) => !line.startsWith("• "))) return content;
  const quickReplies = new Set(options.map((option) => option.text.trim()));
  const remaining = lines.filter((line) => !quickReplies.has(line.slice(2).trim()));
  if (!remaining.length) return prefix.trimEnd();
  return `${prefix}${marker}${remaining.join("\n")}`;
}

function WhatsAppListMessage({
  message,
  interactive,
  mine,
  conversationStarted,
  answered,
  answeredOption,
  readOnly = false,
  onSelect,
}: {
  message: Message;
  interactive: Extract<NonNullable<Message["interactive_data"]>, { kind: "list" }>;
  mine: boolean;
  conversationStarted: boolean;
  answered: boolean;
  answeredOption?: string;
  readOnly?: boolean;
  onSelect?: (text: string, sourceMessage: Message) => Promise<boolean | void>;
}) {
  const [open, setOpen] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [failureMessage, setFailureMessage] = React.useState<string | null>(null);
  const [pendingText, setPendingText] = React.useState<string | null>(null);
  const [selectedOption, setSelectedOption] = React.useState<string | null>(null);
  const options = interactive.sections.flatMap((section) => section.options);
  const unavailable = !conversationStarted || readOnly || answered || sent || failed || !onSelect;
  const unavailableMessage = readOnly
    ? "Opções exibidas no histórico"
    : !conversationStarted
      ? "Inicie a conversa para ver as opções"
      : answered || sent || failed
        ? "Já existe uma resposta para esta mensagem"
        : "Opções indisponíveis";
  if (!options.length) return null;

  const select = async () => {
    if (unavailable || sending || !onSelect || !selectedOption) return;
    const text = selectedOption;
    setSending(true);
    setPendingText(text);
    setFailed(false);
    setFailureMessage(null);
    try {
      const completed = await onSelect(text, message);
      if (completed === false) {
        setPendingText(null);
        return;
      }
      setSent(true);
      setOpen(false);
    } catch (error) {
      // An ambiguous send must not be retried until the conversation is refreshed.
      setFailed(true);
      setFailureMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível confirmar o envio. Atualize a conversa antes de tentar novamente.",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <span
        className="block"
        title={unavailable ? unavailableMessage : undefined}
        aria-label={unavailable ? unavailableMessage : undefined}
      >
        <button
          data-whatsapp-list-trigger
          type="button"
          disabled={sending || readOnly || (conversationStarted && unavailable)}
          onClick={() => {
            if (!conversationStarted) {
              systemToast.info("Inicie a conversa primeiro para selecionar uma opção.", {
                position: "top-right",
              });
              return;
            }
            if (unavailable || sending) return;
            setOpen(true);
          }}
          aria-haspopup="dialog"
          className={`${interactiveMessageActionClassName} text-blue-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-70 dark:text-blue-300 ${
            mine
              ? "border-[#d0e6fb] bg-[#f8fbff] hover:bg-[#eff6ff] dark:border-blue-900/60 dark:bg-blue-950/25 dark:hover:bg-blue-900/35"
              : "border-[#d0e6fb] bg-[#f8fbff] hover:bg-[#eff6ff] dark:border-blue-900/60 dark:bg-blue-950/25 dark:hover:bg-blue-900/35"
          }`}
          aria-label={`${interactive.buttonText}: abrir opções`}
          aria-disabled={unavailable || sending}
        >
          <List className="h-4 w-4" />
          {interactive.buttonText}
        </button>
      </span>
      <Modal
        open={open}
        onClose={() => {
          if (sending) return;
          setOpen(false);
          setSelectedOption(answered ? (answeredOption ?? null) : sent ? selectedOption : null);
        }}
        dismissible={!sending}
        title="Lista"
        size="sm"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={sending}
              onClick={() => {
                setOpen(false);
                setSelectedOption(
                  answered ? (answeredOption ?? null) : sent ? selectedOption : null,
                );
                setFailed(false);
                setFailureMessage(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={unavailable || sending || !selectedOption}
              aria-busy={sending}
              onClick={() => void select()}
            >
              {sending ? "Enviando…" : "Confirmar"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {interactive.sections.map((section, sectionIndex) => (
            <section key={`${section.title ?? "opções"}-${sectionIndex}`}>
              {section.title && (
                <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {section.title}
                </p>
              )}
              <div className="space-y-2">
                {section.options.map((option, optionIndex) => {
                  const selected =
                    (answered && answeredOption === option.title) ||
                    (selectedOption === option.title && !answered);
                  const busy = sending && pendingText === option.title;
                  return (
                    <button
                      key={`${option.title}-${optionIndex}`}
                      type="button"
                      disabled={unavailable || sending}
                      aria-pressed={selected}
                      aria-label={`Selecionar opção ${option.title}`}
                      onClick={() => {
                        if (!unavailable && !sending) setSelectedOption(option.title);
                      }}
                      className={`flex w-full items-start justify-between gap-3 rounded-xl border border-border bg-card px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        unavailable || sending
                          ? "cursor-not-allowed"
                          : "cursor-pointer hover:border-primary/40 hover:bg-surface-2"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{option.title}</span>
                        {option.description && (
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {option.description}
                          </span>
                        )}
                      </span>
                      {busy && (
                        <span className="shrink-0 text-xs text-muted-foreground">Processando…</span>
                      )}
                      {!busy && (
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            selected ? "border-primary" : "border-muted-foreground/50"
                          }`}
                        >
                          {selected && <span className="h-2 w-2 rounded-full bg-primary" />}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          {failed && (
            <p role="alert" className="text-xs text-destructive">
              {failureMessage ??
                "Não foi possível confirmar o envio. Atualize a conversa antes de tentar novamente."}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}

function safeButtonUrl(value: string): boolean {
  if (
    value.length > 4096 ||
    [...value].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)
  )
    return false;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function WhatsAppQuickReplyMessage({
  message,
  interactive,
  answered,
  answeredOption,
  conversationStarted = true,
  readOnly = false,
  onSelect,
}: {
  message: Message;
  interactive: NonNullable<Message["interactive_data"]> & { kind: "quick-reply" };
  answered: boolean;
  answeredOption?: string;
  conversationStarted?: boolean;
  readOnly?: boolean;
  onSelect?: (text: string, message: Message) => Promise<void>;
}) {
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [pendingText, setPendingText] = React.useState<string | null>(null);
  const [selectedText, setSelectedText] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const unavailable = readOnly || answered || sent || failed;

  const select = async (text: string) => {
    if (!conversationStarted) {
      systemToast.info("Inicie a conversa primeiro para selecionar uma opção.", {
        position: "top-right",
      });
      return;
    }
    if (!onSelect || sending || unavailable) return;
    setSending(true);
    setPendingText(text);
    setFailed(false);
    try {
      await onSelect(text, message);
      setSelectedText(text);
      setSent(true);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
      setPendingText(null);
    }
  };

  return (
    <div data-quick-reply-options className="overflow-hidden">
      {interactive.options.map((option, index) =>
        option.url && safeButtonUrl(option.url) ? (
          <a
            key={`${option.text}-${index}`}
            href={option.url}
            target="_blank"
            rel="noopener noreferrer"
            className={interactiveMessageActionClassName}
            title={`Abrir link: ${option.text}`}
            aria-label={`Abrir link ${option.text}`}
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            {option.text}
          </a>
        ) : option.url ? null : (
          <button
            key={`${option.text}-${index}`}
            type="button"
            className={`${interactiveMessageActionClassName} disabled:cursor-not-allowed disabled:opacity-60 ${(selectedText ?? answeredOption) === option.text ? "bg-primary/10 font-semibold ring-1 ring-inset ring-primary/20" : ""} ${sending ? "cursor-wait" : ""}`}
            aria-label={readOnly ? `Opção ${option.text}` : `Enviar opção ${option.text}`}
            aria-pressed={(sent && selectedText === option.text) || answeredOption === option.text}
            title={
              answeredOption === option.text
                ? `Resposta já enviada: ${option.text}`
                : readOnly
                  ? "Opção exibida no histórico"
                  : unavailable
                    ? "Já existe uma resposta para esta mensagem"
                    : `Responder: ${option.text}`
            }
            disabled={sending || readOnly || (conversationStarted && unavailable)}
            onClick={readOnly ? undefined : () => void select(option.text)}
          >
            <Reply className="h-4 w-4 shrink-0" aria-hidden="true" />
            {sending && pendingText === option.text ? "Enviando…" : option.text}
          </button>
        ),
      )}
      {failed && (
        <p
          role="alert"
          className="border-t border-border px-3 py-1.5 text-center text-xs text-destructive"
        >
          Não foi possível confirmar o envio. Atualize a conversa antes de tentar novamente.
        </p>
      )}
    </div>
  );
}

function MessageText({ content }: { content: string }) {
  const text = content.trim();
  const match =
    text.match(/^\*\*(.+?):\*\*(?:\r?\n){1,2}([\s\S]*)$/) ??
    text.match(/^\*(.+?):\*(?:\r?\n){1,2}([\s\S]*)$/) ??
    text.match(/^\*\*([^*\n]+)\*\*\s*:?\s+([\s\S]+)$/) ??
    text.match(/^\*([^*\n]+)\*\s*:?\s+([\s\S]+)$/);
  if (!match)
    return (
      <span className="whitespace-pre-wrap break-words">
        <WhatsAppMessageText text={text} />
      </span>
    );
  const author = match[1].trim().replace(/:\s*$/, "");
  return (
    <span className="whitespace-pre-wrap break-words">
      <strong>{author}:</strong>
      {"\n\n"}
      <WhatsAppMessageText text={match[2]} />
    </span>
  );
}

function LinkPreviewCard({
  preview,
  mine,
}: {
  preview: NonNullable<Message["link_preview"]>;
  mine: boolean;
}) {
  let hostname: string;
  try {
    const url = new URL(preview.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    hostname = url.hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
  const thumbnail = preview.thumbnail_data_url?.startsWith("data:image/")
    ? preview.thumbnail_data_url
    : null;
  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir preview de ${hostname}`}
      className={`mb-2 block max-w-sm overflow-hidden rounded-lg border text-left transition hover:brightness-95 ${
        mine ? "border-black/10 bg-black/5" : "border-border/70 bg-surface-2"
      }`}
    >
      {thumbnail && (
        <img
          src={thumbnail}
          alt="Imagem de prévia do link"
          className="max-h-64 w-full object-cover"
        />
      )}
      <span className="block space-y-0.5 px-3 py-2">
        {preview.title && <span className="block line-clamp-2 font-semibold">{preview.title}</span>}
        {preview.description && (
          <span className="block line-clamp-2 text-xs opacity-80">{preview.description}</span>
        )}
        <span className="block truncate text-[11px] opacity-65">{hostname}</span>
      </span>
    </a>
  );
}

function QuotedPreview({
  conversationId,
  quoted,
  mine,
  onClick,
  mediaAccessAllowed = false,
}: {
  conversationId: string;
  mediaAccessAllowed?: boolean;
  quoted: NonNullable<Message["quoted"]>;
  mine: boolean;
  onClick?: () => void;
}) {
  const [mediaUrl, setMediaUrl] = React.useState<string | null>(null);
  const canPreview =
    mediaAccessAllowed &&
    !!quoted.message_id &&
    quoted.media_data?.state !== "failed" &&
    (quoted.type === "image" || quoted.type === "video");
  const isAudio = quoted.type === "audio" || quoted.type === "voice";
  const isText = quoted.type === "text" || quoted.type === null;
  const isSticker =
    quoted.type === "image" &&
    (quoted.content_preview?.toLowerCase().includes("figurinha") ||
      quoted.media_data?.mime_type === "image/webp");
  const durationSeconds = Math.max(0, Math.round((quoted.media_data?.duration_ms ?? 0) / 1000));
  const durationLabel = `${Math.floor(durationSeconds / 60)}:${String(durationSeconds % 60).padStart(2, "0")}`;
  const durationSuffix = quoted.media_data?.duration_ms ? ` (${durationLabel})` : "";
  const linkHostname = quoted.link_preview ? safeLinkHostname(quoted.link_preview.url) : null;
  const linkThumbnail = quoted.link_preview?.thumbnail_data_url?.startsWith("data:image/")
    ? quoted.link_preview.thumbnail_data_url
    : null;

  React.useEffect(() => {
    if (!canPreview || !quoted.message_id) return;
    let active = true;
    let objectUrl: string | null = null;
    void messageApi
      .downloadMedia(conversationId, quoted.message_id, true)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setMediaUrl(objectUrl);
      })
      .catch(() => {
        if (active) setMediaUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [canPreview, conversationId, quoted.message_id]);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`mb-2 block w-full border-l-2 px-2 py-1 text-left text-xs ${
        mine ? "border-blue-500/60 bg-white/45 text-slate-700" : "border-primary/60 bg-card"
      } ${quoted.message_id ? "cursor-pointer transition hover:opacity-85" : "cursor-default"}`}
    >
      {quoted.author_name && (
        <p className={`mb-1 truncate font-semibold ${mine ? "text-blue-700" : "text-primary"}`}>
          {quoted.author_name}
        </p>
      )}
      <div className="flex items-center gap-2">
        {!isSticker && (
          <div className="min-w-0 flex-1">
            {quoted.link_preview && linkHostname ? (
              <div className="min-w-0">
                {quoted.link_preview.title && (
                  <p className="line-clamp-1 font-medium">{quoted.link_preview.title}</p>
                )}
                <p className="line-clamp-2 break-all opacity-90">
                  {quoted.content_preview ?? quoted.link_preview.url}
                </p>
                <p className="truncate text-[10px] opacity-65">{linkHostname}</p>
              </div>
            ) : isAudio ? (
              <p className="flex items-center gap-1.5 font-medium">
                <Mic className="h-3.5 w-3.5 shrink-0" />
                {quoted.type === "voice" ? "Mensagem de voz" : "Áudio"}
                {durationSuffix}
              </p>
            ) : isText ? (
              <p className="line-clamp-3 break-words opacity-90">
                <MessageText content={quoted.content_preview ?? "Mensagem citada"} />
              </p>
            ) : (
              <>
                <p className="font-medium">{messageTypeLabel(quoted.type)}</p>
                {quoted.content_preview && (
                  <p className="line-clamp-2 break-words opacity-80">
                    <MessageText content={quoted.content_preview} />
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {linkThumbnail ? (
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-black/10">
            <img
              src={linkThumbnail}
              alt="Imagem de prévia do link citado"
              className="h-full w-full object-cover"
            />
          </div>
        ) : canPreview ? (
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-black/10">
            {mediaUrl ? (
              quoted.type === "video" ? (
                <video src={mediaUrl} className="h-full w-full object-cover" muted />
              ) : (
                <img
                  src={mediaUrl}
                  alt={isSticker ? "Figurinha citada" : "Imagem citada"}
                  className={`h-full w-full ${isSticker ? "object-contain" : "object-cover"}`}
                />
              )
            ) : (
              <div className="h-full w-full animate-pulse bg-black/10" />
            )}
          </div>
        ) : null}
      </div>
    </button>
  );
}

function safeLinkHostname(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
}

function messageTypeLabel(type: Message["type"] | null) {
  const labels: Record<Message["type"], string> = {
    text: "Texto",
    image: "Imagem",
    audio: "Audio",
    voice: "Voz",
    video: "Video",
    document: "Documento",
    system: "Sistema",
  };
  return type ? labels[type] : "Mensagem";
}

function AudioPlayer({
  src,
  durationMs,
  mine,
  avatarName,
  avatarUrl,
}: {
  src: string;
  durationMs: number | null;
  mine: boolean;
  avatarName: string;
  avatarUrl?: string | null;
}) {
  const audioRef = React.useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      a.play();
      setPlaying(true);
    } else {
      a.pause();
      setPlaying(false);
    }
  };
  const secs = durationMs ? Math.round(durationMs / 1000) : null;
  return (
    <div
      className={`flex min-w-[220px] items-center gap-2 rounded-lg px-2 py-1.5 ${mine ? "bg-black/5" : "bg-surface-2"}`}
    >
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pausar áudio" : "Reproduzir áudio"}
        title={playing ? "Pausar áudio" : "Reproduzir áudio"}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/20"
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <AudioWaveform progress={progress} />
        <div className="mt-1 text-[10px] opacity-80">{secs !== null ? `${secs}s` : "Áudio"}</div>
      </div>
      <MessageAvatar
        name={avatarName}
        src={avatarUrl ?? undefined}
        size={38}
        className="shrink-0 ring-1 ring-black/10"
      />
      <audio
        ref={audioRef}
        src={src}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setProgress(audio.duration ? audio.currentTime / audio.duration : 0);
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        preload="metadata"
      />
    </div>
  );
}

/* -------- Composer with quick replies, audio, paste-image -------- */
type DisabledReason = "closed" | "standby" | "lead" | "not-mine" | "inactive" | null;
function Composer({
  conversationId,
  metaConnectionId,
  authorId,
  priorityInstances = [],
  variableContext,
  disabled,
  disabledReason,
  onStart,
  onPrint,
  onExport,
  onSent,
  replyTo,
  onCancelReply,
  onCloseConversation,
  allowQuickReplies = true,
  allowAudio = true,
  onTicket,
  ticketDisabled,
  mentionOptions = [],
}: {
  conversationId: string;
  metaConnectionId?: string;
  authorId: string | null;
  priorityInstances?: string[];
  variableContext: MessageVariableContext;
  disabled: boolean;
  disabledReason?: DisabledReason;
  onStart?: () => void;
  onPrint?: () => void;
  onExport?: () => void;
  onSent: () => void;
  replyTo?: Message | null;
  onCancelReply?: () => void;
  onCloseConversation: () => void;
  allowQuickReplies?: boolean;
  allowAudio?: boolean;
  onTicket?: () => void;
  ticketDisabled: boolean;
  mentionOptions?: MentionOption[];
}) {
  const qc = useQueryClient();
  const [text, setText] = React.useState("");
  const [pendingVariableTemplate, setPendingVariableTemplate] = React.useState<string | null>(null);
  const isMobile = useIsMobile();
  const composerProtected =
    disabled &&
    (disabledReason === "lead" ||
      disabledReason === "standby" ||
      disabledReason === "not-mine" ||
      disabledReason === "inactive" ||
      disabledReason === "closed");

  type PendingMedia = {
    id: string;
    clientMessageId: string;
    file: File;
    previewUrl: string | null;
    mediaType: MessageMediaType;
    carriesContext: boolean;
    sharedContact?: SharedContactSelection["contact"];
  };
  const [pendingFiles, setPendingFiles] = React.useState<PendingMedia[]>([]);
  const [draggingFiles, setDraggingFiles] = React.useState(false);
  const [dropZoneRect, setDropZoneRect] = React.useState<DOMRect | null>(null);
  const composerRootRef = React.useRef<HTMLDivElement>(null);
  const dragDepthRef = React.useRef(0);
  const [mediaSending, setMediaSending] = React.useState(false);
  const [showQR, setShowQR] = React.useState(false);
  const [qrFilter, setQrFilter] = React.useState("");
  const [mentionFilter, setMentionFilter] = React.useState<string | null>(null);
  const [pendingCloseAfter, setPendingCloseAfter] = React.useState(false);
  const quickReplyTextBeforeApplyRef = React.useRef("");
  const draftScope = JSON.stringify(moduleSessionQueryKey("chat"));
  if (draftScope !== quickReplyDraftScope) {
    quickReplyDrafts.clear();
    quickReplyDraftScope = draftScope;
  }
  const draftKey = `${authorId}:${conversationId}`;
  const [sequence, setSequence] = React.useState<SequenceDraft | null>(
    () => quickReplyDrafts.get(draftKey) ?? null,
  );
  const [sequenceSending, setSequenceSending] = React.useState(false);
  const sequenceAbort = React.useRef<AbortController | null>(null);
  const sequenceMounted = React.useRef(true);
  React.useEffect(() => {
    sequenceMounted.current = true;
    return () => {
      sequenceMounted.current = false;
      sequenceAbort.current?.abort();
    };
  }, []);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const [pasteQueue] = React.useState(createClipboardImageQueue);
  React.useEffect(() => {
    return () => {
      pasteQueue.reset();
    };
  }, [pasteQueue, conversationId, authorId, disabled]);

  React.useEffect(() => {
    if (!replyTo?.id) return;
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  }, [replyTo?.id]);

  const fileRef = React.useRef<HTMLInputElement>(null);
  const [showCamera, setShowCamera] = React.useState(false);
  const [showContacts, setShowContacts] = React.useState(false);
  const calls = useNativeCallHost();
  const [pendingCall, setPendingCall] = React.useState<PreparedCallInvitation | null>(null);
  const [callInvitationError, setCallInvitationError] = React.useState("");
  React.useEffect(() => {
    setCallInvitationError("");
    setPendingCall(null);
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(`trixus-call-draft:${authorId}:${conversationId}`) ?? "null",
      );
      if (
        saved &&
        ["AUDIO", "VIDEO"].includes(saved.mode) &&
        /^[A-Za-z0-9_-]{43}$/.test(saved.requestToken)
      )
        sessionStorage.removeItem(`trixus-call-draft:${authorId}:${conversationId}`);
    } catch {
      /* Preserve the existing fallback when this operation fails. */
    }
  }, [conversationId, authorId]);
  const updateCallDraft = (draft: PreparedCallInvitation | null) => {
    setCallInvitationError("");
    setPendingCall(draft);
    try {
      const key = `trixus-call-draft:${authorId}:${conversationId}`;
      if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
      else sessionStorage.removeItem(key);
    } catch {
      /* Preserve the existing fallback when this operation fails. */
    }
  };
  const [showSchedule, setShowSchedule] = React.useState(false);
  const typingActiveRef = React.useRef(false);
  const typingStopTimerRef = React.useRef<number | null>(null);

  const clearPendingFiles = () => {
    setPendingFiles((current) => {
      current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
  };

  const queueFiles = React.useCallback((files: readonly File[]) => {
    const additions: PendingMedia[] = files.map((file) => {
      const mediaType = messageMediaType(file);
      return {
        id: crypto.randomUUID(),
        clientMessageId: crypto.randomUUID(),
        file,
        previewUrl:
          mediaType === "image" || mediaType === "video" ? URL.createObjectURL(file) : null,
        mediaType,
        carriesContext: false,
      };
    });
    if (!additions.length) return;
    setPendingFiles((current) => {
      if (!current.length) additions[0]!.carriesContext = true;
      return [...current, ...additions];
    });
  }, []);

  React.useEffect(() => {
    const zone = composerRootRef.current?.closest<HTMLElement>("[data-chat-drop-zone]");
    if (!zone) return;
    const containsFiles = (transfer: DataTransfer | null) =>
      !!transfer && Array.from(transfer.types).includes("Files");
    const enter = (event: DragEvent) => {
      if (disabled || !containsFiles(event.dataTransfer)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDropZoneRect(zone.getBoundingClientRect());
      setDraggingFiles(true);
    };
    const over = (event: DragEvent) => {
      if (disabled || !containsFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!containsFiles(event.dataTransfer)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setDraggingFiles(false);
        setDropZoneRect(null);
      }
    };
    const drop = (event: DragEvent) => {
      if (disabled) return;
      const files = event.dataTransfer ? filesFromTransfer(event.dataTransfer) : [];
      if (!files.length) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDraggingFiles(false);
      setDropZoneRect(null);
      queueFiles(files);
    };
    zone.addEventListener("dragenter", enter);
    zone.addEventListener("dragover", over);
    zone.addEventListener("dragleave", leave);
    zone.addEventListener("drop", drop);
    return () => {
      zone.removeEventListener("dragenter", enter);
      zone.removeEventListener("dragover", over);
      zone.removeEventListener("dragleave", leave);
      zone.removeEventListener("drop", drop);
    };
  }, [disabled, queueFiles]);

  const removePendingFile = (id: string) => {
    setPendingFiles((current) => {
      const removed = current.find((item) => item.id === id);
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      const remaining = current.filter((item) => item.id !== id);
      if (removed?.carriesContext && remaining[0]) {
        return remaining.map((item, index) =>
          index === 0 ? { ...item, carriesContext: true } : item,
        );
      }
      return remaining;
    });
  };

  const selectPendingFile = (id: string) => {
    setPendingFiles((current) =>
      current.map((item) => ({ ...item, carriesContext: item.id === id })),
    );
  };

  const { data: quickReplies = [] } = useQuery({
    queryKey: ["trixus", "quick-replies", "composer"],
    queryFn: () => quickReplyApi.list(),
  });

  // Show quick reply list when text starts with '/'
  React.useEffect(() => {
    if (allowQuickReplies && text.startsWith("/")) {
      setQrFilter(text.slice(1).toLowerCase());
      setShowQR(true);
    } else if (!text) {
      // keep panel state on manual toggle
    } else {
      setShowQR(false);
    }
  }, [text, allowQuickReplies]);

  React.useEffect(() => {
    if (!mentionOptions.length) {
      setMentionFilter(null);
      return;
    }
    const value = text;
    const cursor = textareaRef.current?.selectionStart ?? value.length;
    const beforeCursor = value.slice(0, cursor);
    const match = beforeCursor.match(/(?:^|\s)@([\p{L}\p{N}_+-]*)$/u);
    setMentionFilter(match ? match[1].toLowerCase() : null);
  }, [mentionOptions.length, text]);

  // Auto-resize textarea up to 5 lines
  React.useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = 5 * 20 + 12; // 5 linhas + padding
    el.style.height = Math.min(el.scrollHeight, max) + "px";
  }, [text]);

  const filteredQR = React.useMemo(() => {
    if (!qrFilter) return quickReplies;
    return quickReplies.filter(
      (q) =>
        searchTextMatches(q.atalho.toLowerCase(), qrFilter) ||
        quickReplyMessages(q).some((message) =>
          searchTextMatches(
            `${message.text} ${message.attachment?.fileName ?? ""}`.toLowerCase(),
            qrFilter,
          ),
        ),
    );
  }, [quickReplies, qrFilter]);

  const resolveVariables = React.useCallback(
    (value: string) => resolveMessageVariables(value, { ...variableContext, now: new Date() }),
    [variableContext],
  );

  const applyQR = (qr: QuickReply) => {
    if (sequenceAbort.current) return;
    const items = quickReplyMessages(qr);
    quickReplyTextBeforeApplyRef.current = textToRestoreAfterQuickReply(text);
    if (items.length > 1 || items[0]?.attachment) {
      const draft = createSequence(qr, resolveVariables);
      quickReplyDrafts.set(draftKey, draft);
      setSequence(draft);
      setText("");
      setPendingVariableTemplate(null);
      clearPendingFiles();
    } else {
      quickReplyDrafts.delete(draftKey);
      setSequence(null);
      const template = items[0]?.text ?? qr.texto;
      setPendingVariableTemplate(template);
      setText(resolveVariables(template));
    }
    setPendingCloseAfter(!!qr.close_on_send);
    setShowQR(false);
    setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 0);
  };

  const filteredMentions = React.useMemo(() => {
    if (mentionFilter === null) return [];
    return mentionOptions
      .filter((item) => {
        const haystack = `${item.label} ${item.phone}`.toLowerCase();
        return searchTextMatches(haystack, mentionFilter);
      })
      .slice(0, 6);
  }, [mentionFilter, mentionOptions]);

  const applyMention = (mention: MentionOption) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? text.length;
    const beforeCursor = text.slice(0, cursor);
    const afterCursor = text.slice(cursor);
    const replaced = beforeCursor.replace(/(?:^|\s)@([\p{L}\p{N}_+-]*)$/u, (token) => {
      const prefix = token.startsWith("@") ? "" : " ";
      return `${prefix}@${mentionToken(mention.label, mention.phone)} `;
    });
    setText(`${replaced}${afterCursor}`);
    setPendingVariableTemplate(null);
    setMentionFilter(null);
    setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 0);
  };

  const insertEmoji = (emoji: string) => {
    const input = textareaRef.current;
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? start;
    setText(text.slice(0, start) + emoji + text.slice(end));
    setPendingVariableTemplate(null);
    requestAnimationFrame(() => {
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  const mentionToken = (label: string, fallbackPhone: string) => {
    const normalized = label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return normalized || fallbackPhone;
  };

  const sendQuickReply = async (draft: SequenceDraft) => {
    if (sequenceAbort.current || disabled || !authorId) return;
    const controller = new AbortController();
    sequenceAbort.current = controller;
    quickReplyDrafts.set(draftKey, draft);
    setSequence(draft);
    setSequenceSending(true);
    try {
      await sendSequence(draft, controller.signal, {
        send: async (item) => {
          if (!item.attachment)
            return messageApi.sendText(
              conversationId,
              item.templateText ?? item.text,
              item.clientMessageId,
              replyTo?.id ?? null,
            );
          const attachment = item.attachment;
          const blob = await (await fetch(attachment.dataUrl)).blob();
          if (controller.signal.aborted) throw new Error("Envio interrompido.");
          const mediaType = quickReplyAttachmentMediaType(attachment.mimeType);
          return messageApi.sendMedia(conversationId, blob, {
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            mediaType,
            caption: (item.templateText ?? item.text) || null,
            clientMessageId: item.clientMessageId,
            quotedMessageId: replyTo?.id ?? null,
          });
        },
        progress: () => {
          if (!controller.signal.aborted) setSequence({ ...draft });
          void qc.invalidateQueries({ queryKey: ["trixus", "messages", conversationId] });
        },
      });
      if (controller.signal.aborted) return;
      if (draft.closeAfter) await conversationApi.updateStatus(conversationId, "fechada");
      quickReplyDrafts.delete(draftKey);
      setSequence(null);
      setText("");
      setPendingVariableTemplate(null);
      setPendingCloseAfter(false);
      setShowQR(false);
      setQrFilter("");
      void messageApi
        .markRead(conversationId)
        .then(() => qc.invalidateQueries({ queryKey: ["trixus", "conversations"] }))
        .catch(() => {});
      onSent();
    } catch (error) {
      if (!controller.signal.aborted) toast.error((error as Error).message);
    } finally {
      if (sequenceMounted.current) {
        setSequence(quickReplyDrafts.has(draftKey) ? { ...draft } : null);
        setSequenceSending(false);
      }
      sequenceAbort.current = null;
    }
  };

  const handleSend = async () => {
    if (disabled || !authorId || sequenceAbort.current || mediaSending) return;
    emitTypingStop();
    if (pendingCall) {
      setCallInvitationError("");
      setMediaSending(true);
      try {
        await calls.send(conversationId, pendingCall);
        updateCallDraft(null);
        onSent();
      } catch (error) {
        setCallInvitationError(
          error instanceof Error ? error.message : "Não foi possível enviar o convite.",
        );
      } finally {
        setMediaSending(false);
      }
      return;
    }
    if (sequence) {
      await sendQuickReply(sequence);
      return;
    }
    let t = (pendingVariableTemplate ?? text).trim();
    let closeAfter = pendingCloseAfter;
    // Expand quick reply shortcut like "/bd" → full text
    if (allowQuickReplies && t.startsWith("/")) {
      const atalho = t.slice(1).toLowerCase();
      const match =
        quickReplies.find((q) => q.atalho.replace(/^\//, "").toLowerCase() === atalho) ??
        (filteredQR.length === 1 ? filteredQR[0] : undefined);
      if (match) {
        const items = quickReplyMessages(match);
        if (items.length > 1 || items[0]?.attachment) {
          setShowQR(false);
          setText("");
          setPendingVariableTemplate(null);
          await sendQuickReply(createSequence(match, resolveVariables));
          return;
        }
        t = items[0]?.text ?? match.texto;
        closeAfter = closeAfter || !!match.close_on_send;
      }
    }
    if (pendingFiles.length) {
      setMediaSending(true);
      const assertCurrent = captureUnifiedSessionRequestGuard();
      const snapshot = [...pendingFiles];
      const sentItems: PendingMedia[] = [];
      try {
        const result = await sendMediaQueue(
          snapshot,
          (pendingFile) =>
            messageApi.sendMedia(conversationId, pendingFile.file, {
              fileName: pendingFile.file.name,
              mimeType: pendingFile.file.type || "application/octet-stream",
              mediaType: pendingFile.mediaType,
              caption: pendingFile.carriesContext ? t || null : null,
              quotedMessageId: pendingFile.carriesContext ? (replyTo?.id ?? null) : null,
              clientMessageId: pendingFile.clientMessageId,
            }),
          (sent) => {
            sentItems.push(sent);
            if (sent.previewUrl) URL.revokeObjectURL(sent.previewUrl);
            setPendingFiles((current) => current.filter((item) => item.id !== sent.id));
          },
          assertCurrent,
        );
        if (sentItems.length) {
          if (sentItems.some((item) => item.carriesContext)) setText("");
          if (sentItems.some((item) => item.carriesContext)) setPendingVariableTemplate(null);
          void messageApi
            .markRead(conversationId)
            .then(() => qc.invalidateQueries({ queryKey: ["trixus", "conversations"] }));
          onSent();
        }
        if (result.error) {
          toast.error((result.error as Error).message);
          return;
        }
        setText("");
        setPendingVariableTemplate(null);
        return;
      } catch (e) {
        toast.error((e as Error).message);
        return;
      } finally {
        setMediaSending(false);
      }
    }
    if (!t) {
      toast.error("Escreva uma mensagem.");
      return;
    }
    try {
      await messageApi.sendText(conversationId, t, crypto.randomUUID(), replyTo?.id ?? null);
      setText("");
      setPendingVariableTemplate(null);
      setShowQR(false);
      setQrFilter("");
      setPendingCloseAfter(false);
      void messageApi
        .markRead(conversationId)
        .then(() => qc.invalidateQueries({ queryKey: ["trixus", "conversations"] }));
      if (closeAfter) {
        try {
          await conversationApi.updateStatus(conversationId, "fechada");
          toast.success("Conversa encerrada");
        } catch (e) {
          toast.error((e as Error).message);
        }
      }
      onSent();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const emitTypingStart = () => {
    if (disabled || typingActiveRef.current) return;
    typingActiveRef.current = true;
    startTyping(conversationId);
  };

  const emitTypingStop = React.useCallback(() => {
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (!typingActiveRef.current) return;
    typingActiveRef.current = false;
    stopTyping(conversationId);
  }, [conversationId]);

  React.useEffect(() => emitTypingStop, [emitTypingStop]);

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = filesFromTransfer(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    if (disabled || !authorId) return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    void pasteQueue.enqueue(files, queueFiles, assertCurrent).catch(() => {});
  };

  const onFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    queueFiles(files);
    e.target.value = "";
  };

  const onCameraCapture = (dataUrl: string) => {
    const [header, encoded] = dataUrl.split(",", 2);
    if (!encoded) return;
    const mimeType = header.match(/^data:([^;]+)/i)?.[1] ?? "image/jpeg";
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const file = new File([bytes], `camera-${Date.now()}.jpg`, { type: mimeType });
    setPendingFiles((current) => {
      return [
        ...current,
        {
          id: crypto.randomUUID(),
          clientMessageId: crypto.randomUUID(),
          file,
          previewUrl: dataUrl,
          mediaType: "image",
          carriesContext: current.length === 0,
        },
      ];
    });
    setShowCamera(false);
  };

  /* --- audio recording --- */
  const [recording, setRecording] = React.useState(false);
  const [recordingPaused, setRecordingPaused] = React.useState(false);
  const [recordingSeconds, setRecordingSeconds] = React.useState(0);
  const [recordingError, setRecordingError] = React.useState("");
  const [audioSending, setAudioSending] = React.useState(false);
  const [pendingAudio, setPendingAudio] = React.useState<{
    blob: Blob;
    url: string;
    duration: number;
    mimeType: string;
  } | null>(null);
  const recRef = React.useRef<{
    rec: MediaRecorder;
    chunks: Blob[];
    startedAt: number;
    pausedAt: number | null;
    stream: MediaStream;
  } | null>(null);
  const discardRecordingRef = React.useRef(false);

  React.useEffect(() => {
    if (!recording || recordingPaused) return;
    const timer = window.setInterval(() => {
      const startedAt = recRef.current?.startedAt;
      if (startedAt) setRecordingSeconds(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [recording, recordingPaused]);

  React.useEffect(
    () => () => {
      const active = recRef.current;
      discardRecordingRef.current = true;
      if (active?.rec.state !== "inactive") active?.rec.stop();
      active?.stream.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  const startRecording = async () => {
    setRecordingError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setRecordingError("Este navegador não oferece suporte à gravação de áudio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const mimeType = preferredRecordingMimeType();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      discardRecordingRef.current = false;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const startedAt = recRef.current?.startedAt ?? Date.now();
        const duration = Date.now() - startedAt;
        recRef.current = null;
        setRecording(false);
        setRecordingPaused(false);
        setRecordingSeconds(0);
        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          return;
        }
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (!blob.size || duration < 500) {
          setRecordingError(
            "O áudio ficou curto demais. Grave novamente por pelo menos 1 segundo.",
          );
          return;
        }
        setPendingAudio({
          blob,
          url: URL.createObjectURL(blob),
          duration,
          mimeType: blob.type || "audio/webm",
        });
      };
      rec.onerror = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        setRecordingPaused(false);
        setRecordingError("A gravação foi interrompida pelo navegador. Tente novamente.");
      };
      rec.start(1_000);
      recRef.current = { rec, chunks, startedAt: Date.now(), pausedAt: null, stream };
      setRecordingSeconds(0);
      setRecordingPaused(false);
      setRecording(true);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      setRecordingError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Acesso ao microfone bloqueado. Libere o microfone nas permissões deste site e tente novamente."
          : name === "NotFoundError"
            ? "Nenhum microfone foi encontrado neste aparelho."
            : name === "NotReadableError"
              ? "O microfone está sendo usado por outro aplicativo. Feche-o e tente novamente."
              : "Não foi possível acessar o microfone. Verifique a permissão do navegador.",
      );
    }
  };

  const stopRecording = () => {
    const recorder = recRef.current?.rec;
    if (!recorder || recorder.state === "inactive") return;
    const active = recRef.current;
    if (active?.pausedAt) {
      active.startedAt += Date.now() - active.pausedAt;
      active.pausedAt = null;
    }
    try {
      recorder.requestData();
    } catch {
      /* Preserve the existing fallback when this operation fails. */
      // Some WebKit versions flush the final chunk only from stop().
    }
    recorder.stop();
  };

  const toggleRecordingPause = () => {
    const recorder = recRef.current?.rec;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      if (recRef.current) recRef.current.pausedAt = Date.now();
      setRecordingPaused(true);
    } else if (recorder.state === "paused") {
      if (recRef.current?.pausedAt) {
        recRef.current.startedAt += Date.now() - recRef.current.pausedAt;
        recRef.current.pausedAt = null;
      }
      recorder.resume();
      setRecordingPaused(false);
    }
  };

  const discardRecording = () => {
    discardRecordingRef.current = true;
    stopRecording();
  };

  const discardPendingAudio = () => {
    setPendingAudio((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  };

  const cancelPreparedQuickReply = () => {
    setText(quickReplyTextBeforeApplyRef.current);
    quickReplyTextBeforeApplyRef.current = "";
    setPendingVariableTemplate(null);
    setPendingCloseAfter(false);
    setShowQR(false);
    setQrFilter("");
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  };

  const cancelPreparedSequence = () => {
    if (sequenceSending) {
      sequenceAbort.current?.abort();
      return;
    }
    quickReplyDrafts.delete(draftKey);
    setSequence(null);
    setPendingCloseAfter(false);
    setText(quickReplyTextBeforeApplyRef.current);
    quickReplyTextBeforeApplyRef.current = "";
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  };

  const sendAudio = async () => {
    if (!pendingAudio || !authorId) return;
    setAudioSending(true);
    setRecordingError("");
    try {
      await messageApi.sendMedia(conversationId, pendingAudio.blob, {
        fileName: `audio-${Date.now()}.${audioExtension(pendingAudio.mimeType)}`,
        mimeType: pendingAudio.mimeType,
        mediaType: "voice",
        durationMs: pendingAudio.duration,
        quotedMessageId: replyTo?.id ?? null,
      });
      URL.revokeObjectURL(pendingAudio.url);
      setPendingAudio(null);
      void messageApi
        .markRead(conversationId)
        .then(() => qc.invalidateQueries({ queryKey: ["trixus", "conversations"] }));
      onSent();
    } catch (e) {
      setRecordingError((e as Error).message);
    } finally {
      setAudioSending(false);
    }
  };

  React.useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      const managedOverlayOpen =
        showCamera ||
        showContacts ||
        showSchedule ||
        Boolean(
          document.querySelector(
            '[role="dialog"][aria-modal="true"], [role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]',
          ),
        );

      handleComposerEscape(
        event,
        {
          managedOverlayOpen,
          sendInProgress: mediaSending || audioSending,
          customOverlayOpen: showQR || filteredMentions.length > 0,
          sequencePending: Boolean(sequence),
          recording,
          audioPending: Boolean(pendingAudio),
          filesPending: pendingFiles.length > 0,
          quickReplyPending: pendingVariableTemplate !== null,
        },
        {
          dismissCustomOverlay: () => {
            setShowQR(false);
            setMentionFilter(null);
          },
          cancelSequence: cancelPreparedSequence,
          discardRecording,
          discardAudio: discardPendingAudio,
          clearFiles: clearPendingFiles,
          cancelQuickReply: cancelPreparedQuickReply,
          closeConversation: onCloseConversation,
        },
      );
    };

    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  });

  return (
    <div
      ref={composerRootRef}
      className={`relative shrink-0 border-t bg-surface-1 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3 transition-colors ${
        draggingFiles ? "border-primary bg-primary/5" : "border-border"
      }`}
    >
      {draggingFiles && dropZoneRect && (
        <div
          className="pointer-events-none fixed z-[240] flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10 text-xl font-medium text-primary backdrop-blur-[1px]"
          style={{
            left: dropZoneRect.left + 8,
            top: dropZoneRect.top + 8,
            width: Math.max(0, dropZoneRect.width - 16),
            height: Math.max(0, dropZoneRect.height - 16),
          }}
        >
          Arraste arquivo aqui
        </div>
      )}
      <div className="w-full">
        {callInvitationError && !pendingCall && (
          <p role="alert" className="text-sm text-destructive">
            {callInvitationError}
          </p>
        )}
        {pendingCall && (
          <CallInvitationPreview
            error={callInvitationError}
            disabled={disabled || mediaSending}
            onRemove={() => updateCallDraft(null)}
          />
        )}
        {pendingFiles.length > 0 && (
          <div
            className="mb-2 grid max-h-32 grid-cols-2 gap-1 overflow-y-auto"
            aria-label="Anexos selecionados"
          >
            {pendingFiles.map((pendingFile) => (
              <div
                key={pendingFile.id}
                className={`flex min-w-0 items-center gap-2 rounded-lg border bg-card px-2 py-1.5 shadow-card ${
                  pendingFile.carriesContext
                    ? "border-primary ring-1 ring-primary/30"
                    : "border-border"
                }`}
              >
                {pendingFile.sharedContact ? (
                  <Avatar
                    name={pendingFile.sharedContact.nome}
                    src={pendingFile.sharedContact.avatar_url}
                    size={40}
                  />
                ) : pendingFile.previewUrl ? (
                  pendingFile.mediaType === "video" ? (
                    <video
                      src={pendingFile.previewUrl}
                      className="h-10 w-10 rounded object-cover"
                    />
                  ) : (
                    <img
                      src={pendingFile.previewUrl}
                      alt={`Pré-visualização de ${pendingFile.file.name}`}
                      className="h-10 w-10 rounded object-cover"
                    />
                  )
                ) : (
                  <PendingMediaPreview file={pendingFile.file} />
                )}
                {pendingFile.sharedContact ? (
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{pendingFile.sharedContact.nome}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatBrazilPhoneWithDdi(
                        pendingFile.sharedContact.normalizedPhone ||
                          pendingFile.sharedContact.telefone,
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {pendingFile.file.name}
                  </p>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={`Usar ${pendingFile.file.name} com o texto da mensagem`}
                  aria-pressed={pendingFile.carriesContext}
                  title="Associar o texto a este anexo"
                  disabled={mediaSending}
                  onClick={() => selectPendingFile(pendingFile.id)}
                >
                  <Reply className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={`Remover ${pendingFile.file.name}`}
                  disabled={mediaSending}
                  onClick={() => removePendingFile(pendingFile.id)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {recordingError && (
          <p
            role="alert"
            className="mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {recordingError}
          </p>
        )}

        {showQR && filteredQR.length > 0 && (
          <div className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-card shadow-card">
            {filteredQR.slice(0, 8).map((qr) => (
              <button
                key={qr.id}
                type="button"
                onClick={() => applyQR(qr)}
                disabled={
                  mediaSending || sequenceSending || !!sequence || recording || !!pendingAudio
                }
                className="flex w-full items-start gap-3 border-b border-border/60 px-3 py-2 text-left hover:bg-surface-1"
              >
                <span className="font-mono text-xs text-primary">
                  /{qr.atalho.replace(/^\//, "")}
                </span>
                <span className="flex-1 text-xs text-foreground/80 line-clamp-1">
                  {(qr.messages?.length ?? 0) > 1 ? `${qr.messages!.length} mensagens · ` : ""}
                  {qr.texto}
                </span>
              </button>
            ))}
          </div>
        )}

        {filteredMentions.length > 0 && (
          <div className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-card shadow-card">
            {filteredMentions.map((mention) => (
              <button
                key={mention.id}
                type="button"
                onClick={() => applyMention(mention)}
                className="flex w-full items-center gap-3 border-b border-border/60 px-3 py-2 text-left hover:bg-surface-1"
              >
                <Avatar name={mention.label} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">{mention.label}</span>
                  <span className="block truncate font-mono text-[11px] text-muted-foreground">
                    @{mention.phone}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        {replyTo && (
          <div className="mb-2 flex items-start gap-3 rounded-lg border border-border bg-card p-2 shadow-card">
            <Reply className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold">Respondendo {messageTypeLabel(replyTo.type)}</p>
              <p className="line-clamp-2 text-xs text-muted-foreground">
                {replyTo.content || replyTo.quoted?.content_preview || "Mensagem citada"}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Cancelar resposta"
              onClick={onCancelReply}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        {recording && (
          <div
            className="flex min-h-14 items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-2 py-2 shadow-card"
            aria-live="polite"
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0 text-destructive"
              onClick={discardRecording}
              aria-label="Apagar Gravação"
              title="Apagar Gravação"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <span className="absolute h-2 w-2 animate-ping rounded-full bg-destructive opacity-60" />
              <Mic className="h-4 w-4" />
            </span>
            <div className="min-w-24 shrink-0">
              <p className="text-xs font-medium">
                {recordingPaused ? "Áudio pausado" : "Gravando áudio"}
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                {formatRecordingDuration(recordingSeconds)}
              </p>
            </div>
            <AudioWaveform active={!recordingPaused} />
            <Button
              variant="secondary"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-full"
              onClick={toggleRecordingPause}
              aria-label={recordingPaused ? "Continuar gravação" : "Pausar gravação"}
              title={recordingPaused ? "Continuar Gravação" : "Pausar Gravação"}
            >
              {recordingPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </Button>
            <Button
              variant="destructive"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-full"
              onClick={stopRecording}
              aria-label="Encerrar gravação"
              title="Encerrar gravação"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </Button>
          </div>
        )}
        {pendingAudio && !recording && (
          <AudioPreview
            src={pendingAudio.url}
            duration={formatRecordingDuration(Math.round(pendingAudio.duration / 1000))}
            disabled={audioSending}
            onDiscard={discardPendingAudio}
            onSend={() => void sendAudio()}
            sending={audioSending}
          />
        )}
        {!recording && !pendingAudio && (
          <div
            className={`flex items-end gap-2 rounded-xl border border-border p-2 shadow-card focus-within:border-primary ${composerProtected ? "cursor-not-allowed bg-surface-2" : "bg-card"}`}
          >
            <div className="flex items-center gap-0.5">
              <ConversationComposerActions
                conversationId={conversationId}
                disabled={
                  disabled ||
                  sequenceSending ||
                  mediaSending ||
                  !!sequence ||
                  recording ||
                  !!pendingAudio
                }
                allowQuickReplies={allowQuickReplies}
                ticketDisabled={ticketDisabled}
                onQuickReplies={() => setShowQR((value) => !value)}
                onAttach={() => fileRef.current?.click()}
                onCamera={() => setShowCamera(true)}
                onContact={() => setShowContacts(true)}
                onCall={() => {
                  updateCallDraft(null);
                  void calls
                    .send(conversationId, prepareCallInvitation())
                    .catch((error) =>
                      setCallInvitationError(
                        error instanceof Error
                          ? error.message
                          : "Não foi possível abrir a chamada.",
                      ),
                    );
                }}
                onTicket={onTicket}
                onSchedule={() => setShowSchedule(true)}
                onPrint={onPrint}
                onExport={onExport}
              />
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="image/*,video/*,.pdf,.txt,.csv,.rtf,.vcf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.zip,.rar,.7z,.gz,.tar"
                className="hidden"
                onChange={onFilePick}
              />
            </div>
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setPendingVariableTemplate(null);
                emitTypingStart();
                if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
                typingStopTimerRef.current = window.setTimeout(emitTypingStop, 2500);
              }}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              readOnly={Boolean(sequence)}
              disabled={disabled || sequenceSending || mediaSending || recording || !!pendingAudio}
              aria-label="Mensagem"
              placeholder={
                sequence
                  ? "Pressione Enter para enviar a mensagem rápida"
                  : isMobile
                    ? ""
                    : "Digite uma mensagem"
              }
              title={
                disabledReason === "inactive"
                  ? "Contato inativo. Reative-o para enviar mensagens."
                  : disabledReason === "closed"
                    ? "Conversa encerrada."
                    : disabledReason === "lead"
                      ? "Clique em Iniciar acima para responder este lead."
                      : disabledReason === "standby"
                        ? "Clique em Retomar acima para voltar a atender."
                        : disabledReason === "not-mine"
                          ? "Conversa atribuída a outro atendente."
                          : undefined
              }
              className="flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-sm leading-5 outline-none placeholder:text-muted-foreground disabled:opacity-50"
              style={{ minHeight: 32, maxHeight: 5 * 20 + 12 }}
            />

            {metaConnectionId && (
              <MetaTemplatePicker
                conversationId={conversationId}
                connectionId={metaConnectionId}
                disabled={disabled || sequenceSending || mediaSending}
                onSent={onSent}
              />
            )}
            <MessageEmojiPicker
              disabled={disabled || sequenceSending || mediaSending || !!sequence || !!pendingAudio}
              onSelect={insertEmoji}
            />
            {allowAudio && !recording && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Gravar áudio"
                onClick={() => void startRecording()}
                disabled={
                  disabled || sequenceSending || mediaSending || !!sequence || !!pendingAudio
                }
              >
                <Mic className="h-4 w-4" />
              </Button>
            )}
            <Button
              variant="primary"
              size="icon"
              onClick={handleSend}
              disabled={disabled || sequenceSending || mediaSending || recording || !!pendingAudio}
              aria-label={sequenceSending || mediaSending ? "Enviando…" : "Enviar mensagem"}
              title={sequenceSending || mediaSending ? "Enviando…" : "Enviar mensagem"}
            >
              <SendHorizontal className="h-5 w-5" />
            </Button>
          </div>
        )}
        {showContacts && (
          <InboxContactPicker
            priorityInstances={priorityInstances}
            onClose={() => setShowContacts(false)}
            onSelect={(selections) => {
              setPendingFiles((current) => [
                ...current,
                ...selections.map((selection, index) => ({
                  id: crypto.randomUUID(),
                  clientMessageId: crypto.randomUUID(),
                  file: selection.file,
                  previewUrl: null,
                  mediaType: "document" as const,
                  carriesContext: current.length === 0 && index === 0,
                  sharedContact: selection.contact,
                })),
              ]);
              setShowContacts(false);
            }}
          />
        )}
        <ScheduleMessageModal
          open={showSchedule}
          onClose={() => setShowSchedule(false)}
          conversationId={conversationId}
          initialContent={pendingVariableTemplate ?? text}
          identifier={`composer-${conversationId}-${Date.now()}`}
          customFields={[
            ...(variableContext.customFieldValues ?? []).map((field) => ({
              ...field,
              table: "CONTACTS" as const,
            })),
            ...(variableContext.customerCustomFieldValues ?? []).map((field) => ({
              ...field,
              table: "CUSTOMERS" as const,
            })),
          ]
            .filter((field) => Boolean(field.variableKey?.trim()))
            .map((field) => ({
              label: field.label,
              variableKey: field.variableKey!,
              table: field.table,
            }))}
          onSaved={(mode) => {
            if (mode === "create") {
              setText("");
              setPendingVariableTemplate(null);
            }
          }}
        />
      </div>
      <ProfileCameraModal
        open={showCamera}
        facingMode="environment"
        onClose={() => setShowCamera(false)}
        onCapture={onCameraCapture}
      />
    </div>
  );
}

/* -------- Right panel: contact / customer / tags -------- */
export function ContactPanel({
  contactId,
  conversationId,
  canBlock,
  editRequestKey,
  onContactUpdated,
  onClose,
  onProtocolNavigate,
}: {
  contactId: string;
  conversationId?: string;
  canBlock?: boolean;
  editRequestKey?: number;
  onContactUpdated?: () => void;
  onClose: () => void;
  onProtocolNavigate?: (conversationId: string) => void;
}) {
  const presentation = useChatFilterConfiguration();
  const corporateFields = presentation.data?.configuration.cardFields ?? {
    customer: false,
    department: false,
    profile: false,
  };
  const perms = useChatPerms();
  const user = useSession((state) => state.user);
  const conversationScope = conversationAuthorizationScope(user);
  const qc = useQueryClient();
  const tagsModal = useDisclosure();

  const editModal = useDisclosure();
  const setEditModalOpen = editModal.set;
  React.useEffect(() => {
    if (editRequestKey) setEditModalOpen(true);
  }, [editRequestKey, setEditModalOpen]);
  const [confirmingBlock, setConfirmingBlock] = React.useState(false);
  const [blocking, setBlocking] = React.useState(false);
  const [blocked, setBlocked] = React.useState(false);
  // Keep the authorized contact action in place during a same-contact protocol load.
  // Its execution remains disabled until the destination capability is resolved.
  const lastBlockCapability = React.useRef(false);
  if (canBlock === true) lastBlockCapability.current = true;
  const showBlockAction = canBlock === true || lastBlockCapability.current;

  const { data: contact } = useQuery({
    queryKey: ["trixus", "contacts", contactId, conversationScope],
    queryFn: () => crmApi.getContact(contactId),
  });
  const { data: customersPage } = useQuery({
    queryKey: ["trixus", "customers", "contact-panel"],
    queryFn: () => crmApi.listCustomers({ pageSize: 100 }).then((page) => page.items),
    enabled: editModal.open,
  });
  const { data: contactOptions } = useQuery({
    queryKey: ["trixus", "contacts", "options", "contact-panel"],
    queryFn: crmApi.contactOptions,
  });
  const customerId = contact?.customer_id ?? null;
  const customer = contact?.customer ?? null;
  const contactTags = contact?.tags ?? [];

  const { data: protocolos = [] } = useQuery({
    queryKey: ["trixus", "contact_protocols", contactId],
    queryFn: async () => {
      const page = await conversationApi.list({
        contactId,
        pageSize: 50,
        sort: "createdAt",
        direction: "desc",
      });
      return page.items
        .filter((conversation) => conversation.protocolo)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .map((conversation) => ({
          id: conversation.id,
          protocolo: conversation.protocolo!,
          status: conversation.status,
          created_at: conversation.created_at,
        }));
    },
  });

  const [protoFilter, setProtoFilter] = React.useState("");
  const filteredProtocolos = React.useMemo(
    () => protocolos.filter((p) => searchTextMatches(p.protocolo, protoFilter)),
    [protocolos, protoFilter],
  );

  return (
    <>
      <aside className="flex w-[360px] shrink-0 flex-col border-l border-border bg-surface-1 lg:w-[400px]">
        <div className="border-b border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Contato
            </p>
            <div className="flex items-center gap-1">
              {perms.pode_editar_contato && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={editModal.show}
                  aria-label="Editar contato"
                >
                  <Pencil className="h-3 w-3" /> Editar
                </Button>
              )}
              <CloseButton onClick={onClose} aria-label="Fechar painel" />
            </div>
          </div>

          <p className="mt-2 truncate text-sm font-semibold">{contact?.nome ?? "—"}</p>
          <p className="truncate text-xs text-muted-foreground">
            {perms.visualiza_numero
              ? contact?.telefone
                ? maskBrazilPhone(formatPhoneVariable(contact.telefone))
                : "—"
              : "•••"}
            {contact?.email ? ` - ${contact.email}` : ""}
          </p>

          <dl className="mt-3 space-y-1 text-[11px]">
            {corporateFields.customer && (
              <div className="flex items-start justify-between gap-2">
                <dt className="uppercase tracking-wide text-muted-foreground">Cliente</dt>
                <dd className="flex min-w-0 items-center justify-end gap-1.5 truncate text-right text-foreground/90">
                  {customer?.cor && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: customer.cor }}
                    />
                  )}
                  <span className="truncate">{customer?.nome ?? "—"}</span>
                </dd>
              </div>
            )}
            {corporateFields.department && (
              <div className="flex items-start justify-between gap-2">
                <dt className="uppercase tracking-wide text-muted-foreground">
                  Departamento do Contato
                </dt>
                <dd className="truncate text-right text-foreground/90">
                  {contact?.departamento ?? "—"}
                </dd>
              </div>
            )}
            {corporateFields.profile && (
              <div className="flex items-start justify-between gap-2">
                <dt className="uppercase tracking-wide text-muted-foreground">Perfil do Contato</dt>
                <dd className="truncate text-right text-foreground/90">
                  {contact?.nivel_gerencia ?? "—"}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <div className="space-y-4 overflow-y-auto p-4">
          {perms.bloquear_contatos && showBlockAction && conversationId && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-destructive"
              disabled={blocking || blocked}
              onClick={() => setConfirmingBlock(true)}
            >
              <Ban className="h-3.5 w-3.5 text-red-600" />{" "}
              {blocked ? "Contato bloqueado" : "Bloquear contato"}
            </Button>
          )}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Etiquetas
              </p>
              {perms.pode_usar_etiquetas && (
                <Button variant="ghost" size="sm" onClick={tagsModal.show}>
                  <TagIcon className="h-3 w-3" /> Etiquetas
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {contactTags.map((t) => (
                <span
                  key={t.id}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]"
                  style={{ borderColor: t.cor + "80", color: t.cor, backgroundColor: t.cor + "20" }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: t.cor }} />
                  {t.nome}
                </span>
              ))}
              {contactTags.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhuma etiqueta.</p>
              )}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Protocolos
              </p>
              <span className="font-mono text-[10px] text-muted-foreground">
                {protoFilter
                  ? `${filteredProtocolos.length}/${protocolos.length}`
                  : protocolos.length}
              </span>
            </div>
            {protocolos.length > 0 && (
              <div className="relative mb-2">
                <input
                  type="text"
                  value={protoFilter}
                  onChange={(e) => setProtoFilter(e.target.value)}
                  placeholder="Filtrar protocolo…"
                  className="w-full rounded-md border border-border bg-background py-1 pl-2 pr-7 text-xs outline-none placeholder:text-muted-foreground focus:border-primary/60"
                />
                {protoFilter && (
                  <button
                    type="button"
                    aria-label="Limpar filtro de protocolos"
                    title="Limpar filtro"
                    onClick={() => setProtoFilter("")}
                    className="absolute right-1 top-1/2 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground transition hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )}
            {protocolos.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhum protocolo registrado.</p>
            ) : filteredProtocolos.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhum protocolo encontrado.</p>
            ) : (
              <ul className="space-y-1.5">
                {filteredProtocolos.map((p) => (
                  <li key={p.id}>
                    <Link
                      to="/chat/$conversationId"
                      params={{ conversationId: p.id }}
                      onClick={(event) => {
                        if (
                          !event.defaultPrevented &&
                          event.button === 0 &&
                          !event.metaKey &&
                          !event.ctrlKey &&
                          !event.shiftKey &&
                          !event.altKey
                        )
                          onProtocolNavigate?.(p.id);
                      }}
                      aria-current={p.id === conversationId ? "page" : undefined}
                      className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs transition ${
                        p.id === conversationId
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card hover:border-primary/50 hover:bg-primary/5"
                      }`}
                    >
                      <span className="font-mono text-foreground/90">#{p.protocolo}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {new Date(p.created_at).toLocaleTimeString("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        · {fmtDate(new Date(p.created_at).getTime())}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <TagsModal
          open={tagsModal.open}
          onClose={tagsModal.hide}
          contactId={contactId}
          current={contactTags}
          canCreateCatalog={perms.pode_criar_etiquetas}
          onChanged={() => qc.invalidateQueries({ queryKey: ["trixus", "contacts", contactId] })}
        />
        {contact && (
          <ContactFormModal
            open={editModal.open}
            onClose={editModal.hide}
            initial={contact}
            customers={sortByOptionLabel(customersPage ?? [], (item) => item.nome)}
            tags={sortByOptionLabel(contactOptions?.tags ?? [], (item) => item.nome)}
            departments={sortByOptionLabel(contactOptions?.departments ?? [], (item) => item.nome)}
            profiles={sortByOptionLabel(contactOptions?.profiles ?? [], (item) => item.nome)}
            instances={sortByOptionLabel(
              (contactOptions?.instances ?? []).filter((instance) =>
                isSelectableContactInstanceStatus(instance.status),
              ),
              (item) => item.name,
            )}
            onCustomerCreated={(customer) => {
              qc.setQueryData(
                ["trixus", "customers", "contact-panel"],
                (current: (typeof customer)[] | undefined) =>
                  sortByOptionLabel([customer, ...(current ?? [])], (item) => item.nome),
              );
            }}
            onDepartmentSaved={() =>
              qc.invalidateQueries({ queryKey: ["trixus", "contacts", "options", "contact-panel"] })
            }
            onProfileSaved={() =>
              qc.invalidateQueries({ queryKey: ["trixus", "contacts", "options", "contact-panel"] })
            }
            onSubmit={async (data) => {
              await crmApi.updateContact(contactId, contactPayload(data));
              await qc.invalidateQueries({ queryKey: ["trixus", "contacts", contactId] });
              qc.invalidateQueries({ queryKey: ["trixus", "conversations"] });
              qc.invalidateQueries({ queryKey: ["trixus", "contact_protocols", contactId] });
              qc.invalidateQueries({ queryKey: ["operations", "history"] });
              editModal.hide();
              onContactUpdated?.();
            }}
          />
        )}
      </aside>
      <ConfirmDialog
        open={confirmingBlock}
        title="Bloquear contato?"
        description="O contato será bloqueado nesta instância do WhatsApp e não poderá enviar novas mensagens para ela."
        confirmLabel={blocking ? "Bloqueando…" : "Bloquear"}
        onClose={() => {
          if (!blocking) setConfirmingBlock(false);
        }}
        onConfirm={async () => {
          if (!conversationId || canBlock !== true || !perms.bloquear_contatos) return;
          setBlocking(true);
          try {
            await conversationApi.blockContact(conversationId);
            setBlocked(true);
            setConfirmingBlock(false);
            systemToast.success("Contato bloqueado no WhatsApp");
          } catch (error) {
            systemToast.error((error as Error).message || "Não foi possível bloquear o contato.");
          } finally {
            setBlocking(false);
          }
        }}
      />
    </>
  );
}

function isSelectableContactInstanceStatus(status?: string | null) {
  return (
    !status ||
    status === "CONNECTED" ||
    status === "DISCONNECTED" ||
    status === "connected" ||
    status === "disconnected"
  );
}

function TagsModal({
  open,
  onClose,
  contactId,
  current,
  canCreateCatalog,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  contactId: string;
  current: Tag[];
  canCreateCatalog: boolean;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const { data: allTags = [] } = useQuery({
    queryKey: ["trixus", "tags"],
    queryFn: crmApi.listTags,
    enabled: open,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newColor, setNewColor] = React.useState("#3B82F6");

  const currentIds = new Set(current.map((t) => t.id));

  const toggle = async (t: Tag) => {
    try {
      if (currentIds.has(t.id)) await crmApi.removeContactTag(contactId, t.id);
      else await crmApi.assignContactTag(contactId, t.id);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const createTag = async () => {
    if (!newName.trim()) return toast.error("Informe o nome.");
    try {
      const t = await crmApi.createTag({ name: newName.trim(), color: newColor });
      await crmApi.assignContactTag(contactId, t.id);
      setNewName("");
      setCreating(false);
      qc.invalidateQueries({ queryKey: ["trixus", "tags"] });
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Etiquetas do Contato"
      description="Selecione as etiquetas cadastradas para este contato."
      footer={
        <Button variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {allTags.map((t) => {
          const active = currentIds.has(t.id);
          return (
            <button
              key={t.id}
              onClick={() => toggle(t)}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
              style={{
                borderColor: t.cor + (active ? "" : "60"),
                color: active ? "#fff" : t.cor,
                backgroundColor: active ? t.cor : t.cor + "15",
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: active ? "#fff" : t.cor }}
              />
              {t.nome}
            </button>
          );
        })}
        {allTags.length === 0 && (
          <p className="text-xs text-muted-foreground">Nenhuma etiqueta cadastrada.</p>
        )}
      </div>

      {canCreateCatalog && !creating ? (
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => setCreating(true)}>
          <Plus className="h-3 w-3" /> Nova etiqueta
        </Button>
      ) : canCreateCatalog && creating ? (
        <div className="mt-3 space-y-2 rounded-lg border border-border p-3">
          <Field label="Nome">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} />
          </Field>
          <Field label="Cor">
            <ColorInput label="Cor da etiqueta" value={newColor} onChange={setNewColor} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setCreating(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={createTag}>
              Criar
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
