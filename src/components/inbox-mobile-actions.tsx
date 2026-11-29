import {
  CalendarClock,
  Camera,
  ContactRound,
  EllipsisVertical,
  Paperclip,
  Ticket,
  Zap,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";

export function InboxMobileActions({
  disabled,
  allowQuickReplies,
  ticketDisabled,
  onQuickReplies,
  onAttach,
  onCamera,
  onContact,
  onTicket,
  onSchedule,
}: {
  disabled: boolean;
  allowQuickReplies: boolean;
  ticketDisabled: boolean;
  onQuickReplies: () => void;
  onAttach: () => void;
  onCamera: () => void;
  onContact: () => void;
  onTicket?: () => void;
  onSchedule?: () => void;
}) {
  return (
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
        className="grid w-[360px] max-w-[calc(100vw-24px)] grid-cols-4 gap-1 p-3"
      >
        {allowQuickReplies && (
          <DropdownMenuItem
            className="group/action flex min-h-[88px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
            disabled={disabled}
            onSelect={onQuickReplies}
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-amber-600 dark:text-amber-400">
              <Zap className="size-6" />
            </span>
            <span className="w-full break-words">Mensagens rápidas</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className="group/action flex min-h-[88px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
          disabled={disabled}
          onSelect={onAttach}
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-violet-600 dark:text-violet-400">
            <Paperclip className="size-6" />
          </span>
          <span className="w-full break-words">Anexos</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="group/action flex min-h-[88px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
          disabled={disabled}
          onSelect={onCamera}
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-sky-600 dark:text-sky-400">
            <Camera className="size-6" />
          </span>
          <span className="w-full break-words">Câmera</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="group/action flex min-h-[88px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
          disabled={disabled}
          onSelect={onContact}
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-teal-600 dark:text-teal-400">
            <ContactRound className="size-6" />
          </span>
          <span className="w-full break-words">Contato</span>
        </DropdownMenuItem>
        {onTicket && (
          <DropdownMenuItem
            className="group/action flex min-h-[88px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
            disabled={ticketDisabled}
            onSelect={onTicket}
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-orange-600 dark:text-orange-400">
              <Ticket className="size-6" />
            </span>
            <span className="w-full break-words">Gerar Chamado</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className="group/action flex min-h-[88px] flex-col justify-start gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] leading-4 hover:bg-surface-2 data-[highlighted]:bg-surface-2"
          disabled={disabled}
          onSelect={() => onSchedule?.()}
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-1 text-indigo-600 dark:text-indigo-400">
            <CalendarClock className="size-6" />
          </span>
          <span className="w-full break-words">Agendar mensagem</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
