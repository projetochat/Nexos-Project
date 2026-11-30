import { useNativeCallHost } from "@/modules/calls/native-call-context";
import {
  CalendarClock,
  Video,
  Camera,
  ContactRound,
  EllipsisVertical,
  Printer,
  Download,
  Paperclip,
  Ticket,
  Zap,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

export function ConversationComposerActions({
  conversationId,
  disabled,
  allowQuickReplies,
  ticketDisabled,
  onQuickReplies,
  onAttach,
  onCamera,
  onContact,
  onCall,
  onTicket,
  onSchedule,
  onPrint,
  onExport,
}: {
  conversationId?: string;
  disabled: boolean;
  allowQuickReplies: boolean;
  ticketDisabled: boolean;
  onQuickReplies: () => void;
  onAttach: () => void;
  onCamera: () => void;
  onContact: () => void;
  onCall?: () => void;
  onTicket?: () => void;
  onSchedule?: () => void;
  onPrint?: () => void;
  onExport?: () => void;
}) {
  const calls = useNativeCallHost();
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Mais ações"
            title="Mais ações"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <EllipsisVertical className="h-5 w-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="grid w-[340px] max-w-[calc(100vw-24px)] grid-cols-4 gap-1.5 p-3"
        >
          {allowQuickReplies && (
            <DropdownMenuItem
              className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
              disabled={disabled}
              onSelect={onQuickReplies}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-amber-600 group-data-[highlighted]/action:text-amber-600 dark:group-hover/action:text-amber-400 dark:group-data-[highlighted]/action:text-amber-400">
                <Zap className="size-[22px]" />
              </span>
              <span className="w-full break-words">Mensagens rápidas</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
            disabled={disabled}
            onSelect={onAttach}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-violet-600 group-data-[highlighted]/action:text-violet-600 dark:group-hover/action:text-violet-400 dark:group-data-[highlighted]/action:text-violet-400">
              <Paperclip className="size-[22px]" />
            </span>
            <span className="w-full break-words">Anexos</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
            disabled={disabled}
            onSelect={onCamera}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-sky-600 group-data-[highlighted]/action:text-sky-600 dark:group-hover/action:text-sky-400 dark:group-data-[highlighted]/action:text-sky-400">
              <Camera className="size-[22px]" />
            </span>
            <span className="w-full break-words">Câmera</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
            disabled={disabled}
            onSelect={onContact}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-teal-600 group-data-[highlighted]/action:text-teal-600 dark:group-hover/action:text-teal-400 dark:group-data-[highlighted]/action:text-teal-400">
              <ContactRound className="size-[22px]" />
            </span>
            <span className="w-full break-words">Contato</span>
          </DropdownMenuItem>
          {onTicket && (
            <DropdownMenuItem
              className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
              disabled={ticketDisabled}
              onSelect={onTicket}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-orange-600 group-data-[highlighted]/action:text-orange-600 dark:group-hover/action:text-orange-400 dark:group-data-[highlighted]/action:text-orange-400">
                <Ticket className="size-[22px]" />
              </span>
              <span className="w-full break-words">Gerar Chamado</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
            disabled={disabled}
            onSelect={() => onSchedule?.()}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-indigo-600 group-data-[highlighted]/action:text-indigo-600 dark:group-hover/action:text-indigo-400 dark:group-data-[highlighted]/action:text-indigo-400">
              <CalendarClock className="size-[22px]" />
            </span>
            <span className="w-full break-words">Agendar mensagem</span>
          </DropdownMenuItem>
          {conversationId && calls.available && (
            <DropdownMenuItem
              disabled={disabled}
              onSelect={onCall}
              className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4"
            >
              <span className="flex size-10 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-sky-600 group-data-[highlighted]/action:text-sky-600">
                <Video className="size-[22px]" />
              </span>
              <span>Chamada</span>
            </DropdownMenuItem>
          )}
          {onPrint && (
            <DropdownMenuItem
              className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
              onSelect={onPrint}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-primary group-data-[highlighted]/action:text-primary">
                <Printer className="size-[22px]" />
              </span>
              <span className="w-full break-words">Imprimir conversa</span>
            </DropdownMenuItem>
          )}
          {onExport && (
            <DropdownMenuItem
              className="group/action flex min-h-[84px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
              onSelect={onExport}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-muted-foreground group-hover/action:text-primary group-data-[highlighted]/action:text-primary">
                <Download className="size-[22px]" />
              </span>
              <span className="w-full break-words">Exportar conversa</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
